// The two file destinations share drag feedback, but own their drop handlers.
// The overlay never takes pointer input or changes the size of its content.
import { Text, View, type JSX } from "nsh";
import { dropZoneLook, tabDropLook } from "../palette";

import { appState, type DropTarget } from "../state";

type DropHandler = (event: { uris: string[] }) => Promise<void>;

export function fileDropHandlers(winId: string, target: DropTarget, onDrop: DropHandler) {
  return {
    onFileDragEnter: () => appState.ui.drag.enter(winId, target),
    onFileDragLeave: () => appState.ui.drag.leave(winId, target),
    onFileDrop: (event: { uris: string[] }) => {
      appState.ui.drag.clear(winId);
      void onDrop(event);
    },
  };
}

/** Paint feedback in a child-free layer, independent of the tab's content. */
function TabDropOutline(props: { active: boolean; testID: string }) {
  return (
    <View
      testID={props.testID}
      class={tabDropLook(props.active).frame}
      style={{
        position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
        pointerEvents: "none",
        boxShadow: tabDropLook(props.active).glow,
      }}
    />
  );
}

export function TabDropHint(props: { id: string; winId: string }) {
  return (
    <If when={appState.ui.drag.target(props.winId) === `tab:${props.id}`}>
      <TabDropOutline active={true} testID={`drop-hint-tab-${props.id}`} />
    </If>
  );
}

export function DropZone(props: {
  winId: string;
  target: DropTarget;
  testID: string;
  onDrop: DropHandler;
  children?: JSX.Element;
}) {
  return (
    <View
      class="flex-1"
      style={{ position: "relative", minWidth: 0 }}
      testID={props.testID}
      {...fileDropHandlers(props.winId, props.target, props.onDrop)}
    >
      {props.children}
      <If when={props.target === "viewport" && appState.ui.drag.active(props.winId)}>
        <View
          testID={`drop-hint-${props.target}`}
          class={dropZoneLook(appState.ui.drag.target(props.winId) === props.target).frame}
          style={{
            pointerEvents: "none",
            position: "absolute",
            top: 8,
            right: 8,
            bottom: 8,
            left: 8,
            boxShadow: dropZoneLook(appState.ui.drag.target(props.winId) === props.target).glow,
          }}
        >
          <View class="rounded-(--radius) bg-background px-5 py-3 gap-1 items-center">
            <Text class="text-lg font-semibold text-primary">Drag to viewport</Text>
            <Text class="text-xs text-muted-foreground">Add meshes to this view</Text>
          </View>
        </View>
      </If>
    </View>
  );
}


/** A temporary destination beside the real tabs; it never creates a document. */
export function NewTabDropHint(props: { winId: string }) {
  return (
    <If when={appState.ui.drag.active(props.winId)}>
      <View
        testID="drop-hint-tabs"
        accessibilityLabel="Drop files to open new tabs"
        class="flex-row items-center gap-2 px-3 rounded-(--radius) bg-background"
        style={{
          position: "relative",
          height: 28,
          flexShrink: 0,
          pointerEvents: "none",
        }}
      >
        <Text class="text-sm text-primary">+</Text>
        <Text class="text-sm font-semibold text-primary">New Tab</Text>
        <TabDropOutline active={appState.ui.drag.target(props.winId) === "tabs"} testID="drop-outline-new-tab" />
      </View>
    </If>
  );
}
