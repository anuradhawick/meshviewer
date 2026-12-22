// File access: the native `mesh-native` extension reads and parses mesh files
// (no size cap, off the engine thread); the TypeScript parsers in mesh.ts are
// the fallback when the native call is unavailable.

import { MeshNative } from "mesh-native";
import { basename } from "path";
import { type Mesh, parseMesh } from "./mesh";

/** The parsed mesh as raw little-endian byte buffers; null where the format carries none. */
export type Payload = Record<string, Uint8Array | null>;

/** Little-endian bytes as a Float32Array: a zero-copy view when the buffer is aligned. */
export function f32View(bytes: Uint8Array | null | undefined): Float32Array | undefined {
  if (!bytes || bytes.byteLength === 0) return undefined;
  if (bytes.byteOffset % 4 === 0) return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const copy = bytes.slice(); // a fresh, aligned buffer
  return new Float32Array(copy.buffer, 0, copy.byteLength / 4);
}

/** Little-endian bytes as a Uint32Array: a zero-copy view when the buffer is aligned. */
export function u32View(bytes: Uint8Array | null | undefined): Uint32Array | undefined {
  if (!bytes || bytes.byteLength === 0) return undefined;
  if (bytes.byteOffset % 4 === 0) return new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const copy = bytes.slice();
  return new Uint32Array(copy.buffer, 0, copy.byteLength / 4);
}

/** Little-endian bytes as a Uint16Array: a zero-copy view when the buffer is aligned. */
export function u16View(bytes: Uint8Array | null | undefined): Uint16Array | undefined {
  if (!bytes || bytes.byteLength === 0) return undefined;
  if (bytes.byteOffset % 2 === 0) return new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const copy = bytes.slice();
  return new Uint16Array(copy.buffer, 0, copy.byteLength / 2);
}

/** A typed array as raw little-endian bytes: a zero-copy view, the store's convention. */
export function bytesOf(t?: Float32Array | Uint32Array | null): Uint8Array {
  return t ? new Uint8Array(t.buffer, t.byteOffset, t.byteLength) : new Uint8Array(0);
}

/** The native payload as the app's Mesh. */
export function payloadToMesh(name: string, payload: Payload): Mesh {
  const positions = f32View(payload.positions);
  if (!positions || positions.length === 0) throw new Error(`No geometry found in ${name}`);
  const mesh: Mesh = { name, positions };
  const normals = f32View(payload.normals);
  if (normals) mesh.normals = normals;
  const colors = f32View(payload.colors);
  if (colors) mesh.colors = colors;
  const indices = u32View(payload.indices);
  if (indices) mesh.indices = indices;
  return mesh;
}

/** Read and parse a mesh file from disk, natively (no readFile size cap). */
export function loadMeshAt(path: string): Promise<Mesh> {
  const name = basename(path);
  return MeshNative.load(path).then((payload) => payloadToMesh(name, payload));
}

/** Parse mesh bytes in hand (the system file picker's), natively, falling back to the TSX parsers. */
export function parseMeshBytes(name: string, bytes: Uint8Array): Promise<Mesh> {
  return MeshNative.parse(name, bytes)
    .then((payload) => payloadToMesh(name, payload))
    .catch(() => parseMesh(name, bytes));
}