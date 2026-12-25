// Tabs accept added meshes; New Tab opens a fresh view. The toolbar also
// holds buttons to open files, add meshes, reset the view and change theme.
// Every window renders its own TopBar, scoped to the documents it owns.

import { computed, Scroll, Text, View } from "nsh";
import { ContextMenu, MenuItem, Tab, Tabs, Tooltip } from "nsh/base";
import resetIcon from "../icons/reset_view.svg";
import addIcon from "../icons/add.svg";
import closeIcon from "../icons/close.svg";
import darkIcon from "../icons/dark_mode.svg";
import folderIcon from "../icons/folder_open.svg";
import layersIcon from "../icons/layers.svg";
import lightIcon from "../icons/light_mode.svg";
import { menuItemLook, tabLook, tooltipLook } from "../palette";
import { appState } from "../state";
import { openInNewWindow } from "../state/windows";
import {
  DropZone,
  NewTabDropHint,
  fileDropHandlers,
  TabDropHint,
} from "./DropZone";
import { RecentsMenu } from "./RecentsMenu";
import { IconButton } from "./IconButton";

export function TopBar(props: { winId: string }) {
  const winId = props.winId;
  // This window's tabs: the documents it owns, and its selection.
  const docs = computed(() =>
    appState.tabs.items().filter((doc) => doc.owner() === winId),
  );
  const totalTabs = computed(() => docs().length);
  const activeId = appState.tabs.activeOf(winId);
  const active = computed(() => docs().find((doc) => doc.id === activeId()) ?? null);
  const tip = tooltipLook();

  return (
    <View class="flex-row items-center gap-2 border-b border-foreground/10 px-2 py-1">
      <DropZone
        winId={winId}
        target="tabs"
        testID="tabstrip"
        onDrop={(event) =>
          appState.files.drop(event.uris, { kind: "new-tabs", owner: winId })
        }
      >
        <View
          class="flex-1 flex-row items-center gap-x-1"
          style={{ minWidth: 0, minHeight: 28 }}
        >
          {/* The strip scrolls once the tabs overflow it; each tab keeps its
              own width. The New Tab drop hint sits outside the scroller, so
              it stays visible while the tabs scroll under it. */}
          <Scroll horizontal style={{ minWidth: 0, flexShrink: 1 }}>
            <Tabs
              class="flex-row gap-x-1"
              style={{ flexShrink: 0 }}
              accessibilityLabel="Open meshes"
              orientation="horizontal"
            >
              <Each of={docs()} key={(item) => item.id}>
                {(item, index) => {
                  const doc = item;
                  const menu = menuItemLook();
                  return (
                    <ContextMenu
                      popupClass={menu.popup}
                      trigger={
                        <Tab
                          {...fileDropHandlers(winId, `tab:${doc().id}`, (event) =>
                            appState.files.drop(event.uris, {
                              kind: "tab",
                              id: doc().id,
                              owner: winId,
                            }),
                          )}
                          testID={`tab-${doc().id}`}
                          selected={doc().id === activeId()}
                          onPress={() => appState.tabs.select(winId, doc().id)}
                          accessibilityLabel={doc().name()}
                          class={tabLook(doc().id === activeId())}
                          style={{
                            position: "relative",
                            flexShrink: 0,
                            minWidth: 100,
                          }}
                        >
                          <View
                            class="flex-row items-center justify-between pl-2"
                            style={{
                              minWidth: 0,
                              flexShrink: 1,
                              maxWidth: 180,
                            }}
                            tooltip={
                              <Tooltip class={tip.bubble}>
                                <Text class={tip.label}>{doc().name()}</Text>
                              </Tooltip>
                            }
                          >
                            <Text
                              class="text-sm text-foreground"
                              style={{
                                numberOfLines: 1,
                                textOverflow: "ellipsis",
                                flexShrink: 1,
                                minWidth: 30,
                              }}
                            >
                              {doc().name()}
                            </Text>
                            <View>
                              <IconButton
                                label="Close"
                                icon={closeIcon}
                                onPress={() => appState.tabs.close(doc().id)}
                              />
                            </View>
                          </View>
                          <TabDropHint id={doc().id} winId={winId} />
                        </Tab>
                      }
                    >
                      <MenuItem
                        class={menu.row}
                        testID={`tab-context-new-window-${doc().id}`}
                        onSelect={() => openInNewWindow(doc().id)}
                      >
                        <Text class="text-sm text-popover-foreground">
                          Open in New Window
                        </Text>
                      </MenuItem>
                      <MenuItem
                        class={menu.row}
                        testID={`tab-context-close-${doc().id}`}
                        onSelect={() => appState.tabs.close(doc().id)}
                      >
                        <Text class="text-sm text-popover-foreground">
                          Close tab
                        </Text>
                      </MenuItem>
                      <If when={index() > 0}>
                        <MenuItem
                          class={menu.row}
                          testID={`tab-context-close-left-${doc().id}`}
                          onSelect={() => appState.tabs.closeLeft(doc().id)}
                        >
                          <Text class="text-sm text-popover-foreground">
                            Close tabs to the left
                          </Text>
                        </MenuItem>
                      </If>
                      <If when={index() < totalTabs() - 1}>
                        <MenuItem
                          class={menu.row}
                          testID={`tab-context-close-right-${doc().id}`}
                          onSelect={() => appState.tabs.closeRight(doc().id)}
                        >
                          <Text class="text-sm text-popover-foreground">
                            Close tabs to the right
                          </Text>
                        </MenuItem>
                      </If>
                      <MenuItem
                        class={menu.row}
                        testID={`tab-context-all-${doc().id}`}
                        onSelect={() => appState.tabs.closeAll(winId)}
                      >
                        <Text class="text-sm text-popover-foreground">
                          Close all tabs
                        </Text>
                      </MenuItem>
                    </ContextMenu>
                  );
                }}
              </Each>
            </Tabs>
          </Scroll>
          <NewTabDropHint winId={winId} />
          <View class="flex-1" />
        </View>
      </DropZone>
      <IconButton
        label="New empty tab"
        icon={addIcon}
        onPress={() => appState.tabs.create([], winId)}
      />
      <IconButton
        label="Open a mesh file"
        icon={folderIcon}
        onPress={() => void appState.files.pick({ kind: "new-tabs", owner: winId })}
      />
      <RecentsMenu winId={winId} />
      <IconButton
        label="Add meshes to the current view"
        icon={layersIcon}
        onPress={() =>
          void appState.files.pick({
            kind: "tab",
            id: activeId(),
            owner: winId,
          })
        }
        testID="add-to-view"
      />
      <If when={active()}>
        <IconButton
          label="Reset view"
          icon={resetIcon}
          onPress={() => active()?.resetView()}
          testID="reset-view"
        />
      </If>
      <IconButton
        label={
          appState.preferences.theme() === "dark"
            ? "Switch to light mode"
            : "Switch to dark mode"
        }
        icon={appState.preferences.theme() === "dark" ? lightIcon : darkIcon}
        onPress={appState.preferences.toggleTheme}
        testID="theme-toggle"
      />
    </View>
  );
}