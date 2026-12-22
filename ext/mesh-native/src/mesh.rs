//! The shared mesh representation and the geometry helpers every parser needs.

/// One parsed mesh: positions as xyz triples, optional per-vertex normals and
/// colours (rgb triples in 0..1), optional triangle indices.
#[derive(Clone, Default)]
pub struct MeshData {
    pub positions: Vec<f32>,
    pub normals: Option<Vec<f32>>,
    pub colors: Option<Vec<f32>>,
    pub indices: Option<Vec<u32>>,
}

impl MeshData {
    /// Validate the geometry and fill in smooth vertex normals when the format
    /// carries none but has indices.
    pub fn finish(mut self, name: &str) -> Result<MeshData, String> {
        if self.positions.is_empty() {
            return Err(format!("No geometry found in {name}"));
        }
        if self.normals.is_none() {
            if let Some(indices) = &self.indices {
                self.normals = Some(compute_normals(&self.positions, indices));
            }
        }
        Ok(self)
    }

    pub fn vertex_count(&self) -> usize {
        self.positions.len() / 3
    }

    pub fn triangle_count(&self) -> usize {
        match &self.indices {
            Some(indices) => indices.len() / 3,
            None => self.positions.len() / 9,
        }
    }
}

/// Unit face normal of triangle (a, b, c); indices into the position buffer.
pub fn face_normal(pos: &[f32], a: usize, b: usize, c: usize) -> [f32; 3] {
    let e = |v: usize, k: usize| pos[v * 3 + k] as f64;
    let ax = e(a, 0);
    let ay = e(a, 1);
    let az = e(a, 2);
    let e1 = [e(b, 0) - ax, e(b, 1) - ay, e(b, 2) - az];
    let e2 = [e(c, 0) - ax, e(c, 1) - ay, e(c, 2) - az];
    let n = [
        e1[1] * e2[2] - e1[2] * e2[1],
        e1[2] * e2[0] - e1[0] * e2[2],
        e1[0] * e2[1] - e1[1] * e2[0],
    ];
    let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if len == 0.0 {
        return [0.0, 0.0, 0.0];
    }
    [(n[0] / len) as f32, (n[1] / len) as f32, (n[2] / len) as f32]
}

/// Smooth per-vertex normals accumulated from triangle face normals.
pub fn compute_normals(positions: &[f32], indices: &[u32]) -> Vec<f32> {
    let mut normals = vec![0.0f32; positions.len()];
    for face in indices.chunks(3) {
        if face.len() < 3 {
            continue;
        }
        let n = face_normal(positions, face[0] as usize, face[1] as usize, face[2] as usize);
        for &v in face {
            normals[v as usize * 3] += n[0];
            normals[v as usize * 3 + 1] += n[1];
            normals[v as usize * 3 + 2] += n[2];
        }
    }
    for chunk in normals.chunks_exact_mut(3) {
        let len = (chunk[0] as f64).powi(2) + (chunk[1] as f64).powi(2) + (chunk[2] as f64).powi(2);
        let len = if len == 0.0 { 1.0 } else { len.sqrt() as f32 };
        chunk[0] /= len;
        chunk[1] /= len;
        chunk[2] /= len;
    }
    normals
}

/// Triangulate a face's corner list as a fan.
pub fn fan(corners: &[u32]) -> Vec<u32> {
    let mut out = Vec::with_capacity(corners.len().saturating_sub(2) * 3);
    if corners.len() < 3 {
        return out;
    }
    for i in 1..corners.len() - 1 {
        out.push(corners[0]);
        out.push(corners[i]);
        out.push(corners[i + 1]);
    }
    out
}

/// Little-endian bytes of a slice of f32 / u32, for crossing into TSX as Uint8Array.
pub fn f32_le_bytes(v: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(v.len() * 4);
    for x in v {
        out.extend_from_slice(&x.to_le_bytes());
    }
    out
}

/// Little-endian bytes back as a slice of f32 (the reverse of [`f32_le_bytes`]).
pub fn f32_from_bytes(b: &[u8]) -> Vec<f32> {
    b.chunks_exact(4)
        .map(|c| f32::from_le_bytes(c.try_into().expect("chunk of 4 bytes")))
        .collect()
}

/// Little-endian bytes back as a slice of u32.
pub fn u32_from_bytes(b: &[u8]) -> Vec<u32> {
    b.chunks_exact(4)
        .map(|c| u32::from_le_bytes(c.try_into().expect("chunk of 4 bytes")))
        .collect()
}

/// Little-endian bytes of a slice of u16.
pub fn u16_le_bytes(v: &[u16]) -> Vec<u8> {
    let mut out = Vec::with_capacity(v.len() * 2);
    for x in v {
        out.extend_from_slice(&x.to_le_bytes());
    }
    out
}

// The renderer's quantisation constants, shared with the TypeScript tables in
// `src/render.ts` — a face brightness `BRIGHT_MIN + BRIGHT_SPAN * l / (LEVELS - 1)`
// for colour-table level `l` in `0..LEVELS`, and `DEPTH_LEVELS` painter's-sort
// buckets. Keeping them here means the native `collect` and the JS fallback
// produce byte-identical levels.
pub const BRIGHT_MIN: f32 = 0.3;
pub const BRIGHT_SPAN: f32 = 0.7;
pub const LEVELS: usize = 64;
pub const DEPTH_LEVELS: u32 = 512;

/// Quantise a brightness in BRIGHT_MIN..1 to a colour-table level (the TS
/// `brightLevel`, at native speed).
pub fn quantise(bright: f32) -> u32 {
    let l = ((bright - BRIGHT_MIN) / BRIGHT_SPAN * (LEVELS as f32 - 1.0)).round();
    (l.max(0.0) as u32).min(LEVELS as u32 - 1)
}

pub fn u32_le_bytes(v: &[u32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(v.len() * 4);
    for x in v {
        out.extend_from_slice(&x.to_le_bytes());
    }
    out
}