import { Image, signal, Text, View } from "nsh";
import { ResizablePanel, ResizablePanelGroup, Tooltip } from "nsh/base";
import collapseIcon from "../icons/collapse.svg";
import expandIcon from "../icons/expand.svg";
import { palette, tooltipLook } from "../palette";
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
  const sidebarWidth = signal(288);
  const collapsed = signal(false);
  const label = () => (collapsed() ? "Show sidebar" : "Hide sidebar");
  const tip = tooltipLook();
  return (
    <View class="flex-1 flex-col bg-background" testID="app-shell">
      <TopBar {...props} />
      <ResizablePanelGroup
        class="flex-1"
        handleAccessibilityLabel="Resize sidebar"
        handleClass="w-[3px] bg-foreground/20 group-hover:bg-primary group-active:bg-primary group-focus-visible:bg-primary"
      >
        <ResizablePanel minSize={240}>
          <DropZone
            win={win}
            target="viewport"
            testID="dropzone"
            onDrop={(event) => win.files.dropInto(event.uris, win.active)}
          >
            <If when={win.active} else={<EmptyState />}>
              {(doc) => <Viewport doc={doc} onReload={() => win.files.reload(doc())} />}
            </If>
          </DropZone>
          <If when={win.active}>
            <View
              role="button"
              testID="toggle-sidebar"
              accessibilityLabel={label()}
              tooltip={
                <Tooltip class={tip.bubble}>
                  <Text class={tip.label}>{label()}</Text>
                </Tooltip>
              }
              class="absolute right-0 items-center justify-center rounded-l-lg border border-border bg-background hover:bg-muted"
              style={{ top: "50%", marginTop: -24, width: 20, height: 48, cursor: "pointer" }}
              onPress={() => collapsed.set(!collapsed())}
            >
              <Image
                src={collapsed() ? expandIcon : collapseIcon}
                style={{ width: 18, height: 18, tintColor: palette().text }}
              />
            </View>
          </If>
        </ResizablePanel>
        <ResizablePanel
          fixed
          visible={!!win.active && !collapsed()}
          size={sidebarWidth()}
          minSize={288}
          onResize={({ size }) => sidebarWidth.set(size)}
        >
          <If when={win.active}>{(doc) => <Sidebar doc={doc} />}</If>
        </ResizablePanel>
      </ResizablePanelGroup>
      <StatusBar win={win} />
    </View>
  );
}
