// Mesh data returned by the native parsers.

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

/** Triangle count of a mesh: indexed faces, or positions as a triangle soup. */
export function triCount(mesh: Mesh): number {
  return mesh.indices ? mesh.indices.length / 3 : mesh.positions.length / 9;
}

/** Vertex count of a mesh. */
export function vertexCount(mesh: Mesh): number {
  return mesh.positions.length / 3;
}

export const MESH_EXTENSIONS = ["obj", "stl", "ply", "glb", "gltf", "off", "3mf", "step", "stp"];
