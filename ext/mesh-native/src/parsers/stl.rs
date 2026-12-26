//! STL: binary (84-byte header + 50 bytes per triangle) and ASCII.

use crate::mesh::MeshData;

/// A binary STL is exactly 84 + 50 * triangleCount bytes.
pub fn is_binary(bytes: &[u8]) -> bool {
    if bytes.len() < 84 {
        return false;
    }
    let count = u32::from_le_bytes(bytes[80..84].try_into().unwrap()) as u64;
    bytes.len() == 84 + count as usize * 50
}

pub fn parse(bytes: &[u8]) -> Result<MeshData, String> {
    if is_binary(bytes) {
        parse_binary(bytes)
    } else {
        parse_ascii(bytes)
    }
}

fn parse_binary(bytes: &[u8]) -> Result<MeshData, String> {
    let count = u32::from_le_bytes(bytes[80..84].try_into().unwrap()) as usize;
    let mut positions = Vec::with_capacity(count * 9);
    let mut normals = Vec::with_capacity(count * 9);
    for f in 0..count {
        let rec = &bytes[84 + f * 50..84 + f * 50 + 50];
        // Every vertex belongs to one triangle, so its normal is the face normal.
        let n0 = f32::from_le_bytes(rec[0..4].try_into().unwrap());
        let n1 = f32::from_le_bytes(rec[4..8].try_into().unwrap());
        let n2 = f32::from_le_bytes(rec[8..12].try_into().unwrap());
        for _ in 0..3 {
            normals.extend_from_slice(&[n0, n1, n2]);
        }
        for i in 0..9 {
            positions.push(f32::from_le_bytes(
                rec[12 + i * 4..16 + i * 4].try_into().unwrap(),
            ));
        }
    }
    Ok(MeshData {
        positions,
        normals: Some(normals),
        colors: None,
        indices: None,
    })
}

fn parse_ascii(bytes: &[u8]) -> Result<MeshData, String> {
    let text = String::from_utf8_lossy(bytes);
    let mut positions: Vec<f32> = Vec::new();
    let mut normals: Vec<f32> = Vec::new();
    let mut nx = 0.0f32;
    let mut ny = 0.0f32;
    let mut nz = 0.0f32;
    for line in text.lines() {
        let mut words = line.split_whitespace();
        match words.next().unwrap_or("") {
            "facet" => {
                if words.next() == Some("normal") {
                    let mut nums = words.filter_map(|w| w.parse::<f32>().ok());
                    nx = nums.next().unwrap_or(0.0);
                    ny = nums.next().unwrap_or(0.0);
                    nz = nums.next().unwrap_or(0.0);
                }
            }
            "vertex" => {
                let x = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                let y = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                let z = words.next().and_then(|w| w.parse().ok()).unwrap_or(0.0);
                positions.extend_from_slice(&[x, y, z]);
                normals.extend_from_slice(&[nx, ny, nz]);
            }
            _ => {}
        }
    }
    Ok(MeshData {
        positions,
        normals: Some(normals),
        colors: None,
        indices: None,
    })
}
