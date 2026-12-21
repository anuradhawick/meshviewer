// Application state: open documents (tabs), the active tab and the theme.
// Colours and control looks live in ./palette — the one source for both the
// canvas and the JSX class strings.

import { type Signal, Picker, Storage, colorScheme, setColorScheme, computed, signal } from "nsh";
import { type Mesh, MESH_EXTENSIONS } from "./mesh";
import { type Transform, DEFAULT_TRANSFORM } from "./geometry";
import { type Camera, DEFAULT_CAMERA } from "./camera";
import { type ViewFlags, DEFAULT_FLAGS } from "./render";
import { loadMeshAt, parseMeshBytes } from "./io";

export interface TabDoc {
  id: number;
  name: string;
  size: number;
  path: string | null;
  mesh: Mesh;
  camera: Signal<Camera>;
  transform: Signal<Transform>;
  flags: Signal<ViewFlags>;
}

const docs = signal<TabDoc[]>([]);
const activeId = signal<number | null>(null);
const statusMsg = signal<string>("");
const dragging = signal(false);

let nextId = 1;

export { docs, activeId, statusMsg, dragging };

export const activeDoc = computed(() => docs().find((d) => d.id === activeId()) ?? null);

export function setStatus(msg: string): void {
  statusMsg.set(msg);
  if (msg !== "") setTimeout(() => statusMsg.set(""), 6000);
}

/** Open a document: a new tab, or a switch to the tab that already shows this file. */
function addDoc(mesh: Mesh, size: number, path: string | null): void {
  const doc: TabDoc = {
    id: nextId++,
    name: mesh.name,
    size,
    path,
    mesh,
    camera: signal<Camera>({ ...DEFAULT_CAMERA }),
    transform: signal<Transform>({ ...DEFAULT_TRANSFORM, scale: [...DEFAULT_TRANSFORM.scale], translate: [...DEFAULT_TRANSFORM.translate], rotate: [...DEFAULT_TRANSFORM.rotate] }),
    flags: signal<ViewFlags>({ ...DEFAULT_FLAGS }),
  };
  docs.set([...docs(), doc]);
  activeId.set(doc.id);
  setStatus("");
}

/** A blank tab: the app's home page and a drop target — dropping a mesh file fills the empty one instead of adding a tab. */
export function newEmptyDoc(): void {
  addDoc({ name: "Empty", positions: new Float32Array(0) }, 0, null);
}

function errMessage(err: unknown): string {
  const code = (err as { code?: string }).code;
  if (code === "ENOENT") return "file no longer exists";
  return err instanceof Error ? err.message : String(err);
}

/** Open files dropped on the window: `file:` URIs become paths, read natively. */
export async function openDropped(e: { uris: string[] }): Promise<void> {
  dragging.set(false);
  let filledEmpty = false;
  for (const uri of e.uris) {
    const path = uriToPath(uri);
    if (path === null) continue; // web links are not meshes
    const name = path.split("/").pop() ?? path;
    // Dedupe by path before reading: an already-open file only switches tabs.
    const existing = docs().find((d) => d.path === path);
    if (existing) {
      activeId.set(existing.id);
      setStatus(`${name} is already open — switched to its tab`);
      continue;
    }
    try {
      const mesh = await loadMeshAt(path);
      // The active empty tab is a drop target: the first dropped file fills it
      // in place (the tab is replaced so the signals binding it re-render),
      // further files open as their own tabs.
      const empty = filledEmpty ? undefined : docs().find((d) => d.id === activeId() && d.mesh.positions.length === 0);
      if (empty) {
        filledEmpty = true;
        // A fresh id: the tab strip keys each tab by id, and a keyed Each child
        // is not re-run for a replaced object under the same key — under the
        // old id the tab's label would keep reading "Empty" from its closure.
        const nid = nextId++;
        docs.set(docs().map((d) => (d.id === empty.id ? { ...d, id: nid, name, size: mesh.positions.byteLength, path, mesh } : d)));
        activeId.set(nid);
        setStatus("");
      } else {
        addDoc(mesh, mesh.positions.byteLength, path);
      }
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

/** Open files through the system file picker. */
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
      const existing = docs().find((d) => d.name === f.name && d.size === bytes.byteLength);
      if (existing) {
        activeId.set(existing.id);
        setStatus(`${f.name} is already open — switched to its tab`);
        continue;
      }
      try {
        const mesh = await parseMeshBytes(f.name, bytes);
        addDoc(mesh, bytes.byteLength, null);
      } catch (err) {
        setStatus(`Could not open ${f.name}: ${errMessage(err)}`);
      }
    }
  } catch {
    // The user cancelled, or the picker is unavailable.
  }
}

export function closeDoc(id: number): void {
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

