// Application state: open documents (tabs), the active tab and the theme. A
// document is a view: a list of independent objects (scene.ts), each with its
// own colour, plus the view's camera and display flags. Colours and control
// looks live in ./palette — the one source for both the canvas and the JSX
// class strings.
//
// Files dropped on the viewport or an existing tab become objects in that
// view; New Tab opens separate views. UI feedback belongs to
// DropZone, keeping drag state out of the document model.

import { type Signal, Picker, Storage, colorScheme, setColorScheme, computed, signal } from "nsh";
import { MeshNative } from "mesh-native";
import { type Mesh, MESH_EXTENSIONS, triCount } from "./mesh";
import { type SceneObject, newSceneObjectId, randomObjectColor } from "./scene";
import { type Camera, DEFAULT_CAMERA } from "./camera";
import { type ViewFlags, DEFAULT_FLAGS } from "./render";
import { bytesOf, loadMeshAt, parseMeshBytes } from "./io";

export interface TabDoc {
  id: number;
  name: string;
  objects: SceneObject[];
  camera: Signal<Camera>;
  flags: Signal<ViewFlags>;
}

const docs = signal<TabDoc[]>([]);
const activeId = signal<number | null>(null);
const statusMsg = signal<string>("");

let nextId = 1;

export { docs, activeId, statusMsg };

export const activeDoc = computed(() => docs().find((d) => d.id === activeId()) ?? null);

export function setStatus(msg: string): void {
  statusMsg.set(msg);
  if (msg !== "") setTimeout(() => statusMsg.set(""), 6000);
}

/** The tab's label: the first object's name, plus a count once there are more. */
function docLabel(objects: SceneObject[]): string {
  if (objects.length === 0) return "Empty";
  if (objects.length === 1) return objects[0].name;
  return `${objects[0].name} +${objects.length - 1}`;
}

/** A scene object for a parsed mesh: fresh id, a distinct-by-default colour. */
function sceneObject(mesh: Mesh, path: string | null, size: number): SceneObject {
  const object: SceneObject = { id: newSceneObjectId(), name: mesh.name, color: randomObjectColor(), mesh, path, size };
  // The GPU viewport reads the mesh from the native store, by the object's id:
  // the bytes cross once, here — never per frame.
  MeshNative.putMesh(String(object.id), bytesOf(mesh.positions), bytesOf(mesh.colors), bytesOf(mesh.indices));
  return object;
}

/** A document over a list of objects, with its own camera and flags. */
function makeDoc(objects: SceneObject[]): TabDoc {
  return {
    id: nextId++,
    name: docLabel(objects),
    objects,
    camera: signal<Camera>({ ...DEFAULT_CAMERA }),
    flags: signal<ViewFlags>({ ...DEFAULT_FLAGS }),
  };
}

/** A blank tab: the app's home page and a drop target. */
export function newEmptyDoc(): void {
  appendDoc(makeDoc([]));
}

function appendDoc(doc: TabDoc): void {
  docs.set([...docs(), doc]);
  activeId.set(doc.id);
  setStatus("");
}

/**
 * Add objects to the chosen view, replacing that document under a fresh id:
 * the tab strip keys each tab by id, and a keyed Each child is not re-run for
 * a replaced object under the same key — under the old id the tab's label
 * would keep reading the old name from its closure. Camera and flags signals
 * carry over, so the view keeps its orientation while objects accumulate.
 */
function setDocObjects(added: SceneObject[], docId = activeId()): void {
  const cur = docs().find((doc) => doc.id === docId);
  if (!cur) {
    if (docId !== null) {
      // The destination was closed while parsing; release the new meshes.
      added.forEach((object) => MeshNative.dropMesh(String(object.id)));
      return;
    }
    appendDoc(makeDoc(added));
    return;
  }
  const nid = nextId++;
  docs.set(docs().map((d) => (d.id === cur.id ? { ...d, id: nid, name: docLabel([...d.objects, ...added]), objects: [...d.objects, ...added] } : d)));
  activeId.set(nid);
  const tris = added.reduce((s, o) => s + triCount(o.mesh), 0);
  setStatus(`Added ${added.length} mesh${added.length === 1 ? "" : "es"} to the view — ${tris.toLocaleString()} triangles more`);
}

function errMessage(err: unknown): string {
  const code = (err as { code?: string }).code;
  if (code === "ENOENT") return "file no longer exists";
  return err instanceof Error ? err.message : String(err);
}

/** Files dropped on the viewport: add them to the active view. Repeats are allowed — a view may hold the same file twice. */
export async function addDroppedToActive(e: { uris: string[] }): Promise<void> {
  return addDroppedToDoc(activeId(), e);
}

/** Add dropped meshes to the chosen document, even if another tab is active. */
export async function addDroppedToDoc(docId: number | null, e: { uris: string[] }): Promise<void> {
  const added: SceneObject[] = [];
  for (const uri of e.uris) {
    const path = uriToPath(uri);
    if (path === null) continue; // web links are not meshes
    const name = path.split("/").pop() ?? path;
    try {
      const mesh = await loadMeshAt(path);
      added.push(sceneObject(mesh, path, mesh.positions.byteLength));
    } catch (err) {
      setStatus(`Could not open ${name}: ${errMessage(err)}`);
    }
  }
  if (added.length > 0) setDocObjects(added, docId);
}

/** Every file dropped on New Tab or unused strip space opens a fresh tab. */
export async function openDroppedAsTabs(e: { uris: string[] }): Promise<void> {
  for (const uri of e.uris) {
    const path = uriToPath(uri);
    if (path === null) continue; // web links are not meshes
    const name = path.split("/").pop() ?? path;
    try {
      const mesh = await loadMeshAt(path);
      appendDoc(makeDoc([sceneObject(mesh, path, mesh.positions.byteLength)]));
    } catch (err) {
      setStatus(`Could not open ${name}: ${errMessage(err)}`);
    }
  }
}

/** A dropped `file:` URI as a local path; null for anything else (a web link). */
function uriToPath(uri: string): string | null {
  if (!uri.startsWith("file://")) return null;
  try {
    return decodeURIComponent(uri.slice("file://".length));
  } catch {
    return uri.slice("file://".length);
  }
}

/** Open files through the system file picker: each becomes its own tab. */
export async function openPicked(): Promise<void> {
  try {
    const picked = await Picker.pickFiles({
      multiple: true,
      filters: [{ name: "Meshes", extensions: MESH_EXTENSIONS }],
    });
    for (const f of picked) {
      if (f.status === "tooLarge" || !f.file) {
        setStatus(`${f.name} is too large`);
        continue;
      }
      const bytes = await f.file.bytes();
      // Dedupe: the picker exposes no absolute path (PickedFile has only
      // name/type/size/bytes), so match name+size (user decision 2026-12-21).
      const existing = docs().find((d) => d.objects.some((o) => o.name === f.name && o.size === bytes.byteLength));
      if (existing) {
        activeId.set(existing.id);
        setStatus(`${f.name} is already open — switched to its tab`);
        continue;
      }
      try {
        const mesh = await parseMeshBytes(f.name, bytes);
        appendDoc(makeDoc([sceneObject(mesh, null, bytes.byteLength)]));
      } catch (err) {
        setStatus(`Could not open ${f.name}: ${errMessage(err)}`);
      }
    }
  } catch {
    // The user cancelled, or the picker is unavailable.
  }
}

/** Pick files to add to the active view as objects (the layers button). */
export async function addPickedToActive(): Promise<void> {
  try {
    const picked = await Picker.pickFiles({
      multiple: true,
      filters: [{ name: "Meshes", extensions: MESH_EXTENSIONS }],
    });
    const added: SceneObject[] = [];
    for (const f of picked) {
      if (f.status === "tooLarge" || !f.file) {
        setStatus(`${f.name} is too large`);
        continue;
      }
      const bytes = await f.file.bytes();
      try {
        const mesh = await parseMeshBytes(f.name, bytes);
        added.push(sceneObject(mesh, null, bytes.byteLength));
      } catch (err) {
        setStatus(`Could not open ${f.name}: ${errMessage(err)}`);
      }
    }
    if (added.length > 0) setDocObjects(added);
  } catch {
    // The user cancelled, or the picker is unavailable.
  }
}

/** Re-colour one object in its view. */
export function setObjectColor(docId: number, objectId: number, color: string): void {
  docs.set(docs().map((d) => (d.id === docId ? { ...d, objects: d.objects.map((o) => (o.id === objectId ? { ...o, color } : o)) } : d)));
}

/**
 * Remove one object from its view. A fresh doc id: the tab label keys off the
 * name, and a keyed Each child is not re-run for a replaced object under the
 * same key — under the old id the tab would keep the old label.
 */
export function removeObject(docId: number, objectId: number): void {
  const cur = docs().find((d) => d.id === docId);
  if (!cur) return;
  const objects = cur.objects.filter((o) => o.id !== objectId);
  MeshNative.dropMesh(String(objectId));
  const nid = nextId++;
  docs.set(docs().map((d) => (d.id === docId ? { ...d, id: nid, name: docLabel(objects), objects } : d)));
  if (activeId() === docId) activeId.set(nid);
}

export function closeDoc(id: number): void {
  docs().find((d) => d.id === id)?.objects.forEach((o) => MeshNative.dropMesh(String(o.id)));
  const remaining = docs().filter((d) => d.id !== id);
  docs.set(remaining);
  if (activeId() === id) activeId.set(remaining.length ? remaining[remaining.length - 1].id : null);
}

export function selectDoc(id: number): void {
  activeId.set(id);
}

// ---------------------------------------------------------------- theme

const THEME_KEY = "mesh-viewer.theme";

export function initTheme(): void {
  Storage.getItem(THEME_KEY).then((v) => {
    if (v === "light" || v === "dark") setColorScheme(v);
  });
}

export function toggleTheme(): void {
  const next = colorScheme() === "dark" ? "light" : "dark";
  setColorScheme(next);
  Storage.setItem(THEME_KEY, next);
}