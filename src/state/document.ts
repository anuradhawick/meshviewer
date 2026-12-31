import { randomUUID } from "crypto";
import { signal } from "nsh";
import { MeshNative } from "mesh-native";
import { DEFAULT_CAMERA, MAX_ZOOM, MIN_ZOOM, type Camera } from "../camera";
import { bytesOf } from "../io";
import { type Mesh } from "../mesh";
import { DEFAULT_FLAGS, type ViewFlags } from "../render";
import { newSceneObjectId, randomObjectColor, type SceneObject } from "../scene";

export interface MeshSource {
  mesh: Mesh;
  path: string;
}

function sceneObject({ mesh, path }: MeshSource, previous?: SceneObject): SceneObject {
  const object = {
    id: newSceneObjectId(),
    name: mesh.name,
    color: previous?.color ?? randomObjectColor(),
    visible: previous?.visible ?? true,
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
  #objects = signal<SceneObject[]>([]);
  #camera = signal<Camera>({ ...DEFAULT_CAMERA });
  #flags = signal<ViewFlags>({ ...DEFAULT_FLAGS });
  #disposed = false;

  constructor(sources: MeshSource[] = []) {
    this.add(sources);
  }

  get disposed() {
    return this.#disposed;
  }
  get objects(): readonly SceneObject[] {
    return this.#objects();
  }
  get camera(): Readonly<Camera> {
    return this.#camera();
  }
  get flags(): Readonly<ViewFlags> {
    return this.#flags();
  }

  get name() {
    const list = this.objects;
    if (!list.length) return "Empty";
    return list[0].name + (list.length > 1 ? ` +${list.length - 1}` : "");
  }

  updateCamera(update: (camera: Readonly<Camera>) => Camera) {
    if (!this.disposed) this.#camera.update(update);
  }

  pan(dx: number, dy: number) {
    this.updateCamera((c) => ({ ...c, panX: c.panX + dx, panY: c.panY + dy }));
  }

  orbit(yaw: number, pitch: number) {
    this.updateCamera((c) => ({
      ...c,
      yaw: c.yaw + yaw,
      pitch: Math.max(-1.55, Math.min(1.55, c.pitch + pitch)),
    }));
  }

  zoomBy(factor: number) {
    this.zoomTo(this.camera.zoom * factor);
  }

  // Anchor is relative to the viewport centre. Only the wheel zooms at the pointer.
  zoomTo(level: number, anchorX = 0, anchorY = 0) {
    this.updateCamera((c) => {
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, level));
      const ratio = zoom / c.zoom;
      if (ratio === 1) return c;
      return {
        ...c,
        zoom,
        panX: c.panX + (anchorX - c.panX) * (1 - ratio),
        panY: c.panY + (anchorY - c.panY) * (1 - ratio),
      };
    });
  }

  resetZoom() {
    this.updateCamera((camera) => ({ ...camera, zoom: DEFAULT_CAMERA.zoom }));
  }

  resetOrientation() {
    const { yaw, pitch } = DEFAULT_CAMERA;
    this.updateCamera((camera) => ({ ...camera, yaw, pitch }));
  }

  resetView() {
    if (!this.disposed) this.#camera.set({ ...DEFAULT_CAMERA });
  }

  setFlag<K extends keyof ViewFlags>(key: K, value: ViewFlags[K]) {
    if (!this.disposed) this.#flags.update((flags) => ({ ...flags, [key]: value }));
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
    this.#objects.update((list) => [...list, ...added]);
  }

  setColor(id: number, color: string) {
    if (this.disposed) return;
    this.#objects.update((list) => list.map((obj) => (obj.id === id ? { ...obj, color } : obj)));
  }

  toggleVisibility(id: number) {
    if (this.disposed) return;
    this.#objects.update((list) =>
      list.map((obj) => (obj.id === id ? { ...obj, visible: !obj.visible } : obj)),
    );
  }

  replaceMesh(id: number, mesh: Mesh) {
    const previous = this.objects.find((obj) => obj.id === id);
    if (this.disposed || !previous) return false;
    // A new store key invalidates the GPU buffer. Keep edits made during the read.
    const next = sceneObject({ mesh, path: previous.path }, previous);
    this.#objects.update((list) => list.map((obj) => (obj.id === id ? next : obj)));
    release(previous);
    return true;
  }

  remove(id: number) {
    const object = this.objects.find((obj) => obj.id === id);
    if (!object) return;
    release(object);
    this.#objects.update((list) => list.filter((obj) => obj.id !== id));
  }

  dispose() {
    if (this.disposed) return;
    this.#disposed = true;
    this.objects.forEach(release);
    this.#objects.set([]);
  }
}

function release(object: SceneObject) {
  MeshNative.dropMesh(String(object.id));
}
