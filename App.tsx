// Mesh Viewer — a simple multi-tab viewer for common mesh formats
// (OBJ, STL, 3MF, PLY, GLB, OFF, STEP), in any number of windows.
//
// The root declares the first window ("main", carrying nsh.json's `window`
// defaults) and hosts the window scenes; every window renders a Shell scoped
// to the documents it owns. New windows come from src/state/windows.ts.

import { cleanup, mount } from "nsh";
import { Window } from "nsh/desktop";
import { Shell } from "./src/components/Shell";
import { appState } from "./src/state";
import { MAIN_WINDOW_ID } from "./src/state/windows";

function App() {
  void appState.init();
  cleanup(appState.dispose);

  return (
    <Window
      id={MAIN_WINDOW_ID}
      onOpenChange={(event) => {
        // The window closed: retire the documents it owned.
        if (!event.open) appState.tabs.retireWindow(MAIN_WINDOW_ID);
      }}
    >
      <Shell winId={MAIN_WINDOW_ID} />
    </Window>
  );
}

mount(App);