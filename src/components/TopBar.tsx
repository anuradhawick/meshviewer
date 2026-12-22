// The top bar: the tab strip (drops on it open tabs, deduped by path) and the
// app's action buttons — a new empty tab, open files, add to the active view,
// the theme toggle.

import { colorScheme, Text, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import addIcon from "../icons/add.svg";
import darkIcon from "../icons/dark_mode.svg";
import folderIcon from "../icons/folder_open.svg";
import layersIcon from "../icons/layers.svg";
import lightIcon from "../icons/light_mode.svg";
import { tabLook } from "../palette";
import {
  activeId,
  addPickedToActive,
  closeDoc,
  docs,
  dragging,
  newEmptyDoc,
  openDroppedAsTabs,
  openPicked,
  selectDoc,
  toggleTheme,
} from "../state";
import { IconButton } from "./IconButton";

export function TopBar() {
  return (
    <View class="flex-row items-center gap-2 border-b border-foreground/10 px-2 py-1">
      <Tabs
        class="flex-row flex-1"
        style={{ overflow: "hidden", minWidth: 0, flexShrink: 1 }}
        accessibilityLabel="Open meshes"
        orientation="horizontal"
        testID="tabstrip"
        onFileDrop={openDroppedAsTabs}
        onFileDragEnter={() => dragging.set(true)}
        onFileDragLeave={() => dragging.set(false)}
      >
        <Each of={docs()} key={(item) => item.id}>
          {(item) => {
            const doc = item();
            return (
              <Tab
                selected={doc.id === activeId()}
                onPress={() => selectDoc(doc.id)}
                accessibilityLabel={doc.name}
                class={tabLook(doc.id === activeId())}
                style={{ flexShrink: 1, minWidth: 0 }}
              >
                <View class="flex-row items-center gap-1 px-2 py-1" style={{ minWidth: 0, flexShrink: 1, maxWidth: 180 }}>
                  <Text
                    class="text-sm text-foreground"
                    style={{ numberOfLines: 1, textOverflow: "ellipsis", flexShrink: 1, minWidth: 30 }}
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
              </Tab>
            );
          }}
        </Each>
      </Tabs>
      <IconButton label="New empty tab" icon={addIcon} onPress={newEmptyDoc} />
      <IconButton label="Open a mesh file" icon={folderIcon} onPress={() => void openPicked()} />
      <IconButton label="Add meshes to the current view" icon={layersIcon} onPress={() => void addPickedToActive()} testID="add-to-view" />
      <IconButton
        label={colorScheme() === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        icon={colorScheme() === "dark" ? lightIcon : darkIcon}
        onPress={toggleTheme}
        testID="theme-toggle"
      />
    </View>
  );
}