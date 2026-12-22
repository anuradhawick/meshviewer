// Mesh Viewer — a simple multi-tab viewer for common mesh formats (OBJ, STL, PLY, GLB, OFF).

import { mount, Text, View } from "nsh";
import { Sidebar, StatusBar, TopBar, Viewport } from "./src/ui";
import { activeDoc, docs, dragging, initTheme, newEmptyDoc, addDroppedToActive } from "./src/state";
import { MESH_EXTENSIONS } from "./src/mesh";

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

function EmptyState() {
  return (
    <View class="flex-1 items-center justify-center gap-2 p-6">
      <Text class="text-lg text-foreground">Drop mesh files here to add them to the view</Text>
      <Text class="text-sm text-muted-foreground">Supported: {MESH_EXTENSIONS.join(", ").toUpperCase()} — or use “Open…” above</Text>
    </View>
  );
}

mount(App);