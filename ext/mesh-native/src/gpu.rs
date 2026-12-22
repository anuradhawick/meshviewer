//! The GPU viewport: the scene drawn with wgpu, off the JS thread.
//!
//! `mesh/scene` is the app's own [`GpuRenderer`]: TSX mounts it with
//! `gpuView("mesh/scene", …)`, its props (the object list, the camera, the
//! flags, the palette) arrive as values, and nsh runs [`MeshScene::render`]
//! on the surface's render thread — a frame per prop change, late frames
//! skipped, and no JS per frame.
//!
//! The meshes themselves live in the native store ([`crate::store`]): TSX puts
//! one under each object's id when it is created, the renderer reads it once
//! per object and builds the GPU buffers then — the 8 MB of a Benchy never
//! crosses to JS, and a camera drag moves uniforms, not data.
//!
//! Uniforms: every draw binds its own 144-byte uniform buffer (the camera
//! rows, centre, scale, origin, light are shared; the colour, the lighting
//! code and the colour mode are per object). One buffer per draw would be
//! overwritten before the pass runs — queue writes all complete before the
//! render pass executes — so each object owns its buffer and bind group.
//!
//! The maths mirrors `src/render.ts` and `src/camera.ts` exactly: the Z-up
//! turntable rotation, the centre-normalise-rotate-perspective-divide
//! projection (PERSP 3.5), the BRIGHT_MIN/BRIGHT_SPAN lighting band and the
//! three lighting modes; flat face normals come from screen-space
//! derivatives, so any winding and any indexed or soup buffer shade the same.

use std::collections::BTreeMap;

use nsh_core::JsonValue;
use nsh_gpu::{GpuContext, GpuFrame, GpuRenderer, wgpu};

use crate::store;

/// The app's perspective constant (`PERSP` of the renderer). The shader
/// carries the same value as a literal through the `params` uniform.
const PERSP: f32 = 3.5;

const SHADER: &str = r#"
// The app's shading band (mesh.rs BRIGHT_MIN/BRIGHT_SPAN), in step with it.
const BRIGHT_MIN: f32 = 0.3;
const BRIGHT_SPAN: f32 = 0.7;

struct Uniforms {
  row0: vec4f,
  row1: vec4f,
  row2: vec4f,
  center: vec4f,
  params: vec4f, // x = inv_radius, y = scale, z = persp
  off: vec4f,    // xy = screen origin, zw = (2/width, 2/height)
  base: vec4f,   // rgb = the draw's colour, w = the lighting code
  modes: vec4f,  // x = the colour mode (0 solid, 1 by normal, 2 vertex),
                 // y = the mesh carries vertex colours
  light: vec4f,  // rgb = the light direction, normalised
}
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) vpos: vec3f, // the view-space position, pre-divide
  @location(1) col: vec3f,
}

@vertex
fn vs_main(@location(0) pos: vec3f, @location(1) col: vec3f) -> VsOut {
  // The camera pipeline of src/render.ts: centre, normalise, rotate,
  // perspective-divide, scale and offset — the same maths, on the GPU.
  let x = (pos - u.center.xyz) * u.params.x;
  let rx = dot(u.row0.xyz, x);
  let ry = dot(u.row1.xyz, x);
  let rz = dot(u.row2.xyz, x);
  let denom = max(u.params.z - rz, 0.4);
  let pf = u.params.z / denom;
  let sx = u.off.x + rx * pf * u.params.y;
  let sy = u.off.y - ry * pf * u.params.y;
  var out: VsOut;
  out.clip = vec4f(sx * u.off.z - 1.0, 1.0 - sy * u.off.w, rz / 3.0, 1.0);
  out.vpos = vec3f(rx, ry, rz);
  out.col = col;
  return out;
}

@fragment
fn fs_fill(in: VsOut) -> @location(0) vec4f {
  // The flat face normal, from the screen-space derivatives of the
  // interpolated view position: one normal per face, any winding.
  let dx = dpdx(in.vpos);
  let dy = dpdy(in.vpos);
  var n = normalize(cross(dx, dy));
  if (n.z < 0.0) {
    n = -n; // face the viewer, as the canvas's kept winding does
  }
  let d = dot(n, u.light.xyz);
  let code = u.base.w;
  var bright: f32;
  if (code < 0.5) {
    bright = 1.0;
  } else if (code < 1.5) {
    bright = BRIGHT_MIN + BRIGHT_SPAN * max(d, 0.0);
  } else {
    bright = BRIGHT_MIN + BRIGHT_SPAN * abs(d);
  }
  var colour: vec3f;
  if (u.modes.x < 0.5) {
    colour = u.base.xyz * bright;
  } else if (u.modes.x < 1.5) {
    colour = abs(n);
  } else if (u.modes.y > 0.5) {
    colour = in.col * bright;
  } else {
    colour = u.base.xyz * bright; // a vertex mode over a colourless mesh
  }
  return vec4f(colour, 1.0);
}

@fragment
fn fs_line(in: VsOut) -> @location(0) vec4f {
  // Lines carry their colour as a vertex attribute (the axes, the plate edge).
  return vec4f(in.col, 1.0);
}
"#;

/// A CSS colour as the app's palette gives it: `#rrggbb` / `#rrggbbaa` (what
/// `token()` yields) or `rgb(…)` / `rgba(…)` (the palette's literals);
/// anything else reads as black.
#[derive(Clone, Copy)]
struct Rgba {
    rgb: [f32; 3],
    a: f32,
}

fn parse_colour(s: &str) -> Rgba {
    let s = s.trim();
    if let Some(hex) = s.strip_prefix('#') {
        let byte = |i: usize| hex.get(2 * i..2 * i + 2).and_then(|h| u8::from_str_radix(h, 16).ok());
        if hex.len() == 6 || hex.len() == 8 {
            let f = |v: Option<u8>| v.map_or(0.0, |c| f64::from(c) / 255.0) as f32;
            return Rgba {
                rgb: [f(byte(0)), f(byte(1)), f(byte(2))],
                a: if hex.len() == 8 { f(byte(3)) } else { 1.0 },
            };
        }
    }
    // rgb(r, g, b) / rgba(r, g, b, a): 0–255 channels or 0–1 floats.
    if let Some(open) = s.find('(') {
        let inner = s[open + 1..].trim_end_matches(')');
        let nums: Vec<f32> = inner
            .split(|c: char| c == ',' || c == ' ' || c == '/')
            .filter_map(|p| p.trim().parse::<f32>().ok())
            .collect();
        if nums.len() >= 3 {
            let scale = |v: f32| if v > 1.0 { v / 255.0 } else { v };
            return Rgba {
                rgb: [scale(nums[0]), scale(nums[1]), scale(nums[2])],
                a: nums.get(3).copied().unwrap_or(1.0),
            };
        }
    }
    Rgba { rgb: [0.0, 0.0, 0.0], a: 1.0 }
}

/// The theme's colours the scene draws with, as the app's palette gives them.
/// A translucent colour is premultiplied against the background — the GPU
/// fills opaquely, and `c·a + bg·(1−a)` is exactly what the canvas blend
/// produces over the solid clear.
#[derive(Clone, Copy)]
struct Pal {
    bg: [f32; 3],
    plane: [f32; 3],
    plane_edge: [f32; 3],
    axis: [[f32; 3]; 3],
}

impl Pal {
    fn from_props(p: &[(String, Rgba)]) -> Self {
        let get = |k: &str| p.iter().find(|(n, _)| n == k).map(|(_, c)| *c);
        let bg = get("bg").map_or([0.0; 3], |c| c.rgb);
        let over = |c: Option<Rgba>| match c {
            None => [0.0; 3],
            Some(c) => [
                c.rgb[0] * c.a + bg[0] * (1.0 - c.a),
                c.rgb[1] * c.a + bg[1] * (1.0 - c.a),
                c.rgb[2] * c.a + bg[2] * (1.0 - c.a),
            ],
        };
        Self {
            bg,
            plane: over(get("plane")),
            plane_edge: over(get("planeEdge")),
            axis: [over(get("axisX")), over(get("axisY")), over(get("axisZ"))],
        }
    }
}

/// One stored mesh as GPU buffers: the interleaved positions+colours, the
/// triangle indices when the format carries them, and the per-draw uniform
/// buffer with its bind group (the colour rides in the uniform, so a colour
/// change is a 144-byte write, never a buffer rebuild).
struct MeshGpu {
    vert: wgpu::Buffer,
    vert_count: u64,
    idx: Option<wgpu::Buffer>,
    idx_count: u64,
    uniform: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    /// The mesh carries per-vertex colours (the colour mode 2 needs them).
    vcol: bool,
}

/// The scene: the camera, the flags and the palette as props, the objects'
/// buffers as they arrive from the store.
pub struct MeshScene {
    yaw: f64,
    pitch: f64,
    zoom: f64,
    pan_x: f64,
    pan_y: f64,
    center: [f32; 3],
    inv_radius: f32,
    plane_extent: f32,
    lighting: u32,
    colour_mode: u32,
    cull: bool,
    axes: bool,
    plane: bool,
    pal: Pal,
    /// The objects in draw order, with their colours: the prop's list.
    order: Vec<(String, [f32; 3])>,
    /// Their GPU buffers, keyed by id — built when an id first appears.
    meshes: BTreeMap<String, MeshGpu>,
    pipeline: Option<wgpu::RenderPipeline>,
    pipeline_line: Option<wgpu::RenderPipeline>,
    pipeline_key: Option<(wgpu::TextureFormat, bool)>,
    depth_view: Option<wgpu::TextureView>,
    depth_size: (u32, u32),
    bind_group_layout: Option<wgpu::BindGroupLayout>,
    /// The plate's draw: its own uniform buffer and bind group (the plate is
    /// also the bind group the lines draw with — `fs_line` reads no uniform).
    plate_uniform: Option<wgpu::Buffer>,
    plate_bind_group: Option<wgpu::BindGroup>,
    /// The axes and the plate edge: one lines buffer, rebuilt per frame.
    lines: Option<wgpu::Buffer>,
    /// The plate's fill: six model-space corners, rebuilt per frame.
    plate_verts: Option<wgpu::Buffer>,
    frames: u64,
}

impl MeshScene {
    pub fn new() -> Self {
        Self {
            yaw: 0.6,
            pitch: 0.45,
            zoom: 1.0,
            pan_x: 0.0,
            pan_y: 0.0,
            center: [0.0, 0.0, 0.0],
            inv_radius: 1.0,
            plane_extent: 1.0,
            lighting: 1,
            colour_mode: 0,
            cull: true,
            axes: true,
            plane: true,
            pal: Pal::from_props(&[]),
            order: Vec::new(),
            meshes: BTreeMap::new(),
            pipeline: None,
            pipeline_line: None,
            pipeline_key: None,
            depth_view: None,
            depth_size: (0, 0),
            bind_group_layout: None,
            plate_uniform: None,
            plate_bind_group: None,
            lines: None,
            plate_verts: None,
            frames: 0,
        }
    }

    /// The interleaved vertex bytes of a stored mesh: position and colour per
    /// vertex, 24 bytes apart; a mesh without colours gets white.
    fn vertex_bytes(mesh: &store::StoredMesh) -> Vec<u8> {
        let n = mesh.positions.len() / 3;
        let mut bytes: Vec<u8> = Vec::with_capacity(n * 24);
        for v in 0..n {
            for k in 0..3 {
                bytes.extend_from_slice(&mesh.positions[v * 3 + k].to_le_bytes());
            }
            for k in 0..3 {
                let c = mesh.colors.get(v * 3 + k).copied().unwrap_or(1.0);
                bytes.extend_from_slice(&c.to_le_bytes());
            }
        }
        bytes
    }

    /// The shared first 96 bytes of every uniform payload: the rotation rows,
    /// the centre, the scale/persp params and the screen origin. The per-draw
    /// tail (colour, mode, light) follows each payload. Pan is in points; the
    /// origin is in the target's pixels, so it scales with the surface.
    fn frame_prefix(&self, w: u32, h: u32, px_per_point: f32) -> Vec<u8> {
        let yaw = self.yaw as f32;
        let pitch = self.pitch as f32;
        let (sy, cy) = (yaw.sin(), yaw.cos());
        let (sp, cp) = (pitch.sin(), pitch.cos());
        let scale = (self.zoom as f32) * (w.min(h) as f32 * 0.82 / 2.0);
        let ox = w as f32 / 2.0 + (self.pan_x as f32) * px_per_point;
        let oy = h as f32 / 2.0 + (self.pan_y as f32) * px_per_point;
        let mut b: Vec<u8> = Vec::with_capacity(96);
        let put = |b: &mut Vec<u8>, vals: [f32; 4]| {
            for v in vals {
                b.extend_from_slice(&v.to_le_bytes());
            }
        };
        for row in [[sy, cy, 0.0], [-cy * sp, sy * sp, cp], [cy * cp, -sy * cp, sp]] {
            put(&mut b, [row[0], row[1], row[2], 0.0]);
        }
        put(&mut b, [self.center[0], self.center[1], self.center[2], 0.0]);
        put(&mut b, [self.inv_radius, scale, PERSP, 0.0]);
        put(&mut b, [ox, oy, 2.0 / w.max(1) as f32, 2.0 / h.max(1) as f32]);
        b
    }

    /// One draw's full 144-byte uniform payload: the shared prefix, then the
    /// per-draw colour / lighting code, the colour mode and the light.
    fn payload(prefix: &[u8], color: [f32; 3], lighting: f32, vcol: bool) -> Vec<u8> {
        let mut b = Vec::with_capacity(144);
        b.extend_from_slice(prefix);
        let put = |b: &mut Vec<u8>, vals: [f32; 4]| {
            for v in vals {
                b.extend_from_slice(&v.to_le_bytes());
            }
        };
        put(&mut b, [color[0], color[1], color[2], lighting]);
        put(&mut b, [0.0, if vcol { 1.0 } else { 0.0 }, 0.0, 0.0]);
        let lnorm = (0.4f32 * 0.4 + 0.55 * 0.55 + 0.75 * 0.75).sqrt();
        put(&mut b, [0.4 / lnorm, 0.55 / lnorm, 0.75 / lnorm, 0.0]);
        b
    }

    /// The gizmo lines of one frame: the three axes (both ends each), then
    /// the plate's four edges — model-space points, the shader projects them
    /// through the same pipeline as the meshes.
    fn line_bytes(&self) -> Vec<u8> {
        let a = self.inv_radius.recip() * 1.25; // the axes' reach, model units
        let s = self.plane_extent;
        let mut bytes: Vec<u8> = Vec::with_capacity(14 * 24);
        let mut vert = |p: [f32; 3], c: [f32; 3]| {
            for k in 0..3 {
                bytes.extend_from_slice(&p[k].to_le_bytes());
            }
            for k in 0..3 {
                bytes.extend_from_slice(&c[k].to_le_bytes());
            }
        };
        let dirs = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
        for (i, d) in dirs.iter().enumerate() {
            if !self.axes {
                break;
            }
            vert([-a * d[0], -a * d[1], -a * d[2]], self.pal.axis[i]);
            vert([a * d[0], a * d[1], a * d[2]], self.pal.axis[i]);
        }
        if self.plane {
            let corners = [[-s, -s, 0.0], [s, -s, 0.0], [s, s, 0.0], [-s, s, 0.0]];
            for i in 0..4 {
                vert(corners[i], self.pal.plane_edge);
                vert(corners[(i + 1) % 4], self.pal.plane_edge);
            }
        }
        bytes
    }

    /// The plate's fill: its four corners as two triangles, model space.
    fn plate_bytes(&self) -> Vec<u8> {
        let s = self.plane_extent;
        let corners = [[-s, -s, 0.0], [s, -s, 0.0], [s, s, 0.0], [-s, s, 0.0]];
        let order = [0usize, 1, 2, 0, 2, 3];
        let mut bytes: Vec<u8> = Vec::with_capacity(6 * 24);
        for i in order {
            for k in 0..3 {
                bytes.extend_from_slice(&corners[i][k].to_le_bytes());
            }
            for _ in 0..3 {
                bytes.extend_from_slice(&1.0f32.to_le_bytes());
            }
        }
        bytes
    }
}

impl GpuRenderer for MeshScene {
    fn prepare(&mut self, cx: &GpuContext<'_>) {
        let device = cx.device();
        self.bind_group_layout = Some(device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("mesh-scene/uniforms"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        }));
        self.plate_uniform = Some(device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("mesh-scene/plate-uniforms"),
            size: 144,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        }));
        self.plate_bind_group = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("mesh-scene/plate-uniforms"),
            layout: self.bind_group_layout.as_ref().unwrap(),
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: self.plate_uniform.as_ref().unwrap().as_entire_binding(),
            }],
        }));
        self.lines = Some(device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("mesh-scene/lines"),
            size: 14 * 24,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        }));
        self.plate_verts = Some(device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("mesh-scene/plate"),
            size: 6 * 24,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        }));
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        let num = || value.and_then(JsonValue::as_f64).unwrap_or(0.0);
        let num32 = || num() as f32;
        let int = || num() as u32;
        let boolean = || value.and_then(JsonValue::as_bool).unwrap_or(true);
        match name {
            "yaw" => self.yaw = num(),
            "pitch" => self.pitch = num(),
            "zoom" => self.zoom = num(),
            "panX" => self.pan_x = num(),
            "panY" => self.pan_y = num(),
            "radius" => self.inv_radius = if num() > 0.0 { 1.0 / num32() } else { 1.0 },
            "planeExtent" => self.plane_extent = num32(),
            "center" => {
                if let Some(arr) = value.and_then(JsonValue::as_array) {
                    let mut c = [0.0f32; 3];
                    for (k, v) in c.iter_mut().enumerate() {
                        *v = arr.get(k).and_then(JsonValue::as_f64).unwrap_or(0.0) as f32;
                    }
                    self.center = c;
                }
            }
            "lighting" => self.lighting = int(),
            "colour" => self.colour_mode = int(),
            "cull" => self.cull = boolean(),
            "axes" => self.axes = boolean(),
            "plane" => self.plane = boolean(),
            "palette" => {
                let mut pairs: Vec<(String, Rgba)> = Vec::new();
                if let Some(obj) = value.and_then(JsonValue::as_object) {
                    for (k, v) in obj {
                        let s = v.as_str().unwrap_or("#000000");
                        pairs.push((k.clone(), parse_colour(s)));
                    }
                }
                self.pal = Pal::from_props(&pairs);
            }
            "meshes" => {
                self.order.clear();
                if let Some(arr) = value.and_then(JsonValue::as_array) {
                    for entry in arr {
                        let id = entry
                            .get("id")
                            .and_then(JsonValue::as_str)
                            .unwrap_or("")
                            .to_string();
                        let color = parse_colour(
                            entry.get("color").and_then(JsonValue::as_str).unwrap_or("#000000"),
                        );
                        if !id.is_empty() {
                            self.order.push((id, color.rgb));
                        }
                    }
                }
            }
            _ => {}
        }
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        let device = frame.device();
        let queue = frame.queue();
        let format = frame.format();
        let key = (format, self.cull);
        if self.pipeline_key != Some(key) {
            self.pipeline = Some(self.fill_pipeline(device, format, self.cull));
            self.pipeline_line = Some(self.line_pipeline(device, format));
            self.pipeline_key = Some(key);
        }
        let (w, h) = (frame.width(), frame.height());
        if self.depth_size != (w, h) && w > 0 && h > 0 {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("mesh-scene/depth"),
                size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Depth32Float,
                // wgpu 30 follows the WebGPU spec: depth textures are created
                // with the RENDER_ATTACHMENT usage.
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            });
            self.depth_view = Some(texture.create_view(&wgpu::TextureViewDescriptor::default()));
            self.depth_size = (w, h);
        }

        // The objects' buffers, once per object: built when an id first
        // appears in the prop list, dropped when it leaves.
        let want: BTreeMap<String, ()> = self.order.iter().map(|(id, _)| (id.clone(), ())).collect();
        self.meshes.retain(|id, _| want.contains_key(id));
        for (id, _) in &self.order {
            if self.meshes.contains_key(id) {
                continue;
            }
            let Some(mesh) = store::get(id) else { continue };
            if mesh.positions.is_empty() {
                continue;
            }
            let bytes = Self::vertex_bytes(&mesh);
            let vert = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("mesh-scene/verts"),
                size: bytes.len() as u64,
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            queue.write_buffer(&vert, 0, &bytes);
            let idx = if mesh.indices.is_empty() {
                None
            } else {
                let ib = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("mesh-scene/idx"),
                    size: (mesh.indices.len() * 4) as u64,
                    usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                let ibytes: Vec<u8> = mesh.indices.iter().flat_map(|i| i.to_le_bytes()).collect();
                queue.write_buffer(&ib, 0, &ibytes);
                Some(ib)
            };
            let uniform = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("mesh-scene/uniforms"),
                size: 144,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("mesh-scene/uniforms"),
                layout: self.bind_group_layout.as_ref().unwrap(),
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform.as_entire_binding(),
                }],
            });
            self.meshes.insert(
                id.clone(),
                MeshGpu {
                    vert,
                    vert_count: (mesh.positions.len() / 3) as u64,
                    idx_count: mesh.indices.len() as u64,
                    idx,
                    vcol: !mesh.colors.is_empty(),
                    uniform,
                    bind_group,
                },
            );
        }

        // Every queue write happens before the pass is recorded: queue copies
        // complete before the pass runs, and the frame's accessors must all
        // be out of use before `frame.encoder()` takes the mutable borrow.
        let prefix = if !self.order.is_empty() { self.frame_prefix(w, h, frame.scale()) } else { Vec::new() };
        if !self.order.is_empty() {
            if self.plane {
                let verts = self.plate_bytes();
                queue.write_buffer(self.plate_verts.as_ref().unwrap(), 0, &verts);
                let uniforms = Self::payload(&prefix, self.pal.plane, 0.0, false);
                queue.write_buffer(self.plate_uniform.as_ref().unwrap(), 0, &uniforms);
            }
            for (id, color) in &self.order {
                if let Some(gpu) = self.meshes.get(id) {
                    let uniforms = Self::payload(&prefix, *color, self.lighting as f32, gpu.vcol);
                    queue.write_buffer(&gpu.uniform, 0, &uniforms);
                }
            }
            if self.axes || self.plane {
                let bytes = self.line_bytes();
                queue.write_buffer(self.lines.as_ref().unwrap(), 0, &bytes);
            }
        }

        // The frame: clear to the theme's background. An empty scene draws
        // nothing but the clear, as the canvas path does (its invitation text
        // is TSX's, not the renderer's).
        let mut pass = {
            let target = frame.target().clone(); // owned: no borrow conflict
            frame.encoder().begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("mesh-scene"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: self.pal.bg[0].into(),
                            g: self.pal.bg[1].into(),
                            b: self.pal.bg[2].into(),
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: self.depth_view.as_ref().map_or(&target, |v| v),
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            })
        };

        if !self.order.is_empty() {
            // The fills: the plate, then the objects in the prop's order. The
            // depth buffer sorts them, as the canvas's painter sort did.
            pass.set_pipeline(self.pipeline.as_ref().unwrap());
            if self.plane {
                pass.set_bind_group(0, self.plate_bind_group.as_ref().unwrap(), &[]);
                pass.set_vertex_buffer(0, self.plate_verts.as_ref().unwrap().slice(..));
                pass.draw(0..6, 0..1);
            }
            for (id, _) in &self.order {
                let Some(gpu) = self.meshes.get(id) else { continue };
                pass.set_bind_group(0, &gpu.bind_group, &[]);
                pass.set_vertex_buffer(0, gpu.vert.slice(..));
                match &gpu.idx {
                    Some(idx) => {
                        pass.set_index_buffer(idx.slice(..), wgpu::IndexFormat::Uint32);
                        pass.draw_indexed(0..gpu.idx_count as u32, 0, 0..1);
                    }
                    None => pass.draw(0..gpu.vert_count as u32, 0..1),
                }
            }

            // The lines on top: the axes, then the plate's edge — as the canvas
            // strokes the axes over everything. (`fs_line` reads no uniform; the
            // plate's bind group only feeds the shared vertex stage.)
            if self.axes || self.plane {
                pass.set_pipeline(self.pipeline_line.as_ref().unwrap());
                pass.set_bind_group(0, self.plate_bind_group.as_ref().unwrap(), &[]);
                pass.set_vertex_buffer(0, self.lines.as_ref().unwrap().slice(..));
                let mut drawn = 0u32;
                if self.axes {
                    pass.draw(0..6, 0..1);
                    drawn = 6;
                }
                if self.plane {
                    pass.draw(drawn..drawn + 8, 0..1);
                }
            }
        }

        // The pass borrows the frame (its encoder); drop it before emitting.
        drop(pass);
        self.frames += 1;
        frame.emit(
            "frame",
            serde_json::json!({ "n": self.frames, "t": frame.time().as_secs_f64() }),
        );
    }
}

impl MeshScene {
    /// The solid-fill pipeline: the interleaved position+colour vertex layout,
    /// depth-tested against the depth texture, back-face culled on demand.
    fn fill_pipeline(&self, device: &wgpu::Device, format: wgpu::TextureFormat, cull: bool) -> wgpu::RenderPipeline {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("mesh-scene/shader"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        // wgpu 30 derives a default layout only when the pipeline passes
        // `layout: None` — and then no bind group created against an explicit
        // layout is compatible with it, so the layout must be explicit too.
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("mesh-scene/layout"),
            bind_group_layouts: &[Some(self.bind_group_layout.as_ref().unwrap())],
            immediate_size: 0,
        });
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mesh-scene/fill"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: 24,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &[
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 0,
                            shader_location: 0,
                        },
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 12,
                            shader_location: 1,
                        },
                    ],
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_fill"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: if cull { Some(wgpu::Face::Back) } else { None },
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Less),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        })
    }

    /// The lines pipeline: the same vertex layout, LineList topology, no depth
    /// (the axes and the plate edge ride on top, as the canvas strokes them).
    fn line_pipeline(&self, device: &wgpu::Device, format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("mesh-scene/shader/line"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("mesh-scene/layout"),
            bind_group_layouts: &[Some(self.bind_group_layout.as_ref().unwrap())],
            immediate_size: 0,
        });
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mesh-scene/lines"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: 24,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &[
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 0,
                            shader_location: 0,
                        },
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 12,
                            shader_location: 1,
                        },
                    ],
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_line"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::LineList,
                cull_mode: None,
                ..Default::default()
            },
            // The pass carries a depth attachment, so the pipeline must declare
            // a compatible one; Always + no write keeps the lines on top, as
            // the canvas strokes the axes over everything.
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(false),
                depth_compare: Some(wgpu::CompareFunction::Always),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        })
    }
}