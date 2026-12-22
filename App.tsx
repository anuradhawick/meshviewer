// Mesh Viewer — a simple multi-tab viewer for common mesh formats (OBJ, STL, PLY, GLB, OFF).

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
    <View
      class="flex-1 bg-background"
      testID="app-shell"
      style={{ flexDirection: "column" }}
    >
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
            {() => <Viewport doc={requireDoc} />}
          </If>
        </DropZone>
        <If when={appState.tabs.active()}>
          {() => <Sidebar doc={requireDoc} />}
        </If>
      </View>
      <StatusBar />
    </View>
  );
}

/** The active document, for components that only render while one exists. */
function requireDoc() {
  return appState.tabs.active()!;
}

mount(App);
