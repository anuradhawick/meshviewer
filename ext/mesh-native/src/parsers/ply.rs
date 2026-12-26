//! PLY: ascii, binary little- and big-endian. Vertex positions, optional
//! normals and colours (uchar or float); face lists are fan-triangulated.

use crate::mesh::{MeshData, fan};

#[derive(Clone, Copy, PartialEq)]
enum PlyType {
    Char,
    UChar,
    Short,
    UShort,
    Int,
    Uint,
    Float,
    Double,
}

impl PlyType {
    fn from_name(name: &str) -> Option<PlyType> {
        Some(match name {
            "char" => PlyType::Char,
            "uchar" => PlyType::UChar,
            "short" => PlyType::Short,
            "ushort" => PlyType::UShort,
            "int" => PlyType::Int,
            "uint" => PlyType::Uint,
            "float" => PlyType::Float,
            "double" => PlyType::Double,
            _ => return None,
        })
    }

    fn size(self) -> usize {
        match self {
            PlyType::Char | PlyType::UChar => 1,
            PlyType::Short | PlyType::UShort => 2,
            PlyType::Int | PlyType::Uint | PlyType::Float => 4,
            PlyType::Double => 8,
        }
    }
}

struct Property {
    kind: PlyType,
    name: String,
}

struct Element {
    name: String,
    count: usize,
    properties: Vec<Property>,
    list: Option<(PlyType, PlyType)>,
}

/// Where a vertex property's component lands in the mesh buffers.
enum Slot {
    Pos(usize),
    Nrm(usize),
    Col(usize),
}

fn slot_of(name: &str) -> Option<Slot> {
    match name {
        "x" => Some(Slot::Pos(0)),
        "y" => Some(Slot::Pos(1)),
        "z" => Some(Slot::Pos(2)),
        "nx" => Some(Slot::Nrm(0)),
        "ny" => Some(Slot::Nrm(1)),
        "nz" => Some(Slot::Nrm(2)),
        "red" => Some(Slot::Col(0)),
        "green" => Some(Slot::Col(1)),
        "blue" => Some(Slot::Col(2)),
        _ => None,
    }
}

pub fn parse(bytes: &[u8]) -> Result<MeshData, String> {
    // The header is ASCII text ending with the line "end_header".
    let header_end = find_end_header(bytes).ok_or("PLY header not found")?;
    let header = String::from_utf8_lossy(&bytes[..header_end]);

    let mut format = "ascii".to_string();
    let mut elements: Vec<Element> = Vec::new();
    let mut current: Option<usize> = None;
    for line in header.lines() {
        let mut words = line.split_whitespace();
        match words.next().unwrap_or("") {
            "format" => format = words.next().unwrap_or("ascii").to_string(),
            "element" => {
                elements.push(Element {
                    name: words.next().unwrap_or("").to_string(),
                    count: words.next().and_then(|w| w.parse().ok()).unwrap_or(0),
                    properties: Vec::new(),
                    list: None,
                });
                current = Some(elements.len() - 1);
            }
            "property" => {
                let Some(el) = current.and_then(|i| elements.get_mut(i)) else {
                    continue;
                };
                // The first token is either the literal "list" or a type name:
                // hold it, so the non-list branch doesn't consume the type by
                // comparing it against "list" (which would drop the property).
                let first = words.next();
                if first.as_deref() == Some("list") {
                    let count_kind = words.next().and_then(PlyType::from_name);
                    let item_kind = words.next().and_then(PlyType::from_name);
                    if let (Some(c), Some(i)) = (count_kind, item_kind) {
                        el.list = Some((c, i));
                    }
                } else if let Some(kind) = first.and_then(PlyType::from_name) {
                    // property <type> <name>
                    el.properties.push(Property {
                        kind,
                        name: words.next().unwrap_or("").to_string(),
                    });
                }
            }
            _ => {}
        }
    }

    let vertex_idx = elements
        .iter()
        .position(|e| e.name == "vertex" && e.count > 0)
        .ok_or("PLY has no vertices")?;
    let vertex = &elements[vertex_idx];
    let n = vertex.count;

    let little_endian = format != "binary_big_endian";
    let mut positions = vec![0.0f32; n * 3];
    let mut normals: Option<Vec<f32>> = vertex
        .properties
        .iter()
        .any(|p| p.name.starts_with('n'))
        .then(|| vec![0.0f32; n * 3]);
    let mut colors: Option<Vec<f32>> = vertex
        .properties
        .iter()
        .any(|p| p.name.starts_with("red"))
        .then(|| vec![0.0f32; n * 3]);
    let mut indices: Vec<u32> = Vec::new();

    if format == "ascii" {
        let body = String::from_utf8_lossy(&bytes[header_end..]);
        let mut lines = body.lines();
        for el in &elements {
            if el.name == "vertex" {
                for v in 0..n {
                    let Some(line) = lines.next() else { break };
                    let vals: Vec<f32> = line
                        .split_whitespace()
                        .filter_map(|w| w.parse().ok())
                        .collect();
                    for p in &el.properties {
                        let Some(value) = vals.get(prop_index(el, p)) else {
                            continue;
                        };
                        // UChar properties (colours) are 0..255; floats are not.
                        let scale = if p.kind == PlyType::UChar { 255.0 } else { 1.0 };
                        let value = (*value as f64 / scale) as f32;
                        write_slot(p, v, value, &mut positions, &mut normals, &mut colors);
                    }
                }
            } else if el.name == "face" && el.list.is_some() {
                for _ in 0..el.count {
                    let Some(line) = lines.next() else { break };
                    let vals: Vec<u32> = line
                        .split_whitespace()
                        .filter_map(|w| w.parse().ok())
                        .collect();
                    if vals.is_empty() {
                        continue;
                    }
                    let count = vals[0] as usize;
                    let end = (1 + count).min(vals.len());
                    indices.extend(fan(&vals[1..end]));
                }
            }
        }
    } else {
        let mut offset = header_end;
        for el in &elements {
            let stride: usize = el.properties.iter().map(|p| p.kind.size()).sum();
            if el.name == "vertex" {
                for v in 0..n {
                    let mut o = offset;
                    for p in &el.properties {
                        let val = read_scalar(bytes, o, p.kind, little_endian);
                        o += p.kind.size();
                        let value = if p.kind == PlyType::UChar {
                            (val / 255.0) as f32
                        } else {
                            val as f32
                        };
                        write_slot(p, v, value, &mut positions, &mut normals, &mut colors);
                    }
                    offset += stride;
                }
            } else if el.name == "face" && el.list.is_some() {
                let (count_kind, item_kind) = el.list.unwrap();
                for _ in 0..el.count {
                    let count = read_scalar(bytes, offset, count_kind, little_endian) as u64;
                    offset += count_kind.size();
                    let base = indices.len();
                    for _ in 0..count {
                        indices.push(read_scalar(bytes, offset, item_kind, little_endian) as u32);
                        offset += item_kind.size();
                    }
                    let tri = fan(&indices[base..]);
                    indices.truncate(base);
                    indices.extend(tri);
                }
            } else {
                offset += el.count * stride;
            }
        }
    }

    let mut mesh = MeshData {
        positions,
        normals,
        colors,
        indices: None,
    };
    if !indices.is_empty() {
        mesh.indices = Some(indices);
    }
    Ok(mesh)
}

/// The column of a vertex property's value on its line (ascii PLY).
fn prop_index(el: &Element, p: &Property) -> usize {
    el.properties
        .iter()
        .position(|q| q.name == p.name)
        .unwrap_or(0)
}

fn write_slot(
    p: &Property,
    v: usize,
    value: f32,
    positions: &mut [f32],
    normals: &mut Option<Vec<f32>>,
    colors: &mut Option<Vec<f32>>,
) {
    match slot_of(&p.name) {
        Some(Slot::Pos(k)) => positions[v * 3 + k] = value,
        Some(Slot::Nrm(k)) => {
            if let Some(n) = normals.as_mut() {
                n[v * 3 + k] = value
            }
        }
        Some(Slot::Col(k)) => {
            if let Some(c) = colors.as_mut() {
                c[v * 3 + k] = value
            }
        }
        None => {}
    }
}

/// Locate the byte offset just past the "end_header" line.
fn find_end_header(bytes: &[u8]) -> Option<usize> {
    const MARKER: &[u8] = b"end_header\n";
    bytes
        .windows(MARKER.len())
        .position(|w| w == MARKER)
        .map(|i| i + MARKER.len())
}

fn read_scalar(bytes: &[u8], offset: usize, kind: PlyType, little_endian: bool) -> f64 {
    match kind {
        PlyType::Char => bytes[offset] as i8 as f64,
        PlyType::UChar => bytes[offset] as f64,
        PlyType::Short => read_int(bytes, offset, 2, little_endian) as f64,
        PlyType::UShort => read_uint(bytes, offset, 2, little_endian) as f64,
        PlyType::Int => read_int(bytes, offset, 4, little_endian) as f64,
        PlyType::Uint => read_uint(bytes, offset, 4, little_endian) as f64,
        PlyType::Float => f32::from_le_bytes(order(
            bytes[offset..offset + 4].try_into().unwrap(),
            little_endian,
        )) as f64,
        PlyType::Double => f64::from_le_bytes(order(
            bytes[offset..offset + 8].try_into().unwrap(),
            little_endian,
        )),
    }
}

fn order<const N: usize>(raw: [u8; N], little_endian: bool) -> [u8; N] {
    if little_endian {
        raw
    } else {
        raw.iter()
            .copied()
            .rev()
            .collect::<Vec<u8>>()
            .try_into()
            .unwrap()
    }
}

fn read_int(bytes: &[u8], offset: usize, n: usize, little_endian: bool) -> i64 {
    let raw = &bytes[offset..offset + n];
    let mut v: i64 = 0;
    for (i, b) in raw.iter().enumerate() {
        let shift = if little_endian { i } else { n - 1 - i };
        v |= (*b as i64) << (8 * shift);
    }
    let bits = n * 8;
    if v >= 1i64 << (bits - 1) {
        v -= 1i64 << bits;
    }
    v
}

fn read_uint(bytes: &[u8], offset: usize, n: usize, little_endian: bool) -> u64 {
    let raw = &bytes[offset..offset + n];
    let mut v: u64 = 0;
    for (i, b) in raw.iter().enumerate() {
        let shift = if little_endian { i } else { n - 1 - i };
        v |= (*b as u64) << (8 * shift);
    }
    v
}
