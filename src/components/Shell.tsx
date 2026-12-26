import { View } from "nsh";
import type { DocumentState, WindowState } from "../state";
import type { Preferences } from "../state/preferences";
import { DropZone } from "./DropZone";
import { EmptyState } from "./EmptyState";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";
import { Viewport } from "./Viewport";

export interface ShellProps {
  win: WindowState;
  preferences: Preferences;
  move(doc: DocumentState): void;
}

export function Shell(props: ShellProps) {
  const win = props.win;
  return (
    <View class="flex-1 flex-col bg-background" testID="app-shell">
      <TopBar {...props} />
      <View class="flex-1 flex-row">
        <DropZone
          drag={win.drag}
          target="viewport"
          testID="dropzone"
          onDrop={event => win.files.dropInto(event.uris, win.active)}
        >
          <If when={win.active} else={<EmptyState />}>
            {(doc) => <Viewport doc={doc} />}
          </If>
        </DropZone>
        <If when={win.active}>
          {(doc) => <Sidebar doc={doc} />}
        </If>
      </View>
      <StatusBar status={win.status} />
    </View>
  );
}
