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
  function onOpenFiles({ paths }: { paths: string[] }) {
    void files.open(paths, { kind: "new-tabs" });
  }

  function init() {
    if (!started) {
      started = true;
      tabs.create();
      // Desktop launch arguments and Open With requests arrive as file paths.
      Application.on("openFiles", onOpenFiles);
    }
    return preferences.init();
  }

  function dispose() {
    tabs.dispose();
    ui.dispose();
    started = false;
  }

  return { tabs, preferences, ui, files, init, dispose };
}

export const appState = State();
