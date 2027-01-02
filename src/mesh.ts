export type V3 = [number, number, number];

export interface Bounds {
  center: V3;
  radius: number;
  size: V3;
}

export type { MeshSummary } from "mesh-native";

export const MESH_EXTENSIONS = ["obj", "stl", "ply", "glb", "gltf", "off", "3mf", "step", "stp"];
