// Device-wide preferences. Mesh colours, camera positions and open files stay
// with their documents; view settings provide defaults for newly opened tabs.
import { Storage } from "nsh";
import { DEFAULT_FLAGS, type ViewFlags } from "./render";

export type Theme = "light" | "dark";
export type ViewSettings = Omit<ViewFlags, "colour">;

// Keep the existing theme key so earlier choices continue to work.
const THEME_KEY = "mesh-viewer.theme";
const VIEW_KEY = "mesh-viewer.view-settings";

export function defaultViewSettings(): ViewSettings {
  const { lighting, display, axes, plane, cull } = DEFAULT_FLAGS;
  return { lighting, display, axes, plane, cull };
}

function readViewSettings(raw: string | null): ViewSettings {
  const settings = defaultViewSettings();
  if (!raw) return settings;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return settings; }
  if (!value || typeof value !== "object") return settings;
  const saved = value as Record<string, unknown>;
  if (saved.lighting === "flat" || saved.lighting === "lambert" || saved.lighting === "twoside") {
    settings.lighting = saved.lighting;
  }
  if (saved.display === "solid" || saved.display === "wire" || saved.display === "both") {
    settings.display = saved.display;
  }
  for (const key of ["axes", "plane", "cull"] as const) {
    if (typeof saved[key] === "boolean") settings[key] = saved[key];
  }
  return settings;
}

export async function readPreferences(): Promise<{ theme: Theme | null; view: ViewSettings }> {
  const [theme, view] = await Promise.all([Storage.getItem(THEME_KEY), Storage.getItem(VIEW_KEY)]);
  return { theme: theme === "light" || theme === "dark" ? theme : null, view: readViewSettings(view) };
}

export function saveTheme(theme: Theme): Promise<void> {
  return Storage.setItem(THEME_KEY, theme);
}

export function saveViewSettings(settings: ViewSettings): Promise<void> {
  return Storage.setItem(VIEW_KEY, JSON.stringify(settings));
}
