// One app instance owns the state; components import this entry point only.
import { Application } from "nsh/desktop";
import { FileActions } from "./state/files";
import { PreferencesState } from "./state/preferences";
import { TabsState } from "./state/tabs";
import { UiState } from "./state/ui";

export type { TabDoc } from "./state/tabs";
export type { DropTarget } from "./state/ui";
export type { FileDestination } from "./state/files";

export function State() {
  const ui = UiState();
  const preferences = PreferencesState(ui.status.show);
  const tabs = TabsState();
  const files = FileActions(tabs, preferences, ui.status);
  let started = false;
  return {
    tabs,
    preferences,
    ui,
    files,
    init() {
      if (!started) {
        started = true;
        tabs.create();
        // Files the system opens with the app (double-click, Open With, CLI args)
        // arrive here as absolute paths, launch arguments included. Every launch is
        // its own process and window (no singleInstance), so windows can sit side
        // by side; each window has its own tabs.
        Application.on("openFiles", ({ paths }) => { void files.open(paths, { kind: "new-tabs" }); });
      }
      return preferences.init();
    },
    dispose() { tabs.dispose(); ui.dispose(); started = false; },
  };
}

export const appState = State();
