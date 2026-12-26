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
import type { ShellProps } from "./Shell";
import {
  DropZone,
  NewTabDropHint,
  fileDropHandlers,
  TabDropHint,
} from "./DropZone";
import { RecentsMenu } from "./RecentsMenu";
import { IconButton } from "./IconButton";

export function TopBar(props: ShellProps) {
  const { win, preferences } = props;
  const totalTabs = computed(() => win.tabs.length);
  const tip = tooltipLook();

  return (
    <View class="flex-row items-center gap-2 border-b border-foreground/10 px-2 py-1">
      <DropZone
        drag={win.drag}
        target="tabs"
        testID="tabstrip"
        onDrop={(event) =>
          win.files.drop(event.uris)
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
              <Each of={win.tabs} key={(item) => item.id}>
                {(item, index) => {
                  const doc = item;
                  const menu = menuItemLook();
                  return (
                    <ContextMenu
                      popupClass={menu.popup}
                      trigger={
                        <Tab
                          {...fileDropHandlers(win.drag, `tab:${doc().id}`, (event) =>
                            win.files.dropInto(event.uris, doc()),
                          )}
                          testID={`tab-${doc().id}`}
                          selected={doc() === win.active}
                          onPress={() => win.select(doc())}
                          accessibilityLabel={doc().name}
                          class={tabLook(doc() === win.active)}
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
                                <Text class={tip.label}>{doc().name}</Text>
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
                              {doc().name}
                            </Text>
                            <View>
                              <IconButton
                                label="Close"
                                icon={closeIcon}
                                onPress={() => win.close(doc())}
                              />
                            </View>
                          </View>
                          <TabDropHint id={doc().id} drag={win.drag} />
                        </Tab>
                      }
                    >
                      <MenuItem
                        class={menu.row}
                        testID={`tab-context-new-window-${doc().id}`}
                        onSelect={() => props.move(doc())}
                      >
                        <Text class="text-sm text-popover-foreground">
                          Open in New Window
                        </Text>
                      </MenuItem>
                      <MenuItem
                        class={menu.row}
                        testID={`tab-context-close-${doc().id}`}
                        onSelect={() => win.close(doc())}
                      >
                        <Text class="text-sm text-popover-foreground">
                          Close tab
                        </Text>
                      </MenuItem>
                      <If when={index() > 0}>
                        <MenuItem
                          class={menu.row}
                          testID={`tab-context-close-left-${doc().id}`}
                          onSelect={() => win.closeLeft(doc())}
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
                          onSelect={() => win.closeRight(doc())}
                        >
                          <Text class="text-sm text-popover-foreground">
                            Close tabs to the right
                          </Text>
                        </MenuItem>
                      </If>
                      <MenuItem
                        class={menu.row}
                        testID={`tab-context-all-${doc().id}`}
                        onSelect={() => win.closeAll()}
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
          <NewTabDropHint drag={win.drag} />
          <View class="flex-1" />
        </View>
      </DropZone>
      <IconButton
        label="New empty tab"
        icon={addIcon}
        onPress={() => win.create()}
      />
      <IconButton
        label="Open a mesh file"
        icon={folderIcon}
        onPress={() => void win.files.pick()}
      />
      <RecentsMenu win={win} preferences={preferences} />
      <IconButton
        label="Add meshes to the current view"
        icon={layersIcon}
        onPress={() => void win.files.pickInto(win.active)}
        testID="add-to-view"
      />
      <If when={win.active}>
        <IconButton
          label="Reset view"
          icon={resetIcon}
          onPress={() => win.active?.resetView()}
          testID="reset-view"
        />
      </If>
      <IconButton
        label={
          preferences.theme === "dark"
            ? "Switch to light mode"
            : "Switch to dark mode"
        }
        icon={preferences.theme === "dark" ? lightIcon : darkIcon}
        onPress={() => void preferences.toggleTheme(win.status.show)}
        testID="theme-toggle"
      />
    </View>
  );
}