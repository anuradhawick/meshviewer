// The viewer shell rendered inside every window: tab strip, viewport, side
// panel and status line — scoped to the documents that window owns. Each
// window renders its own shell; the document list is shared state.

import { computed, View } from "nsh";
import { appState } from "../state";
import { DropZone } from "./DropZone";
import { EmptyState } from "./EmptyState";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";
import { Viewport } from "./Viewport";

export function Shell(props: { winId: string }) {
  const winId = props.winId;
  // This window's selected document, or null while it has none.
  const active = computed(() => {
    const id = appState.tabs.activeOf(winId)();
    return appState.tabs.items().find((doc) => doc.id === id) ?? null;
  });

  return (
    <View class="flex-1 flex-col bg-background" testID="app-shell">
      <TopBar winId={winId} />
      <View class="flex-1 flex-row">
        <DropZone
          winId={winId}
          target="viewport"
          testID="dropzone"
          onDrop={(event) =>
            appState.files.drop(event.uris, {
              kind: "tab",
              id: active()?.id ?? null,
              owner: winId,
            })
          }
        >
          <If when={active()} else={<EmptyState />}>
            {(doc) => <Viewport doc={doc} />}
          </If>
        </DropZone>
        <If when={active()}>
          {(doc) => <Sidebar doc={doc} />}
        </If>
      </View>
      <StatusBar />
    </View>
  );
}