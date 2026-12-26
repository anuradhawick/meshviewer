//! Format dispatch: by file extension, sniffing the content when the extension
//! is missing or unknown (as the TSX viewer does).

use crate::mesh::MeshData;

mod gltf;
mod obj;
mod off;
mod ply;
mod step;
mod stl;
mod threemf;

pub fn parse(name: &str, bytes: &[u8]) -> Result<MeshData, String> {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let mesh = match ext.as_str() {
        "obj" => obj::parse(bytes)?,
        "stl" => stl::parse(bytes)?,
        "ply" => ply::parse(bytes)?,
        "glb" | "gltf" => gltf::parse(bytes)?,
        "off" => off::parse(bytes)?,
        "3mf" => threemf::parse(bytes)?,
        "step" | "stp" => step::parse(bytes)?,
        _ => {
            if stl::is_binary(bytes) {
                stl::parse(bytes)?
            } else if step::is_step(bytes) {
                step::parse(bytes)?
            } else {
                return Err(format!("Unsupported file type: {name}"));
            }
        }
    };
    mesh.finish(name)
}
