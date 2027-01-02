import { randomUUID } from "crypto";
import { MeshNative } from "mesh-native";
import type { MeshSummary } from "./mesh";

/** The caller must attach this native mesh to a document or release it. */
export function loadMeshAt(path: string): Promise<MeshSummary> {
  return MeshNative.load(path, randomUUID());
}

export function releaseMesh(mesh: MeshSummary) {
  MeshNative.dropMesh(mesh.id);
}
