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
//! All display modes use the same cached triangle buffers and depth-tested
//! pipeline. Wire edges come from barycentric coordinates in the fragment
//! shader; camera changes only upload small uniform buffers.

use std::collections::{BTreeMap, BTreeSet};

use nsh_core::JsonValue;
use nsh_gpu::{GpuContext, GpuFrame, GpuRenderer, wgpu};

use crate::store;

/// The app's perspective constant (`PERSP` of the renderer). The shader
/// carries the same value as a literal through the `params` uniform.
const PERSP: f32 = 3.5;

const SHADER: &str = r#"
// Ambient plus diffuse lighting.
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
                 // y = the mesh carries vertex colours, z = display (0 solid, 1 wire, 2 both)
  light: vec4f,  // rgb = the light direction, normalised
  wire: vec4f,   // rgb = wire colour
}
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
  @builtin(position) clip: vec4f,
  @location(0) vpos: vec3f, // the view-space position, pre-divide
  @location(1) col: vec3f,
  @location(2) @interpolate(linear) bary: vec3f,
}

fn view_position(pos: vec3f) -> vec3f {
  let x = (pos - u.center.xyz) * u.params.x;
  return vec3f(dot(u.row0.xyz, x), dot(u.row1.xyz, x), dot(u.row2.xyz, x));
}

fn clip_position(view: vec3f) -> vec4f {
  // WebGPU clips to 0 <= z <= w. View z increases towards the eye.
  let distance = u.params.z - view.z;
  let near = 0.1;
  let far = 16.0;
  return vec4f(
    (u.off.x * u.off.z - 1.0) * distance + view.x * u.params.z * u.params.y * u.off.z,
    (1.0 - u.off.y * u.off.w) * distance + view.y * u.params.z * u.params.y * u.off.w,
    far / (far - near) * (distance - near), distance);
}

@vertex
fn vs_main(@location(0) pos: vec3f, @location(1) col: vec3f, @builtin(vertex_index) vertex: u32) -> VsOut {
  var out: VsOut;
  out.vpos = view_position(pos);
  out.clip = clip_position(out.vpos);
  out.bary = vec3f(0.0);
  out.bary[vertex % 3u] = 1.0;
  out.col = col;
  return out;
}

struct LineOut {
  @builtin(position) clip: vec4f,
  @location(0) col: vec3f,
}

@vertex
fn vs_line(@location(0) start: vec3f, @location(1) end: vec3f,
           @location(2) col: vec3f, @location(3) width: f32,
           @builtin(vertex_index) vertex: u32) -> LineOut {
  var a = clip_position(view_position(start));
  var b = clip_position(view_position(end));
  var out: LineOut;
  out.col = col;
  out.clip = vec4f(2.0, 2.0, 2.0, 1.0); // fully clipped by default
  // Clip the segment before dividing by w, including off-centre scenes
  // whose world axes can cross the eye or far plane.
  if (a.z < 0.0 && b.z < 0.0) { return out; }
  if (a.z < 0.0) { a = mix(a, b, a.z / (a.z - b.z)); }
  if (b.z < 0.0) { b = mix(b, a, b.z / (b.z - a.z)); }
  let da = a.w - a.z;
  let db = b.w - b.z;
  if (da < 0.0 && db < 0.0) { return out; }
  if (da < 0.0) { a = mix(a, b, da / (da - db)); }
  if (db < 0.0) { b = mix(b, a, db / (db - da)); }
  let delta = (b.xy / b.w - a.xy / a.w) / u.off.zw;
  if (dot(delta, delta) < 0.000001) { return out; }
  // A screen-space quad keeps the stroke width constant while zooming,
  // with the endpoints' real depth retained for mesh occlusion.
  let normal = normalize(vec2f(-delta.y, delta.x));
  let corner = array<u32, 6>(0u, 1u, 2u, 2u, 1u, 3u)[vertex];
  let endpoint = select(a, b, corner >= 2u);
  let side = select(-1.0, 1.0, (corner % 2u) == 1u);
  let offset = normal * (width * 0.5) * u.off.zw * side;
  out.clip = vec4f(endpoint.xy + offset * endpoint.w, endpoint.z, endpoint.w);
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
  // Derivatives are evaluated outside divergent control flow. One-pixel
  // triangle edges work without polygon-mode features or a second draw pass.
  let edge = in.bary / max(fwidth(in.bary), vec3f(0.000001));
  let inside = smoothstep(0.5, 1.5, min(edge.x, min(edge.y, edge.z)));
  if (u.modes.z > 0.5) {
    if (u.modes.z < 1.5 && inside >= 0.99) { discard; }
    colour = mix(u.wire.rgb * max(bright, 0.5), colour, inside);
    if (u.modes.z < 1.5) { colour = u.wire.rgb * max(bright, 0.5); }
  }
  return vec4f(colour, 1.0);
}

@fragment
fn fs_line(in: LineOut) -> @location(0) vec4f {
  // Each axis or plate edge instance carries its colour.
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
        let byte = |i: usize| {
            hex.get(2 * i..2 * i + 2)
                .and_then(|h| u8::from_str_radix(h, 16).ok())
        };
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
            .split([',', ' ', '/'])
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
    Rgba {
        rgb: [0.0, 0.0, 0.0],
        a: 1.0,
    }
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

/// One stored mesh as GPU buffers: triangle positions+colours and a per-draw uniform
/// buffer with its bind group (the colour rides in the uniform, so a colour
/// change is a 160-byte write, never a buffer rebuild).
struct MeshGpu {
    vert: wgpu::Buffer,
    vert_count: u64,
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
    display: u32,
    wire: [f32; 3],
    cull: bool,
    axes: bool,
    plane: bool,
    pal: Pal,
    /// The objects in draw order, with their colours: the prop's list.
    order: Vec<(String, [f32; 3])>,
    /// Their GPU buffers, keyed by id — built when an id first appears.
    meshes: BTreeMap<String, MeshGpu>,
    pipeline: Option<wgpu::RenderPipeline>,
    pipeline_plate: Option<wgpu::RenderPipeline>,
    pipeline_line: Option<wgpu::RenderPipeline>,
    pipeline_key: Option<(wgpu::TextureFormat, bool)>,
    depth_view: Option<wgpu::TextureView>,
    depth_size: (u32, u32),
    bind_group_layout: Option<wgpu::BindGroupLayout>,
    /// The plate's draw: its own uniform buffer and bind group (the plate is
    /// also the bind group the lines draw with — `fs_line` reads no uniform).
    plate_uniform: Option<wgpu::Buffer>,
    plate_bind_group: Option<wgpu::BindGroup>,
    /// The axes and the plate edge: seven line instances at most.
    lines: Option<wgpu::Buffer>,
    /// The plate's fill: six model-space corners, rebuilt per frame.
    plate_verts: Option<wgpu::Buffer>,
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
            display: 0,
            wire: [0.7; 3],
            cull: true,
            axes: true,
            plane: true,
            pal: Pal::from_props(&[]),
            order: Vec::new(),
            meshes: BTreeMap::new(),
            pipeline: None,
            pipeline_plate: None,
            pipeline_line: None,
            pipeline_key: None,
            depth_view: None,
            depth_size: (0, 0),
            bind_group_layout: None,
            plate_uniform: None,
            plate_bind_group: None,
            lines: None,
            plate_verts: None,
        }
    }

    /// The interleaved vertex bytes of a stored mesh: position and colour per
    /// vertex, 24 bytes apart; a mesh without colours gets white.
    fn vertex_bytes(mesh: &store::StoredMesh) -> Vec<u8> {
        // Expand indexed inputs once so vertex_index % 3 identifies each
        // triangle corner, without storing a separate barycentric attribute.
        let n = if mesh.indices.is_empty() {
            mesh.positions.len() / 3
        } else {
            mesh.indices.len()
        };
        let mut bytes: Vec<u8> = Vec::with_capacity(n * 24);
        for i in 0..n {
            let v = if mesh.indices.is_empty() {
                i
            } else {
                mesh.indices[i] as usize
            };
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
        for row in [
            [sy, cy, 0.0],
            [-cy * sp, sy * sp, cp],
            [cy * cp, -sy * cp, sp],
        ] {
            put(&mut b, [row[0], row[1], row[2], 0.0]);
        }
        put(
            &mut b,
            [self.center[0], self.center[1], self.center[2], 0.0],
        );
        put(&mut b, [self.inv_radius, scale, PERSP, 0.0]);
        put(
            &mut b,
            [ox, oy, 2.0 / w.max(1) as f32, 2.0 / h.max(1) as f32],
        );
        b
    }

    /// One draw's full 160-byte uniform payload: the shared prefix, then the
    /// per-draw colour / lighting code, the colour mode and the light.
    fn payload(
        &self,
        prefix: &[u8],
        color: [f32; 3],
        lighting: f32,
        vcol: bool,
        mesh: bool,
    ) -> Vec<u8> {
        let mut b = Vec::with_capacity(160);
        b.extend_from_slice(prefix);
        let put = |b: &mut Vec<u8>, vals: [f32; 4]| {
            for v in vals {
                b.extend_from_slice(&v.to_le_bytes());
            }
        };
        put(&mut b, [color[0], color[1], color[2], lighting]);
        put(
            &mut b,
            [
                if mesh { self.colour_mode as f32 } else { 0.0 },
                if vcol { 1.0 } else { 0.0 },
                if mesh { self.display as f32 } else { 0.0 },
                0.0,
            ],
        );
        let lnorm = (0.4f32 * 0.4 + 0.55 * 0.55 + 0.75 * 0.75).sqrt();
        put(&mut b, [0.4 / lnorm, 0.55 / lnorm, 0.75 / lnorm, 0.0]);
        put(&mut b, [self.wire[0], self.wire[1], self.wire[2], 0.0]);
        b
    }

    /// One instance per line: two endpoints, colour and physical pixel width.
    /// The shader expands these to depth-tested screen-space quads. Axes use
    /// the orientation cube's 2-point stroke; the plate edge stays at 1 point.
    fn line_bytes(&self, px_per_point: f32) -> Vec<u8> {
        let a = self.inv_radius.recip() * 1.25;
        let s = self.plane_extent;
        let mut bytes = Vec::with_capacity(7 * 40);
        let mut line = |start: [f32; 3], end: [f32; 3], color: [f32; 3], width: f32| {
            for value in start
                .into_iter()
                .chain(end)
                .chain(color)
                .chain([width * px_per_point])
            {
                bytes.extend_from_slice(&value.to_le_bytes());
            }
        };
        if self.axes {
            for (i, d) in [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]
                .iter()
                .enumerate()
            {
                line(
                    [-a * d[0], -a * d[1], -a * d[2]],
                    [a * d[0], a * d[1], a * d[2]],
                    self.pal.axis[i],
                    2.0,
                );
            }
        }
        if self.plane {
            let corners = [[-s, -s, 0.0], [s, -s, 0.0], [s, s, 0.0], [-s, s, 0.0]];
            for i in 0..4 {
                line(corners[i], corners[(i + 1) % 4], self.pal.plane_edge, 1.0);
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
            for b in corners[i] {
                bytes.extend_from_slice(&b.to_le_bytes());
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
        self.bind_group_layout = Some(device.create_bind_group_layout(
            &wgpu::BindGroupLayoutDescriptor {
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
            },
        ));
        self.plate_uniform = Some(device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("mesh-scene/plate-uniforms"),
            size: 160,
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
            size: 7 * 40,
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
            "display" => self.display = int(),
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
                self.wire = pairs
                    .iter()
                    .find(|(k, _)| k == "wire")
                    .map_or([0.7; 3], |(_, c)| c.rgb);
                self.pal = Pal::from_props(&pairs);
            }
            "meshes" => {
                self.order.clear();
                let mut loaded = BTreeSet::new();
                if let Some(arr) = value.and_then(JsonValue::as_array) {
                    for entry in arr {
                        let id = entry
                            .get("id")
                            .and_then(JsonValue::as_str)
                            .unwrap_or("")
                            .to_string();
                        let color = parse_colour(
                            entry
                                .get("color")
                                .and_then(JsonValue::as_str)
                                .unwrap_or("#000000"),
                        );
                        if !id.is_empty() {
                            loaded.insert(id.clone());
                            if entry.get("visible").and_then(JsonValue::as_bool) != Some(false) {
                                self.order.push((id, color.rgb));
                            }
                        }
                    }
                }
                // Hidden objects stay uploaded until removed or replaced.
                self.meshes.retain(|id, _| loaded.contains(id));
            }
            _ => {}
        }
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        if frame.width() == 0 || frame.height() == 0 {
            return;
        }
        let device = frame.device();
        let queue = frame.queue();
        let format = frame.format();
        let key = (format, self.cull);
        if self.pipeline_key != Some(key) {
            self.pipeline = Some(self.fill_pipeline(device, format, self.cull, false));
            self.pipeline_plate = Some(self.fill_pipeline(device, format, false, true));
            self.pipeline_line = Some(self.line_pipeline(device, format));
            self.pipeline_key = Some(key);
        }
        let (w, h) = (frame.width(), frame.height());
        if self.depth_size != (w, h) && w > 0 && h > 0 {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("mesh-scene/depth"),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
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
            let uniform = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("mesh-scene/uniforms"),
                size: 160,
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
                    vert_count: (bytes.len() / 24) as u64,
                    vcol: !mesh.colors.is_empty(),
                    uniform,
                    bind_group,
                },
            );
        }

        // Every queue write happens before the pass is recorded: queue copies
        // complete before the pass runs, and the frame's accessors must all
        // be out of use before `frame.encoder()` takes the mutable borrow.
        let prefix = if !self.order.is_empty() {
            self.frame_prefix(w, h, frame.scale())
        } else {
            Vec::new()
        };
        if !self.order.is_empty() {
            if self.plane {
                let verts = self.plate_bytes();
                queue.write_buffer(self.plate_verts.as_ref().unwrap(), 0, &verts);
            }
            let uniforms = self.payload(&prefix, self.pal.plane, 0.0, false, false);
            queue.write_buffer(self.plate_uniform.as_ref().unwrap(), 0, &uniforms);
            for (id, color) in &self.order {
                if let Some(gpu) = self.meshes.get(id) {
                    let uniforms =
                        self.payload(&prefix, *color, self.lighting as f32, gpu.vcol, true);
                    queue.write_buffer(&gpu.uniform, 0, &uniforms);
                }
            }
            if self.axes || self.plane {
                let bytes = self.line_bytes(frame.scale());
                queue.write_buffer(self.lines.as_ref().unwrap(), 0, &bytes);
            }
        }

        // The frame: clear to the theme's background. An empty scene draws
        // nothing but the clear, as the canvas path does (its invitation text
        // is TSX's, not the renderer's).
        let mut pass = {
            let target = frame.target().clone(); // owned: no borrow conflict
            frame
                .encoder()
                .begin_render_pass(&wgpu::RenderPassDescriptor {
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
                        view: self.depth_view.as_ref().unwrap(),
                        depth_ops: Some(wgpu::Operations {
                            load: wgpu::LoadOp::Clear(1.0),
                            store: wgpu::StoreOp::Store,
                        }),
                        stencil_ops: None,
                    }),
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                })
        };

        if !self.order.is_empty() {
            // The plate first, without depth: it sits behind everything, exactly
            // as the canvas paints it before the objects. The mesh fills follow,
            // depth-tested so objects sort against each other.
            if self.plane {
                pass.set_pipeline(self.pipeline_plate.as_ref().unwrap());
                pass.set_bind_group(0, self.plate_bind_group.as_ref().unwrap(), &[]);
                pass.set_vertex_buffer(0, self.plate_verts.as_ref().unwrap().slice(..));
                pass.draw(0..6, 0..1);
            }
            pass.set_pipeline(self.pipeline.as_ref().unwrap());
            for (id, _) in &self.order {
                let Some(gpu) = self.meshes.get(id) else {
                    continue;
                };
                pass.set_bind_group(0, &gpu.bind_group, &[]);
                pass.set_vertex_buffer(0, gpu.vert.slice(..));
                pass.draw(0..gpu.vert_count as u32, 0..1);
            }

            // Axes and plate edges test against the mesh depth, so only
            // exposed segments remain visible.
            if self.axes || self.plane {
                pass.set_pipeline(self.pipeline_line.as_ref().unwrap());
                pass.set_bind_group(0, self.plate_bind_group.as_ref().unwrap(), &[]);
                pass.set_vertex_buffer(0, self.lines.as_ref().unwrap().slice(..));
                let mut drawn = 0u32;
                if self.axes {
                    pass.draw(0..6, 0..3);
                    drawn = 3;
                }
                if self.plane {
                    pass.draw(0..6, drawn..drawn + 4);
                }
            }
        }
    }
}

impl MeshScene {
    /// Meshes use depth testing and conventional CCW front faces. The
    /// decorative plate is two-sided and stays behind the mesh.
    fn fill_pipeline(
        &self,
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        cull: bool,
        plate: bool,
    ) -> wgpu::RenderPipeline {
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
                cull_mode: if cull && !plate {
                    Some(wgpu::Face::Back)
                } else {
                    None
                },
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(!plate),
                depth_compare: Some(if plate {
                    wgpu::CompareFunction::Always
                } else {
                    wgpu::CompareFunction::Less
                }),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        })
    }

    /// Instanced screen-space line quads, depth-tested against the mesh.
    fn line_pipeline(
        &self,
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
    ) -> wgpu::RenderPipeline {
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
                entry_point: Some("vs_line"),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: 40,
                    step_mode: wgpu::VertexStepMode::Instance,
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
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 24,
                            shader_location: 2,
                        },
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32,
                            offset: 36,
                            shader_location: 3,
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
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: None,
                ..Default::default()
            },
            // Retain mesh depth while hiding lines behind solid surfaces.
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(false),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        })
    }
}
