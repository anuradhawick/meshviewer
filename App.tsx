// Mesh Viewer — a simple multi-tab viewer for common mesh formats (OBJ, STL, PLY, GLB, OFF).

import { mount, View } from "nsh";
import { EmptyState } from "./src/components/EmptyState";
import { Sidebar } from "./src/components/Sidebar";
import { StatusBar } from "./src/components/StatusBar";
import { TopBar } from "./src/components/TopBar";
import { Viewport } from "./src/components/Viewport";
import { activeDoc, addDroppedToActive, docs, dragging, initTheme, newEmptyDoc } from "./src/state";

function App() {
  initTheme();
  // The home page is an empty tab: a drop target and a clean starting point.
  // It is created once per mount, before the first draw.
  if (docs().length === 0) newEmptyDoc();

  return (
    <View
      class={dragging() ? "flex-1 bg-foreground/10" : "flex-1 bg-background"}
      testID="dropzone"
      style={{ flexDirection: "column" }}
      onFileDrop={addDroppedToActive}
      onFileDragEnter={() => dragging.set(true)}
      onFileDragLeave={() => dragging.set(false)}
    >
      <TopBar />
      <If when={activeDoc()} else={<EmptyState />}>
        {() => (
          <View class="flex-1 flex-row">
            <Viewport doc={requireDoc} />
            <Sidebar doc={requireDoc} />
          </View>
        )}
      </If>
      <StatusBar />
    </View>
  );
}

/** The active document, for components that only render while one exists. */
function requireDoc() {
  return activeDoc()!;
}

mount(App);