import { signal, View } from "nsh";
import { ResizablePanel, ResizablePanelGroup } from "nsh/base";
import type { DocumentState } from "../state/document";
import type { WindowState } from "../state/window";
import { DropZone } from "./DropZone";
import { EmptyState } from "./EmptyState";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";
import { Viewport } from "./Viewport";

export interface ShellProps {
  win: WindowState;
  move(doc: DocumentState): void;
}

export function Shell(props: ShellProps) {
  const win = props.win;
  const sidebarWidth = signal(256);
  return (
    <View class="flex-1 flex-col bg-background" testID="app-shell">
      <TopBar {...props} />
      <ResizablePanelGroup
        class="flex-1"
        handleAccessibilityLabel="Resize sidebar"
        handleClass="bg-foreground/10 group-hover:bg-primary group-active:bg-primary group-focus-visible:bg-primary"
      >
        <ResizablePanel minSize={240}>
          <DropZone
            win={win}
            target="viewport"
            testID="dropzone"
            onDrop={(event) => win.files.dropInto(event.uris, win.active)}
          >
            <If when={win.active} else={<EmptyState />}>
              {(doc) => <Viewport doc={doc} />}
            </If>
          </DropZone>
        </ResizablePanel>
        <ResizablePanel
          fixed
          visible={!!win.active}
          size={sidebarWidth()}
          minSize={224}
          onResize={({ size }) => sidebarWidth.set(size)}
        >
          <If when={win.active}>{(doc) => <Sidebar doc={doc} />}</If>
        </ResizablePanel>
      </ResizablePanelGroup>
      <StatusBar win={win} />
    </View>
  );
}
