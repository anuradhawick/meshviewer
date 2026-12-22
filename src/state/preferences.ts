// The only persisted state: appearance and the 50 most recent unique STL paths.
import { colorScheme, setColorScheme, signal, Storage } from "nsh";
import { isAbsolute, normalize } from "path";

const THEME_KEY = "meshviewer.theme";
const RECENTS_KEY = "meshviewer.recents";

function uniqueStls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const paths = new Set<string>();
  for (const path of value) {
    if (typeof path !== "string" || !isAbsolute(path) || !/\.stl$/i.test(path))
      continue;
    paths.add(normalize(path));
    if (paths.size === 50) break;
  }
  return [...paths];
}

export function PreferencesState(report: (message: string) => void) {
  const recents = signal<string[]>([]);
  let themeChosen = false;
  let initialized: Promise<void> | null = null;
  let recentsLoaded: Promise<void> | null = null;

  // Share one storage read across callers; allow a retry if it fails.
  function loadRecents() {
    return recentsLoaded ??= Storage.getItem(RECENTS_KEY).then((raw) => {
      let saved: unknown = [];
      try { saved = raw ? JSON.parse(raw) : []; } catch { /* Ignore malformed history. */ }
      recents.set(uniqueStls(saved));
    }).catch((error) => {
      recentsLoaded = null;
      throw error;
    });
  }

  async function restoreTheme() {
    try {
      const theme = await Storage.getItem(THEME_KEY);
      if (!themeChosen && (theme === "light" || theme === "dark")) setColorScheme(theme);
    } catch {
      report("Could not restore appearance preference");
    }
  }

  async function restoreRecents() {
    try { await loadRecents(); }
    catch { report("Could not restore recent files"); }
  }

  async function removeObsoletePreferences() {
    try { await Storage.removeItem("meshviewer.view-settings"); }
    catch { report("Could not remove obsolete view preferences"); }
  }

  async function restore() {
    await Promise.all([restoreTheme(), restoreRecents(), removeObsoletePreferences()]);
  }

  function init() {
    return initialized ??= restore();
  }

  async function toggleTheme() {
    themeChosen = true;
    const next = colorScheme() === "dark" ? "light" : "dark";
    setColorScheme(next);
    try { await Storage.setItem(THEME_KEY, next); }
    catch { report("Could not save appearance preference"); }
  }

  async function remember(path: string) {
    if (!isAbsolute(path) || !/\.stl$/i.test(path)) return;
    try {
      await loadRecents();
      const next = uniqueStls([normalize(path), ...recents()]);
      recents.set(next);
      await Storage.setItem(RECENTS_KEY, JSON.stringify(next));
    } catch {
      report("Could not save recent files");
    }
  }

  return { theme: colorScheme, recents, init, toggleTheme, remember };
}
