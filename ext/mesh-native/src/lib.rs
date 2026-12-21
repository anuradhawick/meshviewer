//! mesh-native: native file IO and mesh parsing for the Mesh Viewer app.
//!
//! TSX reaches it through [`MeshNative`]; every buffer crosses as raw
//! little-endian bytes (`Vec<u8>` ↔ `Uint8Array`), which TSX wraps in a
//! `Float32Array` / `Uint32Array` view. Parsing runs off the engine thread.

use std::collections::BTreeMap;

use nsh_core::prelude::*;

mod mesh;
mod parsers;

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

    /// Parse mesh bytes already in hand (the system file picker's).
    ///
    /// Resolves with the parsed mesh's buffers; rejects with the failure's message.
    pub async fn parse(name: String, bytes: Vec<u8>) -> Result<Payload, String> {
        Self::parse_with(name, bytes).await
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