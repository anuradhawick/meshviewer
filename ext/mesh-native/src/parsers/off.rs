//! OFF, and the coloured variants COFF / NOFF: face colours become per-vertex
//! colours by splitting the corners.

use crate::mesh::{MeshData, fan};

pub fn parse(bytes: &[u8]) -> Result<MeshData, String> {
    let text = String::from_utf8_lossy(bytes);
    let lines: Vec<&str> = text
        .lines()
        .map(|l| l.split('#').next().unwrap_or("").trim())
        .filter(|l| !l.is_empty())
        .collect();
    if lines.is_empty() {
        return Err("OFF file is empty".into());
    }

    let magic_words: Vec<&str> = lines[0].split_whitespace().collect();
    let magic = magic_words[0].to_uppercase();
    if magic != "OFF" && magic != "COFF" && magic != "NOFF" {
        return Err(format!("Not an OFF file: {magic}"));
    }
    let per_face_colors = magic == "COFF";

    // The counts line ("vertices faces edges") may share the first line with
    // the magic word, or sit alone on the second.
    let mut counts: Vec<f64> = magic_words
        .iter()
        .skip(1)
        .filter_map(|w| w.parse().ok())
        .collect();
    let mut li = if counts.len() < 2 || !counts[1].is_finite() {
        counts = lines
            .get(1)
            .map(|l| {
                l.split_whitespace()
                    .filter_map(|w| w.parse().ok())
                    .collect()
            })
            .unwrap_or_default();
        2
    } else {
        1
    };
    let n_vertices = counts.first().copied().unwrap_or(0.0) as usize;
    let n_faces = counts.get(1).copied().unwrap_or(0.0) as usize;

    let mut positions: Vec<f32> = Vec::with_capacity(n_vertices * 3);
    let mut colors: Option<Vec<f32>> = per_face_colors.then(Vec::new);
    let mut indices: Vec<u32> = Vec::new();

    for _ in 0..n_vertices {
        let words: Vec<&str> = lines
            .get(li)
            .copied()
            .unwrap_or("")
            .split_whitespace()
            .collect();
        li += 1;
        let x = words.first().and_then(|w| w.parse().ok()).unwrap_or(0.0);
        let y = words.get(1).and_then(|w| w.parse().ok()).unwrap_or(0.0);
        let z = words.get(2).and_then(|w| w.parse().ok()).unwrap_or(0.0);
        positions.extend_from_slice(&[x, y, z]);
    }
    // Face colours split corners into fresh vertices; the corner indices name
    // the vertex block read above, so keep a snapshot to copy from.
    let base_positions = if per_face_colors {
        positions.clone()
    } else {
        Default::default()
    };

    for _ in 0..n_faces {
        let Some(line) = lines.get(li) else { break };
        let words: Vec<&str> = line.split_whitespace().collect();
        li += 1;
        let corner_count = words
            .first()
            .and_then(|w| w.parse::<usize>().ok())
            .unwrap_or(0);
        if per_face_colors {
            // Face line: count r g b i0 i1 ... — expand the fan into coloured vertices.
            let r = words
                .get(1)
                .and_then(|w| w.parse::<f32>().ok())
                .unwrap_or(0.0)
                / 255.0;
            let g = words
                .get(2)
                .and_then(|w| w.parse::<f32>().ok())
                .unwrap_or(0.0)
                / 255.0;
            let b = words
                .get(3)
                .and_then(|w| w.parse::<f32>().ok())
                .unwrap_or(0.0)
                / 255.0;
            let corners: Vec<u32> = words
                .iter()
                .skip(4)
                .take(corner_count)
                .filter_map(|w| w.parse::<u32>().ok())
                .collect();
            let base = (positions.len() / 3) as u32;
            for t in 0..corners.len().saturating_sub(2) {
                for &ci in &[corners[0], corners[t], corners[t + 1]] {
                    let start = ci as usize * 3;
                    // Malformed corner indices must not panic the parser.
                    let pos = base_positions
                        .get(start..start + 3)
                        .map(|p| [p[0], p[1], p[2]])
                        .unwrap_or([0.0, 0.0, 0.0]);
                    positions.extend_from_slice(&pos);
                    colors.as_mut().unwrap().extend_from_slice(&[r, g, b]);
                }
                indices.extend_from_slice(&[
                    base + 3 * t as u32,
                    base + 3 * t as u32 + 1,
                    base + 3 * t as u32 + 2,
                ]);
            }
        } else {
            let corners: Vec<u32> = words
                .iter()
                .skip(1)
                .take(corner_count)
                .filter_map(|w| w.parse().ok())
                .collect();
            indices.extend(fan(&corners));
        }
    }

    let mesh = MeshData {
        positions,
        normals: None,
        colors: colors.filter(|c| !c.is_empty()),
        indices: (!indices.is_empty()).then_some(indices),
    };
    Ok(mesh)
}
