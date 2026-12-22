// Mesh Viewer — a simple multi-tab viewer for common mesh formats
// (OBJ, STL, 3MF, PLY, GLB, OFF, STEP).

import { cleanup, mount, View } from "nsh";
import { DropZone } from "./src/components/DropZone";
import { EmptyState } from "./src/components/EmptyState";
import { Sidebar } from "./src/components/Sidebar";
import { StatusBar } from "./src/components/StatusBar";
import { TopBar } from "./src/components/TopBar";
import { Viewport } from "./src/components/Viewport";
import { appState } from "./src/state";

function App() {
  void appState.init();
  cleanup(appState.dispose);

  return (
    <View class="flex-1 flex-col bg-background" testID="app-shell">
      <TopBar />
      <View class="flex-1 flex-row">
        <DropZone
          target="viewport"
          testID="dropzone"
          onDrop={(event) =>
            appState.files.drop(event.uris, {
              kind: "tab",
              id: appState.tabs.activeId(),
            })
          }
        >
          <If when={appState.tabs.active()} else={<EmptyState />}>
            {(doc) => <Viewport doc={doc} />}
          </If>
        </DropZone>
        <If when={appState.tabs.active()}>
          {(doc) => <Sidebar doc={doc} />}
        </If>
      </View>
      <StatusBar />
    </View>
  );
}

mount(App);
