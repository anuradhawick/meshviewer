import { randomUUID } from "crypto";
import { signal } from "nsh";
import { MeshNative } from "mesh-native";
import { DEFAULT_CAMERA, type Camera } from "../camera";
import { bytesOf } from "../io";
import { type Mesh } from "../mesh";
import { DEFAULT_FLAGS, type ViewFlags } from "../render";
import { newSceneObjectId, randomObjectColor, type SceneObject } from "../scene";

export interface MeshSource {
  mesh: Mesh;
  path: string;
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

export class DocumentState {
  readonly id = randomUUID();
  private readonly _objects = signal<SceneObject[]>([]);
  private readonly _camera = signal<Camera>({ ...DEFAULT_CAMERA });
  private readonly _flags = signal<ViewFlags>({ ...DEFAULT_FLAGS });
  private _disposed = false;

  constructor(sources: MeshSource[] = []) {
    this.add(sources);
  }

  get disposed() {
    return this._disposed;
  }
  get objects(): readonly SceneObject[] {
    return this._objects();
  }
  get camera(): Readonly<Camera> {
    return this._camera();
  }
  get flags(): Readonly<ViewFlags> {
    return this._flags();
  }

  get name() {
    const list = this.objects;
    if (!list.length) return "Empty";
    return list[0].name + (list.length > 1 ? ` +${list.length - 1}` : "");
  }

  updateCamera(update: (camera: Readonly<Camera>) => Camera) {
    if (!this.disposed) this._camera.update(update);
  }

  resetView() {
    if (!this.disposed) this._camera.set({ ...DEFAULT_CAMERA });
  }

  setFlag<K extends keyof ViewFlags>(key: K, value: ViewFlags[K]) {
    if (!this.disposed) this._flags.update((flags) => ({ ...flags, [key]: value }));
  }

  add(sources: MeshSource[]) {
    if (this.disposed || !sources.length) return;
    const added: SceneObject[] = [];
    try {
      for (const source of sources) added.push(sceneObject(source));
    } catch (error) {
      added.forEach(release);
      throw error;
    }
    this._objects.update((list) => [...list, ...added]);
  }

  setColor(id: number, color: string) {
    if (this.disposed) return;
    this._objects.update((list) => list.map((obj) => (obj.id === id ? { ...obj, color } : obj)));
  }

  remove(id: number) {
    const object = this.objects.find((obj) => obj.id === id);
    if (!object) return;
    release(object);
    this._objects.update((list) => list.filter((obj) => obj.id !== id));
  }

  dispose() {
    if (this.disposed) return;
    this._disposed = true;
    this.objects.forEach(release);
    this._objects.set([]);
  }
}

function release(object: SceneObject) {
  MeshNative.dropMesh(String(object.id));
}
