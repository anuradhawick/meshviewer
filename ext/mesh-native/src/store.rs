//! The mesh store: parsed meshes keyed by object id, for the GPU viewport.
//!
//! TSX puts a mesh once, when its object is created, and drops it when the
//! object goes away (src/state/document.ts); the renderer reads it on nsh's render thread
//! and builds the GPU buffers once per mesh — never per frame. The bytes
//! cross as the app's convention: raw little-endian (`Vec<u8>` ↔ `Uint8Array`).

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, OnceLock};

/// One stored mesh: positions and per-vertex colours as f32 triples, triangle
/// indices as u32 (empty for a triangle soup). All in the mesh's own order.
#[derive(Clone)]
pub struct StoredMesh {
    pub positions: Vec<f32>,
    pub colors: Vec<f32>,
    pub indices: Vec<u32>,
}

fn store() -> &'static Mutex<BTreeMap<String, Arc<StoredMesh>>> {
    static STORE: OnceLock<Mutex<BTreeMap<String, Arc<StoredMesh>>>> = OnceLock::new();
    STORE.get_or_init(Default::default)
}

/// Little-endian bytes as f32 triples; empty or short buffers give none.
fn f32s(bytes: &[u8]) -> Vec<f32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

/// Little-endian bytes as u32.
fn u32s(bytes: &[u8]) -> Vec<u32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

/// Store (or replace) the mesh under `id`; an empty buffer means the format
/// carries none of that part.
pub fn put(id: &str, positions: &[u8], colors: &[u8], indices: &[u8]) {
    store().lock().unwrap_or_else(|e| e.into_inner()).insert(
        id.into(),
        Arc::new(StoredMesh {
            positions: f32s(positions),
            colors: f32s(colors),
            indices: u32s(indices),
        }),
    );
}

/// Forget the mesh under `id`.
pub fn remove(id: &str) {
    store().lock().unwrap_or_else(|e| e.into_inner()).remove(id);
}

/// The stored mesh under `id`, if the app still holds it.
pub fn get(id: &str) -> Option<Arc<StoredMesh>> {
    store()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(id)
        .cloned()
}
