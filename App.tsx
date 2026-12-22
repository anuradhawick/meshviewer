// Mesh Viewer — a simple multi-tab viewer for common mesh formats (OBJ, STL, PLY, GLB, OFF).

import { mount, View } from "nsh";
import { DropZone } from "./src/components/DropZone";
import { EmptyState } from "./src/components/EmptyState";
import { Sidebar } from "./src/components/Sidebar";
import { StatusBar } from "./src/components/StatusBar";
import { TopBar } from "./src/components/TopBar";
import { Viewport } from "./src/components/Viewport";
import { activeDoc, addDroppedToActive, docs, initPreferences, newEmptyDoc } from "./src/state";

function App() {
  void initPreferences();
  // The home page is an empty tab: a drop target and a clean starting point.
  // It is created once per mount, before the first draw.
  if (docs().length === 0) newEmptyDoc();

  return (
    <View class="flex-1 bg-background" testID="app-shell" style={{ flexDirection: "column" }}>
      <TopBar />
      <View class="flex-1 flex-row">
        <DropZone target="viewport" testID="dropzone" onDrop={addDroppedToActive}>
          <If when={activeDoc()} else={<EmptyState />}>
            {() => <Viewport doc={requireDoc} />}
          </If>
        </DropZone>
        <If when={activeDoc()}>
          {() => <Sidebar doc={requireDoc} />}
        </If>
      </View>
      <StatusBar />
    </View>
  );
}

/** The active document, for components that only render while one exists. */
function requireDoc() {
  return activeDoc()!;
}

mount(App);