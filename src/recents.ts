// Persist reopenable STL paths, newest first. File contents stay on disk.
import { signal, Storage } from "nsh";
import { isAbsolute, normalize } from "path";

const KEY = "mesh-viewer.recents";
const LIMIT = 50;
export const recentStls = signal<string[]>([]);
let loading: Promise<void> | null = null;

function uniquePaths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const paths = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string" || !isAbsolute(entry) || !/\.stl$/i.test(entry)) continue;
    paths.add(normalize(entry));
    if (paths.size === LIMIT) break;
  }
  return [...paths];
}

export function initRecents(): Promise<void> {
  if (loading) return loading;
  loading = Storage.getItem(KEY).then((raw) => {
    let saved: unknown = [];
    try { saved = raw ? JSON.parse(raw) : []; } catch { /* ignore malformed history */ }
    recentStls.set(uniquePaths(saved));
  }).catch((error) => {
    loading = null; // a later open can retry a failed read
    throw error;
  });
  return loading;
}

export async function rememberRecentStl(path: string): Promise<void> {
  if (!/\.stl$/i.test(path) || !isAbsolute(path)) return;
  await initRecents();
  const next = uniquePaths([normalize(path), ...recentStls()]);
  recentStls.set(next);
  await Storage.setItem(KEY, JSON.stringify(next));
}
