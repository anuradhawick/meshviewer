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
    map.insert(
        "positions".into(),
        Some(mesh::f32_le_bytes(&mesh.positions)),
    );
    map.insert(
        "normals".into(),
        mesh.normals
            .as_ref()
            .filter(|n| !n.is_empty())
            .map(|n| mesh::f32_le_bytes(n)),
    );
    map.insert(
        "colors".into(),
        mesh.colors
            .as_ref()
            .filter(|c| !c.is_empty())
            .map(|c| mesh::f32_le_bytes(c)),
    );
    map.insert(
        "indices".into(),
        mesh.indices
            .as_ref()
            .filter(|i| !i.is_empty())
            .map(|i| mesh::u32_le_bytes(i)),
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
    /// Pick mesh paths with the platform dialog, keeping paths for recents.
    pub async fn pick_files() -> Result<Vec<String>, String> {
        use nsh_core::file_dialog::{FileDialog, FileFilter};
        let dialog = FileDialog::new().filter(FileFilter::new(
            "Meshes",
            [
                "stl", "obj", "ply", "glb", "gltf", "off", "3mf", "step", "stp",
            ],
        ));
        let paths = dialog.open_files().await?;
        Ok(paths
            .into_iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect())
    }

    /// Native loads (including recents) need not have a JS filesystem grant.
    pub async fn open_containing_folder(path: String) -> Result<(), String> {
        reveal_path(std::path::absolute(path).map_err(|e| e.to_string())?).await
    }

    /// Source file size in bytes and available timestamps in Unix milliseconds.
    pub async fn file_info(path: String) -> Result<BTreeMap<String, f64>, String> {
        let metadata = blocking(move || std::fs::metadata(path))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        let mut info = BTreeMap::from([("size".to_string(), metadata.len() as f64)]);
        for (key, time) in [
            ("created", metadata.created()),
            ("modified", metadata.modified()),
        ] {
            if let Ok(time) = time {
                let ms = match time.duration_since(std::time::UNIX_EPOCH) {
                    Ok(d) => d.as_millis() as f64,
                    Err(e) => -(e.duration().as_millis() as f64),
                };
                info.insert(key.to_string(), ms);
            }
        }
        Ok(info)
    }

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
        for chunk in pos.as_chunks::<3>().0 {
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
        let center = [
            (min[0] + max[0]) / 2.0,
            (min[1] + max[1]) / 2.0,
            (min[2] + max[2]) / 2.0,
        ];
        let mut radius_sq = 0f32;
        for chunk in pos.as_chunks::<3>().0 {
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
        map.insert(
            "radius".into(),
            Some(mesh::f32_le_bytes(&[if radius > 0.0 {
                radius
            } else {
                1.0
            }])),
        );
        map.insert(
            "size".into(),
            Some(mesh::f32_le_bytes(&[
                max[0] - min[0],
                max[1] - min[1],
                max[2] - min[2],
            ])),
        );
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
