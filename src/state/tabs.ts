// Documents own their scene and native mesh resources for their whole lifetime.
import { randomUUID } from "crypto";
import { computed, signal, type Accessor, type Signal } from "nsh";
import { MeshNative } from "mesh-native";
import { DEFAULT_CAMERA, type Camera } from "../camera";
import { bytesOf } from "../io";
import { type Mesh } from "../mesh";
import { DEFAULT_FLAGS, type ViewFlags } from "../render";
import {
  newSceneObjectId,
  randomObjectColor,
  type SceneObject,
} from "../scene";

export interface MeshSource {
  mesh: Mesh;
  path: string;
}
export interface TabDoc {
  readonly id: string;
  readonly name: Accessor<string>;
  readonly objects: Accessor<SceneObject[]>;
  readonly camera: Signal<Camera>;
  readonly flags: Signal<ViewFlags>;
  resetView(): void;
}

function sceneObject({ mesh, path }: MeshSource): SceneObject {
  const object = {
    id: newSceneObjectId(),
    name: mesh.name,
    color: randomObjectColor(),
    mesh,
    path,
  };
  MeshNative.putMesh(
    String(object.id),
    bytesOf(mesh.positions),
    bytesOf(mesh.colors),
    bytesOf(mesh.indices),
  );
  return object;
}

function release(object: SceneObject) {
  MeshNative.dropMesh(String(object.id));
}

function Document(sources: MeshSource[]) {
  const id = randomUUID();
  const objects = signal(sources.map(sceneObject));
  const camera = signal<Camera>({ ...DEFAULT_CAMERA });
  const flags = signal<ViewFlags>({ ...DEFAULT_FLAGS });
  const name = computed(() => {
    const list = objects();
    if (!list.length) return "Empty";
    return list[0].name + (list.length > 1 ? ` +${list.length - 1}` : "");
  });

  function resetView() {
    camera.set({ ...DEFAULT_CAMERA });
  }

  function add(sources: MeshSource[]) {
    objects.update((list) => [...list, ...sources.map(sceneObject)]);
  }

  function setColor(id: number, color: string) {
    objects.update((list) => list.map((object) => object.id === id ? { ...object, color } : object));
  }

  function remove(id: number) {
    const object = objects().find((object) => object.id === id);
    if (!object) return;
    release(object);
    objects.update((list) => list.filter((object) => object.id !== id));
  }

  function dispose() {
    objects().forEach(release);
  }

  return { id, name, objects, camera, flags, resetView, add, setColor, remove, dispose };
}

export function TabsState() {
  const items = signal<ReturnType<typeof Document>[]>([]);
  const activeId = signal<string | null>(null);
  const active = computed<TabDoc | null>(() => find(activeId()));

  function find(id: string | null) {
    return items().find((doc) => doc.id === id) ?? null;
  }

  function create(sources: MeshSource[] = []) {
    const doc = Document(sources);
    items.update((list) => [...list, doc]);
    activeId.set(doc.id);
    return doc.id;
  }

  function select(id: string) {
    if (find(id)) activeId.set(id);
  }

  function addMeshes(id: string | null, sources: MeshSource[]): boolean {
    if (!sources.length) return false;
    if (id === null) {
      create(sources);
      return true;
    }
    const doc = find(id);
    if (!doc) return false; // The destination closed while loading.
    doc.add(sources);
    activeId.set(id);
    return true;
  }

  function setObjectColor(id: string, objectId: number, color: string) {
    find(id)?.setColor(objectId, color);
  }

  function removeObject(id: string, objectId: number) {
    find(id)?.remove(objectId);
  }

  function close(id: string) {
    const doc = find(id);
    if (!doc) return;
    doc.dispose();
    items.update((list) => list.filter((doc) => doc.id !== id));
    if (activeId() === id) activeId.set(items().at(-1)?.id ?? null);
  }

  function closeAll() {
    items().forEach((doc) => doc.dispose());
    items.set([]);
    activeId.set(null);
  }

  // Keep the anchor selected when its active neighbour is closed.
  function closeRange(id: string, side: "left" | "right") {
    const list = items();
    const anchor = list.findIndex((doc) => doc.id === id);
    if (anchor < 0) return;
    const closing = side === "left" ? list.slice(0, anchor) : list.slice(anchor + 1);
    closing.forEach((doc) => doc.dispose());
    items.set(side === "left" ? list.slice(anchor) : list.slice(0, anchor + 1));
    if (closing.some((doc) => doc.id === activeId())) activeId.set(id);
  }

  function closeLeft(id: string) {
    closeRange(id, "left");
  }

  function closeRight(id: string) {
    closeRange(id, "right");
  }

  return {
    items, activeId, active, create, select, addMeshes,
    setObjectColor, removeObject, close, closeAll, closeLeft, closeRight,
    dispose: closeAll,
  };
}
