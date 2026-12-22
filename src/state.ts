// Application state: open documents (tabs), the active tab and the theme. A
// document is a view: a list of independent objects (scene.ts), each with its
// own colour, plus the view's camera and display flags. Colours and control
// looks live in ./palette — the one source for both the canvas and the JSX
// class strings.
//
// Files dropped on the viewport or an existing tab become objects in that
// view; New Tab opens separate views. UI feedback belongs to
// DropZone, keeping drag state out of the document model.

import { type Signal, colorScheme, setColorScheme, computed, signal } from "nsh";
import { MeshNative } from "mesh-native";
import { type Mesh, triCount } from "./mesh";
import { type SceneObject, newSceneObjectId, randomObjectColor } from "./scene";
import { type Camera, DEFAULT_CAMERA } from "./camera";
import { type ViewFlags, DEFAULT_FLAGS } from "./render";
import { bytesOf, loadMeshAt } from "./io";
import { initRecents, rememberRecentStl } from "./recents";
import { defaultViewSettings, readPreferences, saveTheme, saveViewSettings, type ViewSettings } from "./preferences";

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
let preferredView = defaultViewSettings();
let pendingView: Partial<ViewSettings> = {};
let themeChosen = false;
let preferenceLoad: Promise<void> | null = null;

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
    flags: signal<ViewFlags>({ ...DEFAULT_FLAGS, ...preferredView }),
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

/** Successful opens update history; persistence failures do not block viewing. */
async function loadRememberedMesh(path: string): Promise<Mesh> {
  const mesh = await loadMeshAt(path);
  void rememberRecentStl(path).catch(() => setStatus("Could not save recent files"));
  return mesh;
}

/** Recents always opens an independent view, including a file open elsewhere. */
export async function openRecentStl(path: string): Promise<void> {
  try {
    const mesh = await loadRememberedMesh(path);
    appendDoc(makeDoc([sceneObject(mesh, path, mesh.positions.byteLength)]));
  } catch (error) {
    setStatus(`Could not open ${path}: ${errMessage(error)}`);
  }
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
      const mesh = await loadRememberedMesh(path);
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
      const mesh = await loadRememberedMesh(path);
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

/** The path-based native picker lets picked files participate in recents too. */
export async function openPicked(): Promise<void> {
  try {
    for (const path of await MeshNative.pickFiles()) {
      const existing = docs().find((doc) => doc.objects.some((object) => object.path === path));
      if (existing) {
        activeId.set(existing.id);
        void rememberRecentStl(path).catch(() => setStatus("Could not save recent files"));
      } else {
        await openRecentStl(path);
      }
    }
  } catch (error) {
    setStatus(`Could not open file picker: ${errMessage(error)}`);
  }
}

/** Pick paths and add their meshes to the view that requested the picker. */
export async function addPickedToActive(): Promise<void> {
  const docId = activeId();
  try {
    const added: SceneObject[] = [];
    for (const path of await MeshNative.pickFiles()) {
      try {
        const mesh = await loadRememberedMesh(path);
        added.push(sceneObject(mesh, path, mesh.positions.byteLength));
      } catch (error) {
        setStatus(`Could not open ${path}: ${errMessage(error)}`);
      }
    }
    if (added.length > 0) setDocObjects(added, docId);
  } catch (error) {
    setStatus(`Could not open file picker: ${errMessage(error)}`);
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

// ---------------------------------------------------------------- preferences

/** Restore once, without replacing choices made while storage was loading. */
export function initPreferences(): Promise<void> {
  if (preferenceLoad) return preferenceLoad;
  const recents = initRecents().catch(() => setStatus("Could not restore recent files"));
  const appearance = readPreferences().then(({ theme, view }) => {
    if (!themeChosen && theme) setColorScheme(theme);
    preferredView = { ...view, ...pendingView };
    for (const doc of docs()) {
      doc.flags.update((flags) => ({ ...flags, ...preferredView }));
    }
  }).catch(() => setStatus("Could not restore preferences"));
  preferenceLoad = Promise.all([appearance, recents]).then(() => {});
  return preferenceLoad;
}

/** Change the current view and remember applicable settings for future tabs. */
export function setViewFlag<K extends keyof ViewFlags>(doc: TabDoc, key: K, value: ViewFlags[K]): void {
  doc.flags.update((flags) => ({ ...flags, [key]: value }));
  if (key === "colour") return; // colouring depends on the mesh's own attributes
  const change = { [key]: value } as Partial<ViewSettings>;
  pendingView = { ...pendingView, ...change };
  preferredView = { ...preferredView, ...change };
  void initPreferences().then(() => saveViewSettings(preferredView))
    .catch(() => setStatus("Could not save view preferences"));
}

export function toggleTheme(): void {
  themeChosen = true;
  const next = colorScheme() === "dark" ? "light" : "dark";
  setColorScheme(next);
  void initPreferences().then(() => saveTheme(next))
    .catch(() => setStatus("Could not save appearance preference"));
}
