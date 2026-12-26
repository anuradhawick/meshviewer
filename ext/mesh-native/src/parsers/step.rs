//! STEP (ISO 10303-21): B-rep CAD solids, tessellated on open.
//!
//! A STEP file carries exact boundary-representation geometry — planes,
//! cylinders, NURBS surfaces trimmed by loops of curves — not triangles.
//! `haecceity` reads AP203 / AP214 / AP242, resolves the assembly's
//! placements and length units, and triangulates every face to a chordal
//! tolerance; this module merges the faces into the app's one-mesh payload.

use crate::mesh::MeshData;

/// A part 21 exchange file begins with the literal `ISO-10303-21;` (after an
/// optional UTF-8 BOM), whatever its extension.
pub fn is_step(bytes: &[u8]) -> bool {
    let body = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    let head = &body[..body.len().min(64)];
    String::from_utf8_lossy(head)
        .trim_start()
        .starts_with("ISO-10303-21")
}

pub fn parse(bytes: &[u8]) -> Result<MeshData, String> {
    let part = haecceity::step::read_step(bytes).map_err(|e| e.to_string())?;
    // Chordal deflection of 0.1% of the part's diagonal and 0.3 rad angular:
    // fine enough that curves read as smooth, coarse enough that large
    // assemblies stay quick.
    let bounds = part.bounds();
    let diagonal = ((bounds.max[0] - bounds.min[0]).powi(2)
        + (bounds.max[1] - bounds.min[1]).powi(2)
        + (bounds.max[2] - bounds.min[2]).powi(2))
    .sqrt();
    let deflection = (diagonal * 1e-3).max(1e-6);
    let meshes = part.mesh(deflection, 0.3);

    let mut positions: Vec<f32> = Vec::new();
    let mut indices: Vec<u32> = Vec::new();
    let mut meshed = 0;
    for face in meshes {
        // A face the tessellator refuses is left out; the rest still display.
        let Ok(face) = face else { continue };
        let base = (positions.len() / 3) as u32;
        for point in &face.points {
            positions.extend(point.iter().map(|&v| v as f32));
        }
        for triangle in &face.triangles {
            indices.extend(triangle.iter().map(|&i| base + i as u32));
        }
        meshed += 1;
    }
    if meshed == 0 {
        // finish() turns the empty mesh into "No geometry found in <name>".
        return Ok(MeshData::default());
    }
    // Normals stay empty: finish() derives smooth per-vertex normals, and
    // every face carries its own vertices, so shading is smooth within a face
    // and creased between faces — the look of a CAD part.
    Ok(MeshData {
        positions,
        normals: None,
        colors: None,
        indices: Some(indices),
    })
}
