// Tabs accept added meshes; New Tab opens a fresh view. The toolbar also
// holds buttons to open files, add meshes, reset the view and change theme.

import { colorScheme, Text, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { DEFAULT_CAMERA } from "../camera";
import resetIcon from "../icons/reset_view.svg";
import addIcon from "../icons/add.svg";
import darkIcon from "../icons/dark_mode.svg";
import folderIcon from "../icons/folder_open.svg";
import layersIcon from "../icons/layers.svg";
import lightIcon from "../icons/light_mode.svg";
import { tabLook } from "../palette";
import {
  activeDoc,
  activeId,
  addPickedToActive,
  addDroppedToDoc,
  closeDoc,
  docs,
  newEmptyDoc,
  openDroppedAsTabs,
  openPicked,
  selectDoc,
  toggleTheme,
} from "../state";
import { DropZone, NewTabDropHint, fileDropHandlers, TabDropHint } from "./DropZone";
import { RecentsMenu } from "./RecentsMenu";
import { IconButton } from "./IconButton";

export function TopBar() {
  return (
    <View class="flex-row items-center gap-2 border-b border-foreground/10 px-2 py-1">
      <DropZone target="tabs" testID="tabstrip" onDrop={openDroppedAsTabs}>
        <View class="flex-1 flex-row items-center gap-x-1" style={{ minWidth: 0 }}>
          <Tabs
            class="flex-row gap-x-1"
            style={{ overflow: "hidden", minWidth: 0, flexShrink: 1 }}
            accessibilityLabel="Open meshes"
            orientation="horizontal"
          >
            <Each of={docs()} key={(item) => item.id}>
              {(item) => {
                const doc = item();
                return (
                  <Tab
                    {...fileDropHandlers(`tab:${doc.id}`, (event) => addDroppedToDoc(doc.id, event))}
                    selected={doc.id === activeId()}
                    onPress={() => selectDoc(doc.id)}
                    accessibilityLabel={doc.name}
                    class={tabLook(doc.id === activeId())}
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
                        {doc.name}
                      </Text>
                      <View
                        role="button"
                        onPress={() => closeDoc(doc.id)}
                        accessibilityLabel={`Close ${doc.name}`}
                        class="rounded-(--radius) px-1 hover:bg-foreground/10"
                        style={{ flexShrink: 0 }}
                      >
                        <Text class="text-sm text-muted-foreground">×</Text>
                      </View>
                    </View>
                    <TabDropHint id={doc.id} />
                  </Tab>
                );
              }}
            </Each>
          </Tabs>
          <NewTabDropHint />
          <View class="flex-1" />
        </View>
      </DropZone>
      <IconButton label="New empty tab" icon={addIcon} onPress={newEmptyDoc} />
      <IconButton
        label="Open a mesh file"
        icon={folderIcon}
        onPress={() => void openPicked()}
      />
      <RecentsMenu />
      <IconButton
        label="Add meshes to the current view"
        icon={layersIcon}
        onPress={() => void addPickedToActive()}
        testID="add-to-view"
      />
      <If when={activeDoc()}>
        <IconButton
          label="Reset view"
          icon={resetIcon}
          onPress={() => activeDoc()?.camera.set({ ...DEFAULT_CAMERA })}
          testID="reset-view"
        />
      </If>
      <IconButton
        label={
          colorScheme() === "dark"
            ? "Switch to light mode"
            : "Switch to dark mode"
        }
        icon={colorScheme() === "dark" ? lightIcon : darkIcon}
        onPress={toggleTheme}
        testID="theme-toggle"
      />
    </View>
  );
}
