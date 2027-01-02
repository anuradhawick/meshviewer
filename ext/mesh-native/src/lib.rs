//! mesh-native: native file IO and mesh parsing for the Mesh Viewer app.
//!
//! Geometry stays native. TSX receives counts and bounds for each store key.

use std::collections::BTreeMap;

use nsh_core::prelude::*;
use nsh_gpu::GpuRegistry;

mod gpu;
mod mesh;
mod parsers;
mod store;

pub use mesh::MeshData;

fn register_mesh(id: &str, mesh: MeshData) -> Result<BTreeMap<String, f64>, String> {
    if mesh.vertex_count() == 0 {
        return Err("No geometry found".into());
    }
    let mut min = [f64::INFINITY; 3];
    let mut max = [f64::NEG_INFINITY; 3];
    for point in mesh.positions.as_chunks::<3>().0 {
        for k in 0..3 {
            let v = f64::from(point[k]);
            if !v.is_finite() {
                return Err("Non-finite vertex coordinate".into());
            }
            min[k] = min[k].min(v);
            max[k] = max[k].max(v);
        }
    }
    let colors = mesh.colors.as_deref().unwrap_or_default();
    let summary = BTreeMap::from([
        ("vertexCount".into(), mesh.vertex_count() as f64),
        ("triangleCount".into(), mesh.triangle_count() as f64),
        ("hasColors".into(), f64::from(!colors.is_empty())),
        ("minX".into(), min[0]),
        ("minY".into(), min[1]),
        ("minZ".into(), min[2]),
        ("maxX".into(), max[0]),
        ("maxY".into(), max[1]),
        ("maxZ".into(), max[2]),
    ]);
    store::put(
        id,
        &mesh::f32_le_bytes(&mesh.positions),
        &mesh::f32_le_bytes(colors),
        &mesh::u32_le_bytes(mesh.indices.as_deref().unwrap_or_default()),
    );
    Ok(summary)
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

    /// Parse and register geometry on a worker. Only the summary crosses into JS.
    pub async fn load(path: String, id: String) -> Result<BTreeMap<String, f64>, String> {
        blocking(move || {
            let bytes = std::fs::read(&path).map_err(|e| format!("{path}: {e}"))?;
            let name = path.rsplit(['/', '\\']).next().unwrap_or(&path);
            let mesh = parsers::parse(name, &bytes)?;
            drop(bytes);
            register_mesh(&id, mesh)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Forget the mesh stored under `id` (its object was removed or closed).
    pub fn drop_mesh(id: String) {
        store::remove(&id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summary_matches_stored_indexed_geometry() {
        let id = "indexed-test";
        let mesh = MeshData {
            positions: vec![-2., 0., 1., 4., 0., 1., 4., 3., 1., -2., 3., 1.],
            indices: Some(vec![0, 1, 2, 0, 2, 3]),
            colors: Some(vec![0.5; 12]),
            ..Default::default()
        };
        let summary = register_mesh(id, mesh.clone()).unwrap();
        assert_eq!(summary["vertexCount"], 4.);
        assert_eq!(summary["triangleCount"], 2.);
        assert_eq!(summary["hasColors"], 1.);
        assert_eq!(summary["minX"], -2.);
        assert_eq!(summary["maxY"], 3.);
        assert_eq!(summary["minZ"], summary["maxZ"]);
        let stored = store::get(id).unwrap();
        assert_eq!(stored.positions, mesh.positions);
        assert_eq!(stored.colors, mesh.colors.unwrap());
        assert_eq!(stored.indices, mesh.indices.unwrap());
        MeshNative::drop_mesh(id.into());
        assert!(store::get(id).is_none());
    }

    #[test]
    fn invalid_load_does_not_register_geometry() {
        let id = "empty-test";
        assert!(register_mesh(id, MeshData::default()).is_err());
        assert!(store::get(id).is_none());
    }
}
