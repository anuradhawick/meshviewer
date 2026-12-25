// Documents own their scene and native mesh resources for their whole lifetime.
// Every document belongs to a window (its owner id): a window shows the
// documents it owns, closing a window retires them, and "Open in New Window"
// moves a document to another window by changing its owner.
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
  /** The id of the window the document belongs to. */
  readonly owner: Accessor<string>;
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

function Document(sources: MeshSource[], owner: string) {
  const id = randomUUID();
  const ownerSignal = signal(owner);
  const objects = signal(sources.map(sceneObject));
  const camera = signal<Camera>({ ...DEFAULT_CAMERA });
  const flags = signal<ViewFlags>({ ...DEFAULT_FLAGS });
  const name = computed(() => {
    const list = objects();
    if (!list.length) return "Empty";
    return list[0].name + (list.length > 1 ? ` +${list.length - 1}` : "");
  });

  function setOwner(next: string) {
    ownerSignal.set(next);
  }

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

  return { id, owner: ownerSignal, setOwner, name, objects, camera, flags, resetView, add, setColor, remove, dispose };
}

export function TabsState() {
  const items = signal<ReturnType<typeof Document>[]>([]);
  // The selected document of each window; a window without one reads null.
  const activeByWindow = signal<Record<string, string>>({});
  // Windows that closed while files were still loading. Documents made for
  // them afterwards are dropped instead of reappearing in no window at all.
  const closed = new Set<string>();

  function find(id: string | null) {
    return items().find((doc) => doc.id === id) ?? null;
  }

  function activeOf(winId: string): Accessor<string | null> {
    return () => activeByWindow()[winId] ?? null;
  }

  function setActive(winId: string, docId: string | null) {
    activeByWindow.update((map) => {
      const next = { ...map };
      if (docId === null) delete next[winId];
      else next[winId] = docId;
      return next;
    });
  }

  function owned(winId: string) {
    return items().filter((doc) => doc.owner() === winId);
  }

  function create(sources: MeshSource[] = [], owner: string): string | null {
    if (closed.has(owner)) return null;
    const doc = Document(sources, owner);
    items.update((list) => [...list, doc]);
    setActive(owner, doc.id);
    return doc.id;
  }

  function select(winId: string, id: string) {
    if (find(id)) setActive(winId, id);
  }

  function addMeshes(id: string | null, sources: MeshSource[], owner: string): boolean {
    if (!sources.length) return false;
    if (id === null) return create(sources, owner) !== null;
    const doc = find(id);
    if (!doc) return false; // The destination closed while loading.
    doc.add(sources);
    setActive(doc.owner(), id);
    return true;
  }

  /** Moves a document to another window: its owner changes, its selection
   * follows, and the old window keeps a selection of its own. */
  function moveTo(docId: string, winId: string) {
    const doc = find(docId);
    if (!doc) return;
    const from = doc.owner();
    doc.setOwner(winId);
    if (activeByWindow()[from] === docId) {
      setActive(from, owned(from).at(-1)?.id ?? null);
    }
    setActive(winId, docId);
  }

  /** Retires every document of a window that has closed. */
  function retireWindow(winId: string) {
    closed.add(winId);
    owned(winId).forEach((doc) => doc.dispose());
    items.update((list) => list.filter((doc) => doc.owner() !== winId));
    setActive(winId, null);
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
    const winId = doc.owner();
    doc.dispose();
    items.update((list) => list.filter((doc) => doc.id !== id));
    if (activeByWindow()[winId] === id) {
      setActive(winId, owned(winId).at(-1)?.id ?? null);
    }
  }

  function closeAll(winId: string) {
    owned(winId).forEach((doc) => doc.dispose());
    items.update((list) => list.filter((doc) => doc.owner() !== winId));
    setActive(winId, null);
  }

  // Keep the anchor selected when its active neighbour is closed.
  function closeRange(id: string, side: "left" | "right") {
    const doc = find(id);
    if (!doc) return;
    const winId = doc.owner();
    const list = owned(winId);
    const anchor = list.findIndex((d) => d.id === id);
    if (anchor < 0) return;
    const closing = side === "left" ? list.slice(0, anchor) : list.slice(anchor + 1);
    closing.forEach((d) => d.dispose());
    const kept = new Set((side === "left" ? list.slice(anchor) : list.slice(0, anchor + 1)).map((d) => d.id));
    items.update((all) => all.filter((d) => d.owner() !== winId || kept.has(d.id)));
    if (closing.some((d) => d.id === activeByWindow()[winId])) setActive(winId, id);
  }

  function closeLeft(id: string) {
    closeRange(id, "left");
  }

  function closeRight(id: string) {
    closeRange(id, "right");
  }

  function disposeAll() {
    items().forEach((doc) => doc.dispose());
    items.set([]);
    activeByWindow.set({});
  }

  return {
    items, activeOf, select, create, moveTo, retireWindow, addMeshes,
    setObjectColor, removeObject, close, closeAll, closeLeft, closeRight, disposeAll,
  };
}