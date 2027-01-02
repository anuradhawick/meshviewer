import { MeshNative } from "mesh-native";
import { basename } from "path";
import type { MeshSummary } from "./mesh";
import { newSceneObjectId } from "./scene";

/** The caller must attach this native mesh to a document or release it. */
export async function loadMeshAt(path: string): Promise<MeshSummary> {
  const id = newSceneObjectId();
  const m = await MeshNative.load(path, String(id));
  return {
    id,
    name: basename(path),
    vertexCount: m.vertexCount,
    triangleCount: m.triangleCount,
    hasColors: !!m.hasColors,
    min: [m.minX, m.minY, m.minZ],
    max: [m.maxX, m.maxY, m.maxZ],
  };
}

export function releaseMesh(mesh: MeshSummary) {
  MeshNative.dropMesh(String(mesh.id));
}
