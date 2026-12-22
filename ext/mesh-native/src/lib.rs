//! mesh-native: native file IO and mesh parsing for the Mesh Viewer app.
//!
//! TSX reaches it through [`MeshNative`]; every buffer crosses as raw
//! little-endian bytes (`Vec<u8>` ↔ `Uint8Array`), which TSX wraps in a
//! `Float32Array` / `Uint32Array` view. Parsing runs off the engine thread.

use std::collections::BTreeMap;

use nsh_core::prelude::*;
use nsh_gpu::GpuRegistry;

mod gpu;
mod mesh;
mod parsers;
mod store;

pub use mesh::MeshData;

/// The parsed mesh as raw little-endian byte buffers: an empty or absent
/// buffer means the format carries none.
pub type Payload = BTreeMap<String, Option<Vec<u8>>>;

fn payload_of(mesh: &MeshData) -> Payload {
    let mut map: Payload = BTreeMap::new();
    map.insert("positions".into(), Some(mesh::f32_le_bytes(&mesh.positions)));
    map.insert(
        "normals".into(),
        mesh.normals.as_ref().filter(|n| !n.is_empty()).map(|n| mesh::f32_le_bytes(n)),
    );
    map.insert(
        "colors".into(),
        mesh.colors.as_ref().filter(|c| !c.is_empty()).map(|c| mesh::f32_le_bytes(c)),
    );
    map.insert(
        "indices".into(),
        mesh.indices.as_ref().filter(|i| !i.is_empty()).map(|i| mesh::u32_le_bytes(i)),
    );
    map
}

#[native_module("mesh-native")]
fn native(registry: &mut Registry) {
    registry.module::<MeshNative>();
    // The GPU viewport: TSX mounts it with gpuView("mesh/scene", …); its
    // renderer draws the view's box on nsh's render thread, one draw call
    // per frame, never in JS.
    registry.gpu_renderer("mesh/scene", gpu::MeshScene::new);
}

/// Native mesh IO: read and parse mesh files at native speed.
#[module]
pub struct MeshNative;

#[module]
impl MeshNative {
    /// Read a file from disk and parse it. The path is checked by the caller's
    /// own grants; Rust reads with the app's process permissions, so there is
    /// no size cap here (the TSX `fs/promises` readFile caps at 64 MiB).
    ///
    /// Resolves with the parsed mesh's buffers; rejects with the failure's message.
    pub async fn load(path: String) -> Result<Payload, String> {
        let name = path.rsplit('/').next().unwrap_or(&path).to_string();
        let target = path.clone();
        let read = blocking(move || std::fs::read(&target)).await;
        // `blocking` wraps the closure's Result in a JoinError envelope.
        let bytes = read
            .map_err(|e| e.to_string())?
            .map_err(|e| format!("{path}: {e}"))?;
        Self::parse_with(name, bytes).await
    }

    /// The axis-aligned bounds of a position buffer: centre, radius, size —
    /// the same values the TypeScript `boundsOf` computes, at native speed
    /// (a large mesh's bounds is a loop the interpreter pays per vertex for).
    pub fn bounds(positions: Vec<u8>) -> Payload {
        let pos = mesh::f32_from_bytes(&positions);
        let mut min = [f32::INFINITY; 3];
        let mut max = [f32::NEG_INFINITY; 3];
        for chunk in pos.chunks_exact(3) {
            for k in 0..3 {
                let v = chunk[k];
                if v < min[k] {
                    min[k] = v;
                }
                if v > max[k] {
                    max[k] = v;
                }
            }
        }
        let center = [(min[0] + max[0]) / 2.0, (min[1] + max[1]) / 2.0, (min[2] + max[2]) / 2.0];
        let mut radius_sq = 0f32;
        for chunk in pos.chunks_exact(3) {
            let mut d = 0f32;
            for k in 0..3 {
                let e = chunk[k] - center[k];
                d += e * e;
            }
            if d > radius_sq {
                radius_sq = d;
            }
        }
        let radius = radius_sq.sqrt();
        let mut map: Payload = BTreeMap::new();
        map.insert("center".into(), Some(mesh::f32_le_bytes(&center)));
        map.insert("radius".into(), Some(mesh::f32_le_bytes(&[if radius > 0.0 { radius } else { 1.0 }])));
        map.insert("size".into(), Some(mesh::f32_le_bytes(&[max[0] - min[0], max[1] - min[1], max[2] - min[2]])));
        map
    }

    /// Cull, light and depth-bucket one object's faces in native code: the
    /// per-face pass — winding cull, face normal, view rotation, lighting and
    /// the quantised depth / colour levels — moved out of the scripting engine.
    /// This is the loop whose cost scales with the mesh, so it runs natively.
    ///
    /// The buffers cross as raw little-endian bytes (`Vec<u8>`), the convention
    /// of [`Self::parse`]; `indices` empty means the positions are a triangle
    /// soup. The reply carries the kept faces: `tri` (u32, object-local face
    /// numbers), `depth` (u16 sort buckets), `fill` (u32 packed
    /// `(object << 6) | brightness level`), `stroke` (u8 brightness level)
    /// and, when `want_vnorm`, `vn` (f32 view-space normals per kept face).
    #[allow(clippy::too_many_arguments)]
    pub fn collect(
        positions: Vec<u8>,
        indices: Vec<u8>,
        sx: Vec<u8>,
        sy: Vec<u8>,
        vz: Vec<u8>,
        matrix: Vec<u8>,
        cull: bool,
        lighting: u32,
        fill_base: u32,
        want_vnorm: bool,
    ) -> Payload {
        let pos = mesh::f32_from_bytes(&positions);
        let idx = mesh::u32_from_bytes(&indices);
        let sx = mesh::f32_from_bytes(&sx);
        let sy = mesh::f32_from_bytes(&sy);
        let vz = mesh::f32_from_bytes(&vz);
        let m = mesh::f32_from_bytes(&matrix);
        // The light direction [0.4, 0.55, 0.75] normalised once, not per face.
        let lnorm = (0.4f32 * 0.4 + 0.55 * 0.55 + 0.75 * 0.75).sqrt();
        let lx = 0.4 / lnorm;
        let ly = 0.55 / lnorm;
        let lz = 0.75 / lnorm;
        let n = pos.len() / 3;
        let face_count = if idx.is_empty() { n / 3 } else { idx.len() / 3 };
        let mut tri: Vec<u32> = Vec::with_capacity(face_count);
        let mut depth: Vec<u16> = Vec::with_capacity(face_count);
        let mut fill: Vec<u32> = Vec::with_capacity(face_count);
        let mut stroke: Vec<u8> = Vec::with_capacity(face_count);
        let mut vn: Vec<f32> = if want_vnorm { Vec::with_capacity(face_count * 3) } else { Vec::new() };
        for f in 0..face_count {
            let a = if idx.is_empty() { f * 3 } else { idx[f * 3] as usize };
            let b = if idx.is_empty() { f * 3 + 1 } else { idx[f * 3 + 1] as usize };
            let c = if idx.is_empty() { f * 3 + 2 } else { idx[f * 3 + 2] as usize };
            // Screen-space winding: outward faces of an outward-CCW mesh come
            // out with a negative signed area (canvas y points down).
            let area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sy[b] - sy[a]) * (sx[c] - sx[a]);
            if cull && area >= 0.0 {
                continue;
            }
            // The face normal in view space, from the world-space triangle.
            let ax = pos[a * 3];
            let ay = pos[a * 3 + 1];
            let az = pos[a * 3 + 2];
            let e1x = pos[b * 3] - ax;
            let e1y = pos[b * 3 + 1] - ay;
            let e1z = pos[b * 3 + 2] - az;
            let e2x = pos[c * 3] - ax;
            let e2y = pos[c * 3 + 1] - ay;
            let e2z = pos[c * 3 + 2] - az;
            let mut nx = e1y * e2z - e1z * e2y;
            let mut ny = e1z * e2x - e1x * e2z;
            let mut nz = e1x * e2y - e1y * e2x;
            let len = (nx * nx + ny * ny + nz * nz).sqrt();
            let inv = if len > 0.0 { 1.0 / len } else { 1.0 };
            nx *= inv;
            ny *= inv;
            nz *= inv;
            let vnx = m[0] * nx + m[1] * ny + m[2] * nz;
            let vny = m[3] * nx + m[4] * ny + m[5] * nz;
            let vnz = m[6] * nx + m[7] * ny + m[8] * nz;
            let dot = vnx * lx + vny * ly + vnz * lz;
            let bright = match lighting {
                0 => 1.0,
                2 => mesh::BRIGHT_MIN + mesh::BRIGHT_SPAN * dot.abs(),
                _ => mesh::BRIGHT_MIN + mesh::BRIGHT_SPAN * dot.max(0.0),
            };
            tri.push(f as u32);
            let d = (((vz[a] + vz[b] + vz[c]) / 3.0 + 2.0) / 4.0) * (mesh::DEPTH_LEVELS - 1) as f32;
            depth.push(d.round().max(0.0).min((mesh::DEPTH_LEVELS - 1) as f32) as u16);
            stroke.push(mesh::quantise(bright.max(0.5)) as u8);
            fill.push(fill_base | mesh::quantise(bright));
            if want_vnorm {
                vn.push(vnx);
                vn.push(vny);
                vn.push(vnz);
            }
        }
        let mut map: Payload = BTreeMap::new();
        map.insert("tri".into(), Some(mesh::u32_le_bytes(&tri)));
        map.insert("depth".into(), Some(mesh::u16_le_bytes(&depth)));
        map.insert("fill".into(), Some(mesh::u32_le_bytes(&fill)));
        map.insert("stroke".into(), Some(stroke));
        if want_vnorm {
            map.insert("vn".into(), Some(mesh::f32_le_bytes(&vn)));
        }
        map
    }

    /// Parse mesh bytes already in hand (the system file picker's).
    ///
    /// Resolves with the parsed mesh's buffers; rejects with the failure's message.
    pub async fn parse(name: String, bytes: Vec<u8>) -> Result<Payload, String> {
        Self::parse_with(name, bytes).await
    }

    /// Keep a parsed mesh for the GPU viewport under `id`, or drop it when its
    /// object goes away: the renderer draws what the store holds, one buffer
    /// set per object, built once — the mesh bytes never cross to JS per frame.
    pub fn put_mesh(id: String, positions: Vec<u8>, colors: Vec<u8>, indices: Vec<u8>) {
        store::put(&id, &positions, &colors, &indices);
    }

    /// Forget the mesh stored under `id` (its object was removed or closed).
    pub fn drop_mesh(id: String) {
        store::remove(&id);
    }

    /// Project mesh vertices to screen space in native code: centre-normalise,
    /// rotate by the camera matrix, perspective-divide, scale and offset.
    ///
    /// This is the renderer's per-vertex transform — the one loop whose cost
    /// scales with the mesh — moved out of the scripting engine into native
    /// code. The buffers cross as raw little-endian bytes (`Vec<u8>`), the
    /// same convention as [`Self::parse`]; the reply carries the three result
    /// buffers (`sx`, `sy`, `vz`) as bytes, wrapped by TSX into Float32Arrays.
    pub fn project(
        positions: Vec<u8>,
        matrix: Vec<u8>,
        center: Vec<u8>,
        inv_radius: f32,
        scale: f32,
        ox: f32,
        oy: f32,
    ) -> Payload {
        const PERSP: f32 = 3.5;
        let pos = mesh::f32_from_bytes(&positions);
        let m = mesh::f32_from_bytes(&matrix);
        let c = mesh::f32_from_bytes(&center);
        let n = pos.len() / 3;
        let mut sx = vec![0f32; n];
        let mut sy = vec![0f32; n];
        let mut vz = vec![0f32; n];
        for v in 0..n {
            let x = (pos[v * 3] - c[0]) * inv_radius;
            let y = (pos[v * 3 + 1] - c[1]) * inv_radius;
            let z = (pos[v * 3 + 2] - c[2]) * inv_radius;
            let rx = m[0] * x + m[1] * y + m[2] * z;
            let ry = m[3] * x + m[4] * y + m[5] * z;
            let rz = m[6] * x + m[7] * y + m[8] * z;
            let denom = PERSP - rz;
            let pf = PERSP / if denom > 0.4 { denom } else { 0.4 };
            sx[v] = ox + rx * pf * scale;
            sy[v] = oy - ry * pf * scale;
            vz[v] = rz;
        }
        let mut map: Payload = BTreeMap::new();
        map.insert("sx".into(), Some(mesh::f32_le_bytes(&sx)));
        map.insert("sy".into(), Some(mesh::f32_le_bytes(&sy)));
        map.insert("vz".into(), Some(mesh::f32_le_bytes(&vz)));
        map
    }

    async fn parse_with(name: String, bytes: Vec<u8>) -> Result<Payload, String> {
        // Parsing is CPU work: run it off the engine thread. `blocking` wraps
        // the closure's own Result in a JoinError envelope, so unwrap both layers.
        let parsed = blocking(move || parsers::parse(&name, &bytes)).await;
        match parsed {
            Ok(Ok(mesh)) => Ok(payload_of(&mesh)),
            Ok(Err(message)) => Err(message),
            Err(e) => Err(e.to_string()),
        }
    }
}