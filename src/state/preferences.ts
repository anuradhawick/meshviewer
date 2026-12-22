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

  function loadRecents(): Promise<void> {
    if (recentsLoaded) return recentsLoaded;
    recentsLoaded = Storage.getItem(RECENTS_KEY)
      .then((raw) => {
        let saved: unknown = [];
        try {
          saved = raw ? JSON.parse(raw) : [];
        } catch {
          /* ignore malformed history */
        }
        recents.set(uniqueStls(saved));
      })
      .catch((error) => {
        recentsLoaded = null;
        throw error;
      });
    return recentsLoaded;
  }

  return {
    theme: colorScheme,
    recents: (): readonly string[] => recents(),
    init(): Promise<void> {
      if (initialized) return initialized;
      const appearance = Storage.getItem(THEME_KEY)
        .then((theme) => {
          if (!themeChosen && (theme === "light" || theme === "dark"))
            setColorScheme(theme);
        })
        .catch(() => report("Could not restore appearance preference"));
      const history = loadRecents().catch(() =>
        report("Could not restore recent files"),
      );
      const cleanup = Storage.removeItem("meshviewer.view-settings").catch(() =>
        report("Could not remove obsolete view preferences"),
      );
      initialized = Promise.all([appearance, history, cleanup]).then(() => {});
      return initialized;
    },
    toggleTheme() {
      themeChosen = true;
      const next = colorScheme() === "dark" ? "light" : "dark";
      setColorScheme(next);
      void Storage.setItem(THEME_KEY, next).catch(() =>
        report("Could not save appearance preference"),
      );
    },
    async remember(path: string): Promise<void> {
      if (!isAbsolute(path) || !/\.stl$/i.test(path)) return;
      try {
        await loadRecents();
        const next = uniqueStls([normalize(path), ...recents()]);
        recents.set(next);
        await Storage.setItem(RECENTS_KEY, JSON.stringify(next));
      } catch {
        report("Could not save recent files");
      }
    },
  };
}
