// Mesh data model and format parsers (OBJ, STL, PLY). Pure functions, no UI.

export type V3 = [number, number, number];

export interface Mesh {
  name: string;
  /** Vertex positions, xyz triples. */
  positions: Float32Array;
  /** Per-vertex unit normals, xyz triples (absent when the format has none). */
  normals?: Float32Array;
  /** Per-vertex colours, rgb triples in 0..1 (absent when the format has none). */
  colors?: Float32Array;
  /** Triangle vertex indices; absent means the positions are a triangle soup. */
  indices?: Uint32Array;
}

export const MESH_EXTENSIONS = ["obj", "stl", "ply"];

/** Parse mesh bytes by extension, sniffing content when the extension is missing. */
export function parseMesh(name: string, bytes: Uint8Array): Mesh {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  let mesh: Mesh;
  if (ext === "obj") mesh = parseObj(name, new TextDecoder().decode(bytes));
  else if (ext === "stl") mesh = parseStl(name, bytes);
  else if (ext === "ply") mesh = parsePly(name, bytes);
  else if (isBinaryStl(bytes)) mesh = parseStl(name, bytes);
  else throw new Error(`Unsupported file type: ${name}`);
  if (mesh.positions.length === 0) throw new Error(`No geometry found in ${name}`);
  return mesh;
}

// ---------------------------------------------------------------- transforms

export interface Transform {
  /** Per-axis scale factor. */
  scale: V3;
  /** Translation in mesh units. */
  translate: V3;
  /** Rotation in degrees, applied X then Y then Z. */
  rotate: V3;
}

export const DEFAULT_TRANSFORM: Transform = {
  scale: [1, 1, 1],
  translate: [0, 0, 0],
  rotate: [0, 0, 0],
};

/** Apply a transform to the mesh positions, returning a new buffer. */
export function transformedPositions(mesh: Mesh, t: Transform): Float32Array {
  const src = mesh.positions;
  const out = new Float32Array(src.length);
  const [sx, sy, sz] = t.scale;
  const [tx, ty, tz] = t.translate;
  const rx = (t.rotate[0] * Math.PI) / 180;
  const ry = (t.rotate[1] * Math.PI) / 180;
  const rz = (t.rotate[2] * Math.PI) / 180;
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i] * sx, y = src[i + 1] * sy, z = src[i + 2] * sz;
    const y1 = y * cx - z * sxr, z1 = y * sxr + z * cx; // rotate X
    const x2 = x * cy + z1 * syr, z2 = -x * syr + z1 * cy; // rotate Y
    const x3 = x2 * cz - y1 * szr, y3 = x2 * szr + y1 * cz; // rotate Z
    out[i] = x3 + tx;
    out[i + 1] = y3 + ty;
    out[i + 2] = z2 + tz;
  }
  return out;
}

export interface Bounds {
  center: V3;
  radius: number;
  size: V3;
}

/** Axis-aligned bounds of a position buffer. */
export function boundsOf(positions: Float32Array): Bounds {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const center: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  let radiusSq = 0;
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const d = positions[i + k] - center[k];
      radiusSq = Math.max(radiusSq, d * d);
    }
  }
  return { center, radius: Math.sqrt(radiusSq) || 1, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

/** Unit face normal of triangle (a, b, c); indices into the position buffer. */
export function faceNormal(pos: Float32Array, a: number, b: number, c: number): V3 {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  const e1: V3 = [pos[b * 3] - ax, pos[b * 3 + 1] - ay, pos[b * 3 + 2] - az];
  const e2: V3 = [pos[c * 3] - ax, pos[c * 3 + 1] - ay, pos[c * 3 + 2] - az];
  const n: V3 = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ];
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / len, n[1] / len, n[2] / len];
}

/** Smooth per-vertex normals accumulated from triangle face normals. */
export function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let f = 0; f + 2 < indices.length; f += 3) {
    const n = faceNormal(positions, indices[f], indices[f + 1], indices[f + 2]);
    for (const v of [indices[f], indices[f + 1], indices[f + 2]]) {
      normals[v * 3] += n[0];
      normals[v * 3 + 1] += n[1];
      normals[v * 3 + 2] += n[2];
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= len;
    normals[i + 1] /= len;
    normals[i + 2] /= len;
  }
  return normals;
}

/** Triangulate a face's corner list as a fan. */
function fanTriangles(corners: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i + 1 < corners.length; i++) out.push(corners[0], corners[i], corners[i + 1]);
  return out;
}

// ---------------------------------------------------------------- parsers

function parseObj(name: string, text: string): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let vCount = 0;
  let vnCount = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const sp = line.split(/\s+/);
    if (sp[0] === "v" && sp.length >= 4) {
      positions.push(Number(sp[1]), Number(sp[2]), Number(sp[3]));
      vCount++;
    } else if (sp[0] === "vn" && sp.length >= 4) {
      normals.push(Number(sp[1]), Number(sp[2]), Number(sp[3]));
      vnCount++;
    } else if (sp[0] === "f" && sp.length >= 4) {
      // Corners are 1-based and may be negative (relative to the end).
      const fan = sp.slice(1).map((tok) => {
        let i = parseInt(tok.split("/")[0], 10);
        if (i < 0) i = vCount + i + 1;
        return i - 1;
      });
      indices.push(...fanTriangles(fan));
    }
  }
  const mesh: Mesh = { name, positions: new Float32Array(positions) };
  if (vnCount * 3 === positions.length && positions.length > 0) mesh.normals = new Float32Array(normals);
  if (indices.length > 0) mesh.indices = new Uint32Array(indices);
  if (!mesh.normals && mesh.indices) mesh.normals = computeNormals(mesh.positions, mesh.indices);
  return mesh;
}

/** A binary STL is exactly 84 + 50 * triangleCount bytes. */
function isBinaryStl(bytes: Uint8Array): boolean {
  if (bytes.length < 84) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  return bytes.length === 84 + count * 50;
}

function parseStl(name: string, bytes: Uint8Array): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  if (isBinaryStl(bytes)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(80, true);
    for (let f = 0; f < count; f++) {
      const o = 84 + f * 50;
      const nx = view.getFloat32(o, true), ny = view.getFloat32(o + 4, true), nz = view.getFloat32(o + 8, true);
      for (let v = 0; v < 3; v++) {
        normals.push(nx, ny, nz); // one normal per vertex of the triangle
        positions.push(
          view.getFloat32(o + 12 + v * 12, true),
          view.getFloat32(o + 16 + v * 12, true),
          view.getFloat32(o + 20 + v * 12, true),
        );
      }
    }
    // Every vertex belongs to one triangle, so its face normal is its vertex normal.
    return { name, positions: new Float32Array(positions), normals: new Float32Array(normals) };
  }
  // ASCII STL: solid / facet normal ... / outer loop / vertex ... / endloop / endsolid
  const text = new TextDecoder().decode(bytes);
  let nx = 0, ny = 0, nz = 0;
  for (const rawLine of text.split("\n")) {
    const sp = rawLine.trim().split(/\s+/);
    if (sp[0] === "facet" && sp[1] === "normal") {
      nx = Number(sp[2]); ny = Number(sp[3]); nz = Number(sp[4]);
    } else if (sp[0] === "vertex") {
      positions.push(Number(sp[1]), Number(sp[2]), Number(sp[3]));
      normals.push(nx, ny, nz);
    }
  }
  return { name, positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

type PlyType = "char" | "uchar" | "short" | "ushort" | "int" | "uint" | "float" | "double";

const PLY_SIZES: Record<PlyType, number> = { char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, float: 4, double: 8 };

function plyRead(view: DataView, offset: number, type: PlyType, littleEndian: boolean): number {
  switch (type) {
    case "char": return view.getInt8(offset);
    case "uchar": return view.getUint8(offset);
    case "short": return view.getInt16(offset, littleEndian);
    case "ushort": return view.getUint16(offset, littleEndian);
    case "int": return view.getInt32(offset, littleEndian);
    case "uint": return view.getUint32(offset, littleEndian);
    case "float": return view.getFloat32(offset, littleEndian);
    case "double": return view.getFloat64(offset, littleEndian);
  }
}

function parsePly(name: string, bytes: Uint8Array): Mesh {
  // The header is ASCII text ending with the line "end_header".
  const marker = "end_header\n";
  const decode = new TextDecoder();
  let headerEnd = -1;
  for (let i = 0; i + marker.length <= bytes.length; i++) {
    if (decode.decode(bytes.subarray(i, i + marker.length)) === marker) { headerEnd = i + marker.length; break; }
  }
  if (headerEnd < 0) throw new Error("PLY header not found");
  const headerLines = decode.decode(bytes.subarray(0, headerEnd - marker.length)).split("\n").map((l) => l.trim());

  let formatName = "ascii";
  const elements: { name: string; count: number; properties: { type: PlyType; name: string }[]; list?: { countType: PlyType; type: PlyType } }[] = [];
  let current: (typeof elements)[number] | null = null;
  for (const line of headerLines) {
    const sp = line.split(/\s+/);
    if (sp[0] === "format") formatName = sp[1];
    else if (sp[0] === "element") {
      current = { name: sp[1], count: parseInt(sp[2], 10), properties: [] };
      elements.push(current);
    } else if (sp[0] === "property" && current) {
      if (sp[1] === "list") current.list = { countType: sp[2] as PlyType, type: sp[3] as PlyType };
      else current.properties.push({ type: sp[1] as PlyType, name: sp[2] });
    }
  }
  const vertexEl = elements.find((e) => e.name === "vertex");
  if (!vertexEl || vertexEl.count === 0) throw new Error("PLY has no vertices");

  const format = formatName as "ascii" | "binary_little_endian" | "binary_big_endian";
  const n = vertexEl.count;
  const littleEndian = format !== "binary_big_endian";
  const positions = new Float32Array(n * 3);
  const hasNormals = vertexEl.properties.some((p) => p.name === "nx");
  const hasColors = vertexEl.properties.some((p) => p.name === "red");
  const normals = hasNormals ? new Float32Array(n * 3) : undefined;
  const colors = hasColors ? new Float32Array(n * 3) : undefined;
  const indices: number[] = [];

  if (format === "ascii") {
    const lines = decode.decode(bytes.subarray(headerEnd)).split("\n");
    let li = 0;
    const next = () => lines[li++].trim().split(/\s+/).map(Number);
    for (const el of elements) {
      if (el.name === "vertex") {
        const at = (pname: string) => el.properties.findIndex((p) => p.name === pname);
        for (let v = 0; v < n; v++) {
          const vals = next();
          positions[v * 3] = vals[at("x")];
          positions[v * 3 + 1] = vals[at("y")];
          positions[v * 3 + 2] = vals[at("z")];
          if (normals) { normals[v * 3] = vals[at("nx")]; normals[v * 3 + 1] = vals[at("ny")]; normals[v * 3 + 2] = vals[at("nz")]; }
          if (colors) {
            const scale = el.properties.some((p) => p.type === "uchar") ? 255 : 1;
            colors[v * 3] = vals[at("red")] / scale;
            colors[v * 3 + 1] = vals[at("green")] / scale;
            colors[v * 3 + 2] = vals[at("blue")] / scale;
          }
        }
      } else if (el.name === "face" && el.list) {
        for (let f = 0; f < el.count; f++) {
          const vals = next();
          indices.push(...fanTriangles(vals.slice(1, 1 + vals[0])));
        }
      }
    }
  } else {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = headerEnd;
    for (const el of elements) {
      const stride = el.properties.reduce((s, p) => s + PLY_SIZES[p.type], 0);
      if (el.name === "vertex") {
        for (let v = 0; v < n; v++) {
          let o = offset;
          for (const p of el.properties) {
            const val = plyRead(view, o, p.type, littleEndian);
            o += PLY_SIZES[p.type];
            let target: Float32Array | undefined;
            let slot = -1;
            if (p.name === "x" || p.name === "y" || p.name === "z") { target = positions; slot = "xyz".indexOf(p.name); }
            else if (normals && (p.name === "nx" || p.name === "ny" || p.name === "nz")) { target = normals; slot = "xyz".indexOf(p.name[1]); }
            else if (colors && (p.name === "red" || p.name === "green" || p.name === "blue")) { target = colors; slot = "rgb".indexOf(p.name[0]); }
            if (target && slot >= 0) target[v * 3 + slot] = p.type === "uchar" ? val / 255 : val;
          }
          offset += stride;
        }
      } else if (el.name === "face" && el.list) {
        for (let f = 0; f < el.count; f++) {
          const count = plyRead(view, offset, el.list.countType, littleEndian);
          offset += PLY_SIZES[el.list.countType];
          const base = indices.length;
          for (let i = 0; i < count; i++) {
            indices.push(plyRead(view, offset, el.list.type, littleEndian));
            offset += PLY_SIZES[el.list.type];
          }
          const tri = fanTriangles(indices.slice(base, base + count));
          indices.length = base;
          indices.push(...tri);
        }
      } else {
        offset += el.count * stride;
      }
    }
  }

  const mesh: Mesh = { name, positions };
  if (normals) mesh.normals = normals;
  else if (indices.length > 0) mesh.normals = computeNormals(positions, new Uint32Array(indices));
  if (colors) mesh.colors = colors;
  if (indices.length > 0) mesh.indices = new Uint32Array(indices);
  return mesh;
}