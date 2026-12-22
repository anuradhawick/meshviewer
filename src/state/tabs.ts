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

function Document(sources: MeshSource[]) {
  const objects = signal(sources.map(sceneObject));
  const camera = signal<Camera>({ ...DEFAULT_CAMERA });
  const release = (object: SceneObject) =>
    MeshNative.dropMesh(String(object.id));
  return {
    id: randomUUID(),
    name: computed(() => {
      const list = objects();
      return list.length === 0
        ? "Empty"
        : list[0].name + (list.length > 1 ? ` +${list.length - 1}` : "");
    }),
    objects: () => objects(),
    camera,
    flags: signal<ViewFlags>({ ...DEFAULT_FLAGS }),
    resetView: () => camera.set({ ...DEFAULT_CAMERA }),
    add: (sources: MeshSource[]) =>
      objects.update((list) => [...list, ...sources.map(sceneObject)]),
    setColor: (id: number, color: string) =>
      objects.update((list) =>
        list.map((object) =>
          object.id === id ? { ...object, color } : object,
        ),
      ),
    remove(id: number) {
      const object = objects().find((object) => object.id === id);
      if (!object) return;
      release(object);
      objects.update((list) => list.filter((object) => object.id !== id));
    },
    dispose: () => objects().forEach(release),
  };
}

export function TabsState() {
  const documents = signal<ReturnType<typeof Document>[]>([]);
  const activeId = signal<string | null>(null);
  const active = computed<TabDoc | null>(
    () => documents().find((doc) => doc.id === activeId()) ?? null,
  );
  function create(sources: MeshSource[] = []) {
    const doc = Document(sources);
    documents.update((list) => [...list, doc]);
    activeId.set(doc.id);
    return doc.id;
  }
  // Close every tab before / after the given one, keeping the anchor. If the
  // active tab was among the closed ones, the anchor takes its place.
  function closeRange(
    id: string,
    closes: (index: number, anchor: number) => boolean,
  ) {
    const list = documents();
    const anchor = list.findIndex((doc) => doc.id === id);
    if (anchor < 0) return;
    const closing = list.filter((_, index) => closes(index, anchor));
    if (!closing.length) return;
    closing.forEach((doc) => doc.dispose());
    documents.update((list) => list.filter((doc) => !closing.includes(doc)));
    if (closing.some((doc) => doc.id === activeId())) activeId.set(id);
  }
  return {
    items: (): readonly TabDoc[] => documents(),
    activeId: () => activeId(),
    active,
    create,
    select(id: string) {
      if (documents().some((doc) => doc.id === id)) activeId.set(id);
    },
    addMeshes(id: string | null, sources: MeshSource[]): boolean {
      if (!sources.length) return false;
      if (id === null) {
        create(sources);
        return true;
      }
      const doc = documents().find((doc) => doc.id === id);
      if (!doc) return false; // it closed while the files were loading; nothing was uploaded
      doc.add(sources);
      activeId.set(id);
      return true;
    },
    setObjectColor: (id: string, objectId: number, color: string) =>
      documents()
        .find((doc) => doc.id === id)
        ?.setColor(objectId, color),
    removeObject: (id: string, objectId: number) =>
      documents()
        .find((doc) => doc.id === id)
        ?.remove(objectId),
    close(id: string) {
      const doc = documents().find((doc) => doc.id === id);
      if (!doc) return;
      doc.dispose();
      documents.update((list) => list.filter((doc) => doc.id !== id));
      if (activeId() === id) activeId.set(documents().at(-1)?.id ?? null);
    },
    closeAll: () => {
      const list = documents();
      list.forEach((doc) => doc.dispose());
      documents.set([]);
      activeId.set(null);
    },
    closeLeft: (id: string) =>
      closeRange(id, (index, anchor) => index < anchor),
    closeRight: (id: string) =>
      closeRange(id, (index, anchor) => index > anchor),
    dispose() {
      documents().forEach((doc) => doc.dispose());
      documents.set([]);
      activeId.set(null);
    },
  };
}
