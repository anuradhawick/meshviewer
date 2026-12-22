// Appearance is the only preference here; recent files have their own store.
import { Storage } from "nsh";

export type Theme = "light" | "dark";
const THEME_KEY = "mesh-viewer.theme";

export async function readTheme(): Promise<Theme | null> {
  const [theme] = await Promise.all([
    Storage.getItem(THEME_KEY),
    Storage.removeItem("mesh-viewer.view-settings"), // discard obsolete saved tab settings
  ]);
  return theme === "light" || theme === "dark" ? theme : null;
}

export function saveTheme(theme: Theme): Promise<void> {
  return Storage.setItem(THEME_KEY, theme);
}
