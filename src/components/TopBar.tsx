// Tabs accept added meshes; New Tab opens a fresh view. The toolbar also
// holds buttons to open files, add meshes, reset the view and change theme.

import { Text, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import resetIcon from "../icons/reset_view.svg";
import addIcon from "../icons/add.svg";
import darkIcon from "../icons/dark_mode.svg";
import folderIcon from "../icons/folder_open.svg";
import layersIcon from "../icons/layers.svg";
import lightIcon from "../icons/light_mode.svg";
import { tabLook } from "../palette";
import { appState } from "../state";
import { DropZone, NewTabDropHint, fileDropHandlers, TabDropHint } from "./DropZone";
import { RecentsMenu } from "./RecentsMenu";
import { IconButton } from "./IconButton";

export function TopBar() {
  return (
    <View class="flex-row items-center gap-2 border-b border-foreground/10 px-2 py-1">
      <DropZone target="tabs" testID="tabstrip" onDrop={(event) => appState.files.drop(event.uris, { kind: "new-tabs" })}>
        <View class="flex-1 flex-row items-center gap-x-1" style={{ minWidth: 0 }}>
          <Tabs
            class="flex-row gap-x-1"
            style={{ overflow: "hidden", minWidth: 0, flexShrink: 1 }}
            accessibilityLabel="Open meshes"
            orientation="horizontal"
          >
            <Each of={appState.tabs.items()} key={(item) => item.id}>
              {(item) => {
                const doc = item;
                return (
                  <Tab
                    {...fileDropHandlers(`tab:${doc().id}`, (event) => appState.files.drop(event.uris, { kind: "tab", id: doc().id }))}
                    testID={`tab-${doc().id}`}
                    selected={doc().id === appState.tabs.activeId()}
                    onPress={() => appState.tabs.select(doc().id)}
                    accessibilityLabel={doc().name()}
                    class={tabLook(doc().id === appState.tabs.activeId())}
                    style={{ position: "relative", flexShrink: 1, minWidth: 0 }}
                  >
                    <View
                      class="flex-row items-center gap-1 px-2 py-1"
                      style={{ minWidth: 0, flexShrink: 1, maxWidth: 180 }}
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
                      <View
                        role="button"
                        onPress={() => appState.tabs.close(doc().id)}
                        accessibilityLabel={`Close ${doc().name()}`}
                        class="rounded-(--radius) px-1 hover:bg-foreground/10"
                        style={{ flexShrink: 0 }}
                      >
                        <Text class="text-sm text-muted-foreground">×</Text>
                      </View>
                    </View>
                    <TabDropHint id={doc().id} />
                  </Tab>
                );
              }}
            </Each>
          </Tabs>
          <NewTabDropHint />
          <View class="flex-1" />
        </View>
      </DropZone>
      <IconButton label="New empty tab" icon={addIcon} onPress={() => appState.tabs.create()} />
      <IconButton
        label="Open a mesh file"
        icon={folderIcon}
        onPress={() => void appState.files.pick()}
      />
      <RecentsMenu />
      <IconButton
        label="Add meshes to the current view"
        icon={layersIcon}
        onPress={() => void appState.files.pick({ kind: "tab", id: appState.tabs.activeId() })}
        testID="add-to-view"
      />
      <If when={appState.tabs.active()}>
        <IconButton
          label="Reset view"
          icon={resetIcon}
          onPress={() => appState.tabs.active()?.resetView()}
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
