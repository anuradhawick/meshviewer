//! glTF 2.0: the GLB container, or a .gltf with an embedded (data URI) buffer.
//! Accessors are decoded component-wise; integer components are de-normalised
//! when the accessor says so.

use crate::mesh::{MeshData, compute_normals};

/// componentType -> (byte size, de-normalisation divisor; 0 = none).
fn component(component_type: u64) -> Option<(usize, u64)> {
    Some(match component_type {
        5120 => (1, 127),   // BYTE
        5121 => (1, 255),   // UNSIGNED_BYTE
        5122 => (2, 32767), // SHORT
        5123 => (2, 65535), // UNSIGNED_SHORT
        5125 => (4, 0),     // UNSIGNED_INT (indices only)
        5126 => (4, 0),     // FLOAT
        _ => return None,
    })
}

/// The glTF document's binary buffer plus its accessor table.
struct Doc {
    bin: Vec<u8>,
    /// Per buffer view: (byte offset, byte stride, length).
    views: Vec<(usize, usize, usize)>,
    accessors: Vec<serde_json::Value>,
}

impl Doc {
    /// One accessor of `componentType`, expanded to `width` components per element.
    fn read(&self, index: usize, width: usize) -> Result<Vec<f32>, String> {
        let acc = self
            .accessors
            .get(index)
            .ok_or("glTF accessor references a missing accessor")?;
        let component_type = acc
            .get("componentType")
            .and_then(|v| v.as_u64())
            .ok_or("glTF accessor has no componentType")?;
        let (size, max) = component(component_type)
            .ok_or_else(|| format!("Unknown glTF component type {component_type}"))?;
        let count = acc
            .get("count")
            .and_then(|v| v.as_u64())
            .ok_or("glTF accessor has no count")? as usize;
        let normalized = acc
            .get("normalized")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let view_index = acc.get("bufferView").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        let (view_off, stride, _len) = *self
            .views
            .get(view_index)
            .ok_or("glTF accessor references a missing buffer view")?;
        let acc_off = acc.get("byteOffset").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        let base = view_off + acc_off;
        let row = stride.max(size * width);

        let mut out = vec![0.0f32; count * width];
        for i in 0..count {
            for c in 0..width {
                let o = base + i * row + c * size;
                if o + size > self.bin.len() {
                    return Err("glTF accessor runs past its buffer".into());
                }
                let mut v = self.scalar(o, size, component_type)?;
                if normalized && max > 0 {
                    v /= max as f64;
                }
                out[i * width + c] = v as f32;
            }
        }
        Ok(out)
    }

    fn scalar(&self, offset: usize, size: usize, component_type: u64) -> Result<f64, String> {
        let bytes = &self.bin[offset..offset + size];
        Ok(match component_type {
            5120 => bytes[0] as i8 as f64,
            5121 => bytes[0] as f64,
            5122 => i16::from_le_bytes(bytes.try_into().unwrap()) as f64,
            5123 => u16::from_le_bytes(bytes.try_into().unwrap()) as f64,
            5125 => u32::from_le_bytes(bytes.try_into().unwrap()) as f64,
            _ => f32::from_le_bytes(bytes.try_into().unwrap()) as f64,
        })
    }
}

pub fn parse(bytes: &[u8]) -> Result<MeshData, String> {
    let json: serde_json::Value = if bytes.starts_with(b"glTF") {
        glb_json(bytes)?
    } else {
        serde_json::from_slice(bytes).map_err(|e| format!("glTF is not valid JSON: {e}"))?
    };

    let doc = Doc {
        bin: binary_chunk(&json, bytes)?,
        views: buffer_views(&json),
        accessors: json
            .get("accessors")
            .and_then(|a| a.as_array())
            .cloned()
            .unwrap_or_default(),
    };

    let mut positions: Vec<f32> = Vec::new();
    let mut indices: Vec<u32> = Vec::new();
    let mut normals: Option<Vec<f32>> = None;
    let mut colors: Option<Vec<f32>> = None;

    let meshes = json
        .get("meshes")
        .and_then(|m| m.as_array())
        .ok_or("glTF has no meshes")?;
    for mesh in meshes {
        let prims = mesh
            .get("primitives")
            .and_then(|p| p.as_array())
            .cloned()
            .unwrap_or_default();
        for prim in &prims {
            let Some(attributes) = prim.get("attributes") else {
                continue;
            };
            let Some(pos_index) = attributes.get("POSITION").and_then(|v| v.as_u64()) else {
                continue;
            };
            let pos = doc.read(pos_index as usize, 3)?;
            let base = (positions.len() / 3) as u32;
            positions.extend_from_slice(&pos);

            match attributes.get("NORMAL").and_then(|v| v.as_u64()) {
                Some(n) => {
                    let norm = doc.read(n as usize, 3)?;
                    normals = Some(match normals {
                        Some(mut acc) => {
                            acc.extend_from_slice(&norm);
                            acc
                        }
                        None => norm,
                    });
                }
                None => {}
            }
            match attributes.get("COLOR_0").and_then(|v| v.as_u64()) {
                Some(c) => {
                    let col = doc.read(c as usize, 4)?;
                    // A colour accessor is vec4; keep the rgb triples.
                    let mut rgb: Vec<f32> = Vec::with_capacity(col.len() / 4 * 3);
                    for chunk in col.chunks_exact(4) {
                        rgb.extend_from_slice(&chunk[..3]);
                    }
                    colors = Some(match colors {
                        Some(mut acc) => {
                            acc.extend_from_slice(&rgb);
                            acc
                        }
                        None => rgb,
                    });
                }
                None => {}
            }

            match prim.get("indices").and_then(|v| v.as_u64()) {
                Some(idx_index) => {
                    let idx = doc.read(idx_index as usize, 1)?;
                    for i in idx {
                        indices.push(base + i as u32);
                    }
                }
                None => {
                    for v in 0..(pos.len() / 3) as u32 {
                        indices.push(base + v);
                    }
                }
            }
        }
    }

    if positions.is_empty() {
        return Err("glTF has no position data".into());
    }
    let mut mesh = MeshData {
        positions,
        normals,
        colors,
        indices: None,
    };
    if !indices.is_empty() {
        let tri = indices;
        if mesh.normals.is_none() {
            mesh.normals = Some(compute_normals(&mesh.positions, &tri));
        }
        mesh.indices = Some(tri);
    }
    Ok(mesh)
}

/// The GLB container's JSON chunk.
fn glb_json(bytes: &[u8]) -> Result<serde_json::Value, String> {
    if bytes.len() < 12 {
        return Err("glTF is not valid JSON".into());
    }
    let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
    if version != 2 {
        return Err("Only glTF 2.0 (GLB) is supported".into());
    }
    let mut o = 12usize;
    while o + 8 <= bytes.len() {
        let len = u32::from_le_bytes(bytes[o..o + 4].try_into().unwrap()) as usize;
        let kind = u32::from_le_bytes(bytes[o + 4..o + 8].try_into().unwrap());
        let body = o + 8;
        if kind == 0x4e4f534a {
            // "JSON"
            let end = (body + len).min(bytes.len());
            return serde_json::from_slice(&bytes[body..end])
                .map_err(|e| format!("glTF JSON chunk: {e}"));
        }
        o = body + len + ((4 - (len % 4)) % 4); // chunks are 4-byte aligned
    }
    Err("glTF GLB has no JSON chunk".into())
}

/// The document's binary buffer: the GLB BIN chunk, or a data URI buffer.
fn binary_chunk(json: &serde_json::Value, bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.starts_with(b"glTF") {
        let mut o = 12usize;
        while o + 8 <= bytes.len() {
            let len = u32::from_le_bytes(bytes[o..o + 4].try_into().unwrap()) as usize;
            let kind = u32::from_le_bytes(bytes[o + 4..o + 8].try_into().unwrap());
            let body = o + 8;
            if kind == 0x004e4942 {
                // "BIN\0"
                let end = (body + len).min(bytes.len());
                return Ok(bytes[body..end].to_vec());
            }
            o = body + len + ((4 - (len % 4)) % 4);
        }
        return Ok(Vec::new());
    }
    // Plain-text .gltf: only embedded (data URI) buffers are supported.
    let uri = json
        .get("buffers")
        .and_then(|b| b.as_array())
        .and_then(|a| a.first())
        .and_then(|b| b.get("uri"))
        .and_then(|u| u.as_str());
    match uri {
        Some(uri) if uri.starts_with("data:") => {
            let comma = uri.find(',').ok_or("glTF data URI has no comma")?;
            let encoded = &uri[comma + 1..];
            base64_decode(encoded).ok_or_else(|| "glTF data URI is not valid base64".to_string())
        }
        Some(_) => Err("glTF external .bin files are not supported yet — save as GLB".into()),
        None => Ok(Vec::new()),
    }
}

/// Base64-decode the data URI payload (standard alphabet, with padding).
fn base64_decode(input: &str) -> Option<Vec<u8>> {
    const TABLE: [u8; 64] = *b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut value: u32 = 0;
    let mut bits = 0;
    let mut out = Vec::new();
    for &b in input.as_bytes() {
        if b == b'=' || b == b'\n' || b == b'\r' {
            continue;
        }
        let idx = TABLE.iter().position(|&c| c == b)?;
        value = (value << 6) | idx as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((value >> bits) as u8);
        }
    }
    Some(out)
}

/// Per buffer view: (byte offset, byte stride, length).
fn buffer_views(json: &serde_json::Value) -> Vec<(usize, usize, usize)> {
    json.get("bufferViews")
        .and_then(|v| v.as_array())
        .map(|views| {
            views
                .iter()
                .map(|bv| {
                    let offset =
                        bv.get("byteOffset").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                    let length =
                        bv.get("byteLength").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                    let stride =
                        bv.get("byteStride").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                    (offset, stride, length)
                })
                .collect()
        })
        .unwrap_or_default()
}
