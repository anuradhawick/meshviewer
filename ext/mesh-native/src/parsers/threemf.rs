//! 3MF geometry: ZIP model parts, build instances and nested components.
use crate::mesh::MeshData;
use roxmltree::{Document, Node};
use std::{
    collections::HashMap,
    io::{Cursor, Read},
};
use zip::ZipArchive;

type Transform = [f64; 12];
const IDENTITY: Transform = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
const PRODUCTION: &str = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06";

#[derive(Clone)]
struct Instance {
    id: u32,
    part: String,
    transform: Transform,
}
#[derive(Clone, Default)]
struct Object {
    vertices: Vec<[f64; 3]>,
    triangles: Vec<[u32; 3]>,
    components: Vec<Instance>,
}
struct Part {
    objects: HashMap<u32, Object>,
    build: Vec<Instance>,
}

fn number<T: std::str::FromStr>(node: Node<'_, '_>, key: &str) -> Result<T, String> {
    node.attribute(key)
        .ok_or_else(|| format!("3MF: missing {key}"))?
        .parse()
        .map_err(|_| format!("3MF: invalid {key}"))
}

fn path(base: &str, target: &str) -> Result<String, String> {
    let target = target.replace('\\', "/");
    let joined = if target.starts_with('/') {
        target
    } else {
        format!(
            "{}/{}",
            base.rsplit_once('/').map_or("", |(dir, _)| dir),
            target
        )
    };
    let mut parts = Vec::new();
    for part in joined.split('/') {
        match part {
            "" | "." => (),
            ".." => {
                if parts.pop().is_none() {
                    return Err("3MF: invalid part path".into());
                }
            }
            _ => parts.push(part),
        }
    }
    Ok(parts.join("/"))
}

fn instance(node: Node<'_, '_>, part: &str, unit: f64) -> Result<Instance, String> {
    let mut transform = IDENTITY;
    if let Some(raw) = node.attribute("transform") {
        let values: Vec<f64> = raw
            .split_whitespace()
            .map(|s| s.parse::<f64>())
            .collect::<Result<_, _>>()
            .map_err(|_| "3MF: invalid transform")?;
        if values.len() != 12 || values.iter().any(|v| !v.is_finite()) {
            return Err("3MF: expected 12 finite transform values".into());
        }
        transform.copy_from_slice(&values);
    }
    for value in &mut transform[9..] {
        *value *= unit;
    }
    Ok(Instance {
        id: number(node, "objectid")?,
        part: match node.attribute((PRODUCTION, "path")) {
            Some(target) => path(part, target)?,
            None => part.to_owned(),
        },
        transform,
    })
}

fn parse_part(xml: &str, name: &str) -> Result<Part, String> {
    let doc = Document::parse(xml).map_err(|e| format!("3MF XML: {e}"))?;
    let model = doc.root_element();
    if !model.has_tag_name("model") {
        return Err("3MF: expected model element".into());
    }
    let unit = match model.attribute("unit").unwrap_or("millimeter") {
        "micron" => 0.001,
        "millimeter" => 1.,
        "centimeter" => 10.,
        "inch" => 25.4,
        "foot" => 304.8,
        "meter" => 1000.,
        other => return Err(format!("3MF: unsupported unit {other}")),
    };
    // Required extensions that change geometry cannot safely be ignored.
    if let Some(required) = model.attribute("requiredextensions") {
        for prefix in required.split_whitespace() {
            let namespace = model.lookup_namespace_uri(Some(prefix)).unwrap_or("");
            if namespace != PRODUCTION {
                return Err(format!("3MF: unsupported required extension {prefix}"));
            }
        }
    }
    let mut objects = HashMap::new();
    if let Some(resources) = model.children().find(|n| n.has_tag_name("resources")) {
        for node in resources.children().filter(|n| n.has_tag_name("object")) {
            let mut object = Object::default();
            if let Some(mesh) = node.children().find(|n| n.has_tag_name("mesh")) {
                if let Some(vertices) = mesh.children().find(|n| n.has_tag_name("vertices")) {
                    for vertex in vertices.children().filter(|n| n.has_tag_name("vertex")) {
                        let point = [
                            number::<f64>(vertex, "x")? * unit,
                            number::<f64>(vertex, "y")? * unit,
                            number::<f64>(vertex, "z")? * unit,
                        ];
                        if point.iter().any(|v| !v.is_finite()) {
                            return Err("3MF: non-finite vertex".into());
                        }
                        object.vertices.push(point);
                    }
                }
                if let Some(triangles) = mesh.children().find(|n| n.has_tag_name("triangles")) {
                    for triangle in triangles.children().filter(|n| n.has_tag_name("triangle")) {
                        let indices = [
                            number::<u32>(triangle, "v1")?,
                            number::<u32>(triangle, "v2")?,
                            number::<u32>(triangle, "v3")?,
                        ];
                        if indices.iter().any(|&i| i as usize >= object.vertices.len()) {
                            return Err("3MF: triangle index out of bounds".into());
                        }
                        object.triangles.push(indices);
                    }
                }
            }
            if let Some(components) = node.children().find(|n| n.has_tag_name("components")) {
                for component in components
                    .children()
                    .filter(|n| n.has_tag_name("component"))
                {
                    object.components.push(instance(component, name, unit)?);
                }
            }
            if objects.insert(number::<u32>(node, "id")?, object).is_some() {
                return Err("3MF: duplicate object id".into());
            }
        }
    }
    let mut build = Vec::new();
    if let Some(node) = model.children().find(|n| n.has_tag_name("build")) {
        for item in node.children().filter(|n| n.has_tag_name("item")) {
            build.push(instance(item, name, unit)?);
        }
    }
    Ok(Part { objects, build })
}

fn read_part(archive: &mut ZipArchive<Cursor<&[u8]>>, name: &str) -> Result<String, String> {
    let mut file = archive
        .by_name(name)
        .map_err(|e| format!("3MF part {name}: {e}"))?;
    let mut xml = String::new();
    file.read_to_string(&mut xml)
        .map_err(|e| format!("3MF part {name}: {e}"))?;
    Ok(xml)
}

fn mirrored(m: &Transform) -> bool {
    m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
        + m[2] * (m[3] * m[7] - m[4] * m[6])
        < 0.
}

fn append(
    item: &Instance,
    archive: &mut ZipArchive<Cursor<&[u8]>>,
    parts: &mut HashMap<String, Part>,
    stack: &mut Vec<(String, u32)>,
    transforms: &mut Vec<Transform>,
    mesh: &mut MeshData,
) -> Result<(), String> {
    let key = (item.part.clone(), item.id);
    if stack.contains(&key) || stack.len() >= 128 {
        return Err("3MF: cyclic or excessively nested components".into());
    }
    if !parts.contains_key(&item.part) {
        let xml = read_part(archive, &item.part)?;
        parts.insert(item.part.clone(), parse_part(&xml, &item.part)?);
    }
    let object = parts[&item.part]
        .objects
        .get(&item.id)
        .ok_or_else(|| format!("3MF: missing object {}", item.id))?
        .clone();
    stack.push(key);
    transforms.push(item.transform);
    let offset = u32::try_from(mesh.positions.len() / 3).map_err(|_| "3MF: too many vertices")?;
    for mut point in object.vertices {
        for m in transforms.iter().rev() {
            point = std::array::from_fn(|k| {
                point[0] * m[k] + point[1] * m[k + 3] + point[2] * m[k + 6] + m[k + 9]
            });
        }
        for value in point {
            if !(value as f32).is_finite() {
                return Err("3MF: transformed vertex out of range".into());
            }
            mesh.positions.push(value as f32);
        }
    }
    let reverse = transforms.iter().fold(false, |flip, m| flip ^ mirrored(m));
    for mut triangle in object.triangles {
        if reverse {
            triangle.swap(1, 2);
        }
        for index in triangle {
            mesh.indices
                .as_mut()
                .unwrap()
                .push(offset.checked_add(index).ok_or("3MF: too many vertices")?);
        }
    }
    for child in object.components {
        append(&child, archive, parts, stack, transforms, mesh)?;
    }
    stack.pop();
    transforms.pop();
    Ok(())
}

pub fn parse(bytes: &[u8]) -> Result<MeshData, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("3MF ZIP: {e}"))?;
    let relationships = read_part(&mut archive, "_rels/.rels")?;
    let doc = Document::parse(&relationships).map_err(|e| format!("3MF relationships: {e}"))?;
    let target = doc
        .descendants()
        .find(|n| {
            n.has_tag_name("Relationship")
                && n.attribute("Type")
                    == Some("http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel")
        })
        .ok_or("3MF: missing model relationship")?;
    if target.attribute("TargetMode") == Some("External") {
        return Err("3MF: external model is unsupported".into());
    }
    let name = path(
        "",
        target
            .attribute("Target")
            .ok_or("3MF: missing model target")?,
    )?;
    let xml = read_part(&mut archive, &name)?;
    let part = parse_part(&xml, &name)?;
    let build = part.build.clone();
    let mut parts = HashMap::from([(name, part)]);
    let mut mesh = MeshData {
        indices: Some(Vec::new()),
        ..Default::default()
    };
    for item in build {
        append(
            &item,
            &mut archive,
            &mut parts,
            &mut Vec::new(),
            &mut Vec::new(),
            &mut mesh,
        )?;
    }
    if mesh.indices.as_ref().unwrap().is_empty() {
        return Err("3MF: build contains no triangles".into());
    }
    Ok(mesh)
}
