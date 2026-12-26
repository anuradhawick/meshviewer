//! OBJ: geometry lines `v`, `vn` and `f` (fan-triangulated, negative indices
//! allowed). `mtl` materials are out of scope, as in the TSX viewer.

use crate::mesh::{MeshData, fan};

pub fn parse(bytes: &[u8]) -> Result<MeshData, String> {
    let text = String::from_utf8_lossy(bytes);
    let mut positions: Vec<f32> = Vec::new();
    let mut normals: Vec<f32> = Vec::new();
    let mut indices: Vec<u32> = Vec::new();
    let mut v_count = 0u32;
    let mut vn_count = 0u32;

    for line in text.lines() {
        let mut words = line.split_whitespace();
        match words.next().unwrap_or("") {
            "v" => {
                let x = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                let y = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                let z = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                positions.extend_from_slice(&[x, y, z]);
                v_count += 1;
            }
            "vn" => {
                let x = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                let y = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                let z = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                normals.extend_from_slice(&[x, y, z]);
                vn_count += 1;
            }
            "f" => {
                // Corners are 1-based and may be negative (relative to the end);
                // each corner is `v[/vn[/vt]]`.
                let mut corners: Vec<u32> = Vec::new();
                for token in words {
                    let head = token.split('/').next().unwrap_or("0");
                    let mut i = head.parse::<i64>().unwrap_or(0);
                    if i < 0 {
                        i = v_count as i64 + i + 1;
                    }
                    corners.push((i - 1) as u32);
                }
                indices.extend(fan(&corners));
            }
            _ => {}
        }
    }

    let mut mesh = MeshData {
        positions,
        normals: None,
        colors: None,
        indices: None,
    };
    if vn_count as usize * 3 == mesh.positions.len() && !mesh.positions.is_empty() {
        mesh.normals = Some(normals);
    }
    if !indices.is_empty() {
        mesh.indices = Some(indices);
    }
    Ok(mesh)
}
