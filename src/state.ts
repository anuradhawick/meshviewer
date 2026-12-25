// One app instance owns the state; components import this entry point only.
import { Application, windows } from "nsh/desktop";
import { FileActions } from "./state/files";
import { PreferencesState } from "./state/preferences";
import { TabsState } from "./state/tabs";
import { UiState } from "./state/ui";
import { MAIN_WINDOW_ID, openViewerWindow } from "./state/windows";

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
    // An "Open With" fills the app's only window while it holds nothing
    // loaded (at most one empty document); once that window shows a mesh,
    // or when several windows are open, the files get a window of their own.
    const open = windows();
    const sole = open.length === 1 ? open[0].id : null;
    const docs =
      sole === null
        ? []
        : appState.tabs.items().filter((doc) => doc.owner() === sole);
    const fill =
      sole !== null &&
      docs.length <= 1 &&
      docs.every((doc) => doc.objects().length === 0);
    const owner = fill ? sole : openViewerWindow();
    void files.open(paths, { kind: "new-tabs", owner });
  }

  function init() {
    if (!started) {
      started = true;
      tabs.create([], MAIN_WINDOW_ID);
      // Desktop launch arguments and Open With requests arrive as file paths.
      Application.on("openFiles", onOpenFiles);
    }
    return preferences.init();
  }

  function dispose() {
    tabs.disposeAll();
    ui.dispose();
    started = false;
  }

  return { tabs, preferences, ui, files, init, dispose };
}

export const appState = State();
