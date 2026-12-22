// The mesh data model and the TypeScript parsers (OBJ, STL, PLY, GLB/glTF,
// OFF). The native `mesh-native` extension does the reading and parsing on
// the desktop; these are the fallback (src/io.ts prefers the native module)
// and the reference the tests compare against. Pure functions, no UI.

import { type V3, computeNormals, fanTriangles } from "./geometry";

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
  /** Per-face unit normals, xyz triples — the renderer's cache, filled on the
   * first frame so later frames skip the cross product. Absent until then. */
  faceNormals?: Float32Array;
}

/** Triangle count of a mesh: indexed faces, or positions as a triangle soup. */
export function triCount(mesh: Mesh): number {
  return mesh.indices ? mesh.indices.length / 3 : mesh.positions.length / 9;
}

/** Vertex count of a mesh. */
export function vertexCount(mesh: Mesh): number {
  return mesh.positions.length / 3;
}

export const MESH_EXTENSIONS = ["obj", "stl", "ply", "glb", "gltf", "off"];

/** Parse mesh bytes by extension, sniffing content when the extension is missing. */
export function parseMesh(name: string, bytes: Uint8Array): Mesh {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  let mesh: Mesh;
  if (ext === "obj") mesh = parseObj(name, new TextDecoder().decode(bytes));
  else if (ext === "stl") mesh = parseStl(name, bytes);
  else if (ext === "ply") mesh = parsePly(name, bytes);
  else if (ext === "glb" || ext === "gltf") mesh = parseGltf(name, bytes);
  else if (ext === "off") mesh = parseOff(name, new TextDecoder().decode(bytes));
  else if (isBinaryStl(bytes)) mesh = parseStl(name, bytes);
  else throw new Error(`Unsupported file type: ${name}`);
  if (mesh.positions.length === 0) throw new Error(`No geometry found in ${name}`);
  return mesh;
}

// ---------------------------------------------------------------- transforms

export type { V3 };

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
  if (indices.length > 0 && !mesh.normals) mesh.normals = computeNormals(mesh.positions, new Uint32Array(indices));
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
            // Uchar properties (colours) are 0..255; float properties are not.
            const scale = (pname: string) => (el.properties[at(pname)]?.type === "uchar" ? 255 : 1);
            colors[v * 3] = vals[at("red")] / scale("red");
            colors[v * 3 + 1] = vals[at("green")] / scale("green");
            colors[v * 3 + 2] = vals[at("blue")] / scale("blue");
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

// ---------------------------------------------------------------- glTF 2.0 (GLB container, or .gltf with embedded buffers)

/** Component type -> byte size and the divisor that de-normalises integers to 0..1. */
const GLTF_COMPONENTS: Record<number, { size: number; max: number }> = {
  5120: { size: 1, max: 127 },    // BYTE
  5121: { size: 1, max: 255 },    // UNSIGNED_BYTE
  5122: { size: 2, max: 32767 },  // SHORT
  5123: { size: 2, max: 65535 },  // UNSIGNED_SHORT
  5125: { size: 4, max: 0 },      // UNSIGNED_INT (indices only)
  5126: { size: 4, max: 0 },      // FLOAT
};

/** Read one scalar component of `componentType` from `view` at byte offset `o`. */
function gltfScalar(view: DataView, o: number, componentType: number): number {
  switch (componentType) {
    case 5120: return view.getInt8(o);
    case 5121: return view.getUint8(o);
    case 5122: return view.getInt16(o, true);
    case 5123: return view.getUint16(o, true);
    case 5125: return view.getUint32(o, true);
    default: return view.getFloat32(o, true); // 5126 FLOAT
  }
}

/**
 * Read a glTF accessor into a flat number array, expanding to `width` components per
 * element. Integers are de-normalised when the accessor says so; the buffer view's
 * byte stride is honoured, defaulting to tightly packed.
 */
function gltfReadAccessor(view: DataView, bufferViews: any[], acc: any, width: number): number[] {
  const comp: { size: number; max: number } = GLTF_COMPONENTS[acc.componentType];
  if (!comp) throw new Error(`Unknown glTF component type ${acc.componentType}`);
  const bv = bufferViews[acc.bufferView];
  if (!bv) throw new Error("glTF accessor references a missing buffer view");
  const stride: number = bv.byteStride || comp.size * width;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out: number[] = new Array(acc.count * width);
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < width; c++) {
      let v = gltfScalar(view, base + i * stride + c * comp.size, acc.componentType);
      if (acc.normalized === true && comp.max > 0) v = v / comp.max;
      out[i * width + c] = v;
    }
  }
  return out;
}

function parseGltf(name: string, bytes: Uint8Array): Mesh {
  let json: any;
  let bin: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  if (bytes.length >= 12 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) {
    // GLB container: 12-byte header, then length-prefixed chunks (JSON then BIN).
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(4, true) !== 2) throw new Error("Only glTF 2.0 (GLB) is supported");
    let o = 12;
    while (o + 8 <= bytes.length) {
      const len = view.getUint32(o, true);
      const type = view.getUint32(o + 4, true);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(bytes.subarray(o + 8, o + 8 + len))); // "JSON"
      else if (type === 0x004e4942) bin = bytes.subarray(o + 8, o + 8 + len); // "BIN\0"
      o += 8 + len + ((4 - (len % 4)) % 4); // chunks are 4-byte aligned
    }
  } else {
    // Plain-text .gltf. Only embedded (data URI) buffers are supported in v1.
    json = JSON.parse(new TextDecoder().decode(bytes));
    const uri = json.buffers?.[0]?.uri;
    if (typeof uri === "string" && uri.startsWith("data:")) bin = Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    else if (typeof uri === "string") throw new Error("glTF external .bin files are not supported yet — save as GLB");
  }
  if (!json?.meshes?.length) throw new Error("glTF has no meshes");

  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const positions: number[] = [];
  const indices: number[] = [];
  let normals: number[] | undefined;
  let colors: number[] | undefined;
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes?.POSITION === undefined) continue;
      const pos = gltfReadAccessor(view, json.bufferViews ?? [], json.accessors[prim.attributes.POSITION], 3);
      const base = positions.length / 3;
      positions.push(...pos);
      if (prim.indices !== undefined) {
        for (const idx of gltfReadAccessor(view, json.bufferViews ?? [], json.accessors[prim.indices], 1)) indices.push(base + idx);
      } else {
        for (let v = 0; v < pos.length / 3; v++) indices.push(base + v); // triangle soup
      }
      const norm = prim.attributes.NORMAL !== undefined ? gltfReadAccessor(view, json.bufferViews ?? [], json.accessors[prim.attributes.NORMAL], 3) : undefined;
      if (norm) normals = normals ? normals.concat(norm) : norm;
      const col = prim.attributes.COLOR_0 !== undefined ? gltfReadAccessor(view, json.bufferViews ?? [], json.accessors[prim.attributes.COLOR_0], 4) : undefined;
      if (col) colors = colors ? colors.concat(col) : col;
    }
  }
  if (positions.length === 0) throw new Error("glTF has no position data");
  // A colour accessor is vec4; keep the rgb triples the renderer expects.
  const triIndices = new Uint32Array(indices);
  const mesh: Mesh = { name, positions: new Float32Array(positions), indices: triIndices };
  if (normals && normals.length === positions.length) mesh.normals = new Float32Array(normals);
  else if (indices.length > 0) mesh.normals = computeNormals(mesh.positions, triIndices);
  if (colors) mesh.colors = new Float32Array(colors.flatMap((_, i) => (i % 4 === 3 ? [] : [colors![i]])));
  return mesh;
}

// ---------------------------------------------------------------- OFF (and COFF / NOFF)

function parseOff(name: string, text: string): Mesh {
  const lines = text.split("\n").map((l) => l.split("#")[0].trim()).filter((l) => l !== "");
  if (lines.length === 0) throw new Error("OFF file is empty");
  const sp0 = lines[0].split(/\s+/);
  const magic = sp0[0].toUpperCase();
  if (magic !== "OFF" && magic !== "COFF" && magic !== "NOFF") throw new Error(`Not an OFF file: ${name}`);
  // Face colours (COFF) become per-vertex colours by splitting the corners.
  const perFaceColors = magic === "COFF";
  const positions: number[] = [];
  const colors: number[] | undefined = perFaceColors ? [] : undefined;
  const indices: number[] = [];
  // The counts line ("vertices faces edges") may share the first line with the magic word.
  let li = 0;
  let counts = sp0.map(Number);
  if (!(counts.length >= 2 && Number.isFinite(counts[1]))) {
    counts = lines[1].split(/\s+/).map(Number);
    li = 2;
  } else li = 1;
  const [nVertices, nFaces] = counts;
  for (let v = 0; v < nVertices; v++) {
    const sp = lines[li++].split(/\s+/);
    positions.push(Number(sp[0]), Number(sp[1]), Number(sp[2]));
  }
  for (let f = 0; f < nFaces; f++) {
    const sp = lines[li++]?.split(/\s+/).map(Number) ?? [];
    const cornerCount = sp[0];
    if (perFaceColors) {
      // Face line: count r g b i0 i1 ... — expand the fan into coloured vertices.
      const [r, g, b] = [sp[1] / 255, sp[2] / 255, sp[3] / 255];
      const corners = sp.slice(4, 1 + cornerCount);
      const base = positions.length / 3;
      for (let i = 0; i + 1 < corners.length; i++) {
        for (const ci of [corners[0], corners[i], corners[i + 1]]) positions.push(positions[ci * 3], positions[ci * 3 + 1], positions[ci * 3 + 2]);
        colors!.push(r, g, b, r, g, b, r, g, b);
        indices.push(base, base + 1, base + 2);
      }
    } else {
      indices.push(...fanTriangles(sp.slice(1, 1 + cornerCount)));
    }
  }
  const mesh: Mesh = { name, positions: new Float32Array(positions) };
  if (colors) mesh.colors = new Float32Array(colors);
  if (indices.length > 0) mesh.indices = new Uint32Array(indices);
  if (indices.length > 0 && !mesh.normals) mesh.normals = computeNormals(mesh.positions, new Uint32Array(indices));
  return mesh;
}