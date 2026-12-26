// The only persisted state: appearance and the 50 most recent unique STL paths.
import { colorScheme, setColorScheme, signal, Storage } from "nsh";
import { isAbsolute, normalize } from "path";

const THEME_KEY = "meshviewer.theme";
const RECENTS_KEY = "meshviewer.recents";

function uniqueStls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const paths = new Set<string>();
  for (const path of value) {
    if (typeof path !== "string" || !isAbsolute(path) || !/\.stl$/i.test(path)) continue;
    paths.add(normalize(path));
    if (paths.size === 50) break;
  }
  return [...paths];
}

export class Preferences {
  private readonly _recents = signal<string[]>([]);
  private readonly report: (message: string) => void;
  private themeChosen = false;
  private initialized?: Promise<void>;
  private recentsLoaded: Promise<void> | null = null;

  constructor(report: (message: string) => void) {
    this.report = report;
  }

  get theme() {
    return colorScheme();
  }
  get recents(): readonly string[] {
    return this._recents();
  }

  // Share one storage read across callers; allow a retry if it fails.
  private loadRecents() {
    return (this.recentsLoaded ??= Storage.getItem(RECENTS_KEY)
      .then((raw) => {
        let saved: unknown = [];
        try {
          saved = raw ? JSON.parse(raw) : [];
        } catch {
          /* Ignore malformed history. */
        }
        this._recents.set(uniqueStls(saved));
      })
      .catch((error) => {
        this.recentsLoaded = null;
        throw error;
      }));
  }

  private async restoreTheme() {
    try {
      const theme = await Storage.getItem(THEME_KEY);
      if (!this.themeChosen && (theme === "light" || theme === "dark")) setColorScheme(theme);
    } catch {
      this.report("Could not restore appearance preference");
    }
  }

  private async restoreRecents() {
    try {
      await this.loadRecents();
    } catch {
      this.report("Could not restore recent files");
    }
  }

  private async removeObsoletePreferences() {
    try {
      await Storage.removeItem("meshviewer.view-settings");
    } catch {
      this.report("Could not remove obsolete view preferences");
    }
  }

  private async restore() {
    await Promise.all([
      this.restoreTheme(),
      this.restoreRecents(),
      this.removeObsoletePreferences(),
    ]);
  }

  init() {
    return (this.initialized ??= this.restore());
  }

  async toggleTheme(onError = this.report) {
    this.themeChosen = true;
    const next = colorScheme() === "dark" ? "light" : "dark";
    setColorScheme(next);
    try {
      await Storage.setItem(THEME_KEY, next);
    } catch {
      onError("Could not save appearance preference");
    }
  }

  async remember(path: string, onError = this.report) {
    if (!isAbsolute(path) || !/\.stl$/i.test(path)) return;
    try {
      await this.loadRecents();
      const next = uniqueStls([normalize(path), ...this.recents]);
      this._recents.set(next);
      await Storage.setItem(RECENTS_KEY, JSON.stringify(next));
    } catch {
      onError("Could not save recent files");
    }
  }
}
