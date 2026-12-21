// Application state: open documents (tabs), the active tab, theme and palette.

import { type Signal, Picker, Storage, colorScheme, setColorScheme, computed, signal } from "nsh";
import { readFile } from "fs/promises";
import { type Mesh, MESH_EXTENSIONS, parseMesh } from "./mesh";
import { type Camera, type ViewFlags, type Palette, DEFAULT_CAMERA, DEFAULT_FLAGS } from "./render";
import { type Transform, DEFAULT_TRANSFORM } from "./mesh";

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

/** Open mesh bytes as a new tab, or switch to the tab that already shows this file. */
export function openMesh(name: string, bytes: Uint8Array, path: string | null): void {
  try {
    const mesh = parseMesh(name, bytes);
    // Dedupe: by path when known (drag-drop gives one); the native file picker
    // exposes no absolute path (PickedFile has only name/type/size/bytes), so
    // there we match name+size (user decision 2026-12-21) — both paths switch
    // to the existing tab instead of duplicating.
    const existing = path
      ? docs().find((d) => d.path === path)
      : docs().find((d) => d.name === name && d.size === bytes.byteLength);
    if (existing) {
      activeId.set(existing.id);
      setStatus(`${name} is already open — switched to its tab`);
      return;
    }
    const doc: TabDoc = {
      id: nextId++,
      name,
      size: bytes.byteLength,
      path,
      mesh,
      camera: signal<Camera>({ ...DEFAULT_CAMERA }),
      transform: signal<Transform>({ ...DEFAULT_TRANSFORM, scale: [...DEFAULT_TRANSFORM.scale], translate: [...DEFAULT_TRANSFORM.translate], rotate: [...DEFAULT_TRANSFORM.rotate] }),
      flags: signal<ViewFlags>({ ...DEFAULT_FLAGS }),
    };
    docs.set([...docs(), doc]);
    activeId.set(doc.id);
    setStatus("");
  } catch (err) {
    setStatus(`Could not open ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Open files dropped on the window: `file:` URIs become paths, read with fs (dropped files are granted for the run). */
export async function openDropped(e: { uris: string[] }): Promise<void> {
  dragging.set(false);
  for (const uri of e.uris) {
    const path = uriToPath(uri);
    if (path === null) continue; // web links are not meshes
    try {
      const bytes = await readFile(path);
      openMesh(path.split("/").pop() ?? path, bytes, path);
    } catch (err) {
      const code = (err as { code?: string }).code;
      const msg = code === "ENOENT" ? `${path} no longer exists` : `Could not open ${path}: ${err instanceof Error ? err.message : String(err)}`;
      setStatus(msg);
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
      openMesh(f.name, bytes, null);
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

export const palette = computed<Palette>(() =>
  colorScheme() === "dark"
    ? {
        bg: "#1c1c1e",
        face: "#8ab4f8",
        wire: "#8f8f9e",
        plane: "rgba(150,150,150,0.18)",
        planeEdge: "rgba(150,150,150,0.5)",
        axisX: "#e5534b",
        axisY: "#46a758",
        axisZ: "#5b8def",
        text: "#e6e6e6",
      }
    : {
        bg: "#f5f5f4",
        face: "#4f7fdf",
        wire: "#c9c9c9",
        plane: "rgba(120,120,120,0.15)",
        planeEdge: "rgba(120,120,120,0.45)",
        axisX: "#d13438",
        axisY: "#107c10",
        axisZ: "#005fb8",
        text: "#1b1b1b",
      },
);