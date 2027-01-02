export type V3 = [number, number, number];

export interface Bounds {
  center: V3;
  radius: number;
  size: V3;
}

/** Summary of one native store entry. Geometry stays in Rust. */
export interface MeshSummary {
  id: number;
  name: string;
  vertexCount: number;
  triangleCount: number;
  hasColors: boolean;
  min: V3;
  max: V3;
}

export const MESH_EXTENSIONS = ["obj", "stl", "ply", "glb", "gltf", "off", "3mf", "step", "stp"];
