import { MeshNative } from "mesh-native";
import { Clipboard, Image, Overlay, Scroll, signal, Text, View, type ViewRef } from "nsh";
import {
  DescriptionDetails,
  DescriptionItem,
  DescriptionList,
  DescriptionTerm,
  ThemeScope,
} from "nsh-ui";
import copyIcon from "../icons/copy.svg";
import folderIcon from "../icons/folder_open.svg";
import infoIcon from "../icons/info.svg";
import resizeIcon from "../icons/resize.svg";
import { objectBounds } from "../render";
import { palette } from "../palette";
import { triCount, vertexCount } from "../mesh";
import type { SceneObject } from "../scene";
import { IconButton } from "./IconButton";

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const unit = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** unit).toFixed(2)} ${["B", "KiB", "MiB", "GiB"][unit]}`;
}

function dimensions(obj: SceneObject) {
  const size = objectBounds(obj.mesh.positions).size;
  const unit = /\.3mf$/i.test(obj.path) ? "mm" : "model units";
  return size.map((n) => Number(n.toPrecision(6))).join(" × ") + " " + unit;
}

function timestamp(ms: number | undefined): string {
  return ms == null ? "Unavailable" : new Date(ms).toLocaleString();
}

function Detail(props: { label: string; value: string }) {
  return (
    <ThemeScope
      tokens={{
        "description-list-term-width": "80px",
      }}
    >
      <DescriptionItem>
        <DescriptionTerm>{props.label}</DescriptionTerm>
        <DescriptionDetails>{props.value}</DescriptionDetails>
      </DescriptionItem>
    </ThemeScope>
  );
}

export function ObjectInfo(props: { obj: () => SceneObject }) {
  const obj = props.obj;
  const open = signal(false);
  const feedback = signal("");

  async function copyPath() {
    const result = await Clipboard.writeText(obj().path).catch(() => "failed");
    feedback.set(result === "failed" ? "Copy failed" : "Path copied");
  }

  async function openFolder() {
    feedback.set("");
    try {
      await MeshNative.openContainingFolder(obj().path);
    } catch (error) {
      console.warn("Cannot open containing folder", error);
      feedback.set("Cannot open folder");
    }
  }

  const file = signal<Record<string, number> | null | undefined>(undefined);
  const size = signal({ width: 300, height: 256 });
  let request = 0;
  const dragging = signal(false);
  let trigger: ViewRef;
  const anchor = signal({ x: 0, y: 0 });
  const room = signal({ width: 0, height: 0 });
  const right = () => Math.min(room().width, Math.max(size().width, anchor().x));
  const bottom = () => Math.min(room().height, Math.max(size().height, anchor().y));
  const left = () => Math.max(0, right() - size().width);
  const top = () => Math.max(0, bottom() - size().height);
  let press = { x: 0, y: 0 };
  let start = size();
  let limit = size();

  async function position() {
    const box = await trigger.measure();
    if (box) anchor.set({ x: box.pagePosition.x, y: box.pagePosition.y + box.bounds.size.height });
  }

  function close() {
    stop();
    open.set(false);
  }

  function begin(x: number, y: number) {
    press = { x, y };
    start = size();
    limit = { width: right(), height: bottom() };
    dragging.set(true);
  }

  function resize(x: number, y: number) {
    if (!dragging()) return;
    const width = Math.max(300, Math.min(limit.width, Math.round(start.width + press.x - x)));
    const height = Math.max(256, Math.min(limit.height, Math.round(start.height + press.y - y)));
    if (width !== size().width || height !== size().height) size.set({ width, height });
  }

  function stop() {
    dragging.set(false);
  }

  function finish(x: number, y: number) {
    resize(x, y);
    stop();
  }

  async function loadDetails() {
    const id = ++request;
    file.set(undefined);
    const result = await MeshNative.fileInfo(obj().path).catch(() => null);
    if (id === request) file.set(result);
  }

  return (
    <View
      ref={(node) => {
        trigger = node;
      }}
    >
      <IconButton
        label={`Information about ${obj().name}`}
        testID={`object-info-${obj().id}`}
        icon={infoIcon}
        onPress={async () => {
          if (open()) return close();
          await position();
          feedback.set("");
          open.set(true);
          void loadDetails();
        }}
      />
      <If when={open()}>
        <Overlay
          class="absolute inset-0"
          style={{ pointerEvents: "box-none" }}
          onCancel={close}
          onLayout={({ bounds }) => {
            room.set(bounds.size);
            void position();
          }}
        >
          <View class="absolute inset-0" onPressDown={close} />
          <View
            testID={`object-info-popup-${obj().id}`}
            class="absolute flex-col rounded-(--radius) bg-popover border border-border shadow-lg"
            style={{
              left: left(),
              top: top(),
              width: Math.min(size().width, room().width),
              height: Math.min(size().height, room().height),
            }}
          >
            <View class="flex-row items-center gap-1">
              <View class="size-8 items-center justify-center" style={{ pointerEvents: "none" }}>
                <Image
                  src={resizeIcon}
                  style={{ width: 16, height: 16, tintColor: palette().text }}
                />
              </View>
              <Text class="text-sm font-semibold text-foreground">Object information</Text>
            </View>
            <Scroll class="flex-1" style={{ minHeight: 0 }}>
              <View class="flex-col gap-2 px-3 pb-3">
                <DescriptionList size="xs">
                  <Detail label="File name" value={obj().name} />
                  <Detail label="Triangles" value={triCount(obj().mesh).toLocaleString()} />
                  <Detail label="Vertices" value={vertexCount(obj().mesh).toLocaleString()} />
                  <Detail label="X × Y × Z" value={dimensions(obj())} />
                </DescriptionList>
                <If
                  when={file()}
                  else={
                    <Text class="text-xs text-muted-foreground">
                      {file() === null ? "File details unavailable" : "Loading file details…"}
                    </Text>
                  }
                >
                  {(stats) => (
                    <DescriptionList size="xs">
                      <Detail label="File size" value={fileSize(stats().size)} />
                      <Detail label="Created" value={timestamp(stats().created)} />
                      <Detail label="Modified" value={timestamp(stats().modified)} />
                    </DescriptionList>
                  )}
                </If>
                <DescriptionList size="xs">
                  <Detail label="File path" value={obj().path} />
                </DescriptionList>
              </View>
            </Scroll>
            <View class="flex-row items-center gap-1 border-t border-border px-2 py-1">
              <Text class="flex-1 text-xs text-muted-foreground">{feedback()}</Text>
              <IconButton
                label="Copy path"
                icon={copyIcon}
                testID={`copy-path-${obj().id}`}
                onPress={copyPath}
              />
              <IconButton
                label="Open containing folder"
                icon={folderIcon}
                testID={`open-folder-${obj().id}`}
                onPress={openFolder}
              />
            </View>
          </View>
          {/* The same window-level target owns the press, movement and release.
              Expand its hit area across the window until release. */}
          <View
            testID={`object-info-resize-${obj().id}`}
            accessibilityLabel="Resize object information"
            class="absolute"
            style={{
              cursor: "nwse-resize",
              left: dragging() ? 0 : left(),
              top: dragging() ? 0 : top(),
              width: dragging() ? room().width : 34,
              height: dragging() ? room().height : 34,
            }}
            onTouchStart={({ pageX, pageY }) => begin(pageX, pageY)}
            onTouchMove={({ pageX, pageY }) => resize(pageX, pageY)}
            onTouchEnd={({ pageX, pageY }) => finish(pageX, pageY)}
            onTouchCancel={stop}
            onMouseMove={({ pagePosition, pressedButton }) => {
              if (pressedButton === "left") resize(pagePosition.x, pagePosition.y);
            }}
            onMouseUp={({ pagePosition, button }) => {
              if (button === "left") finish(pagePosition.x, pagePosition.y);
            }}
          />
        </Overlay>
      </If>
    </View>
  );
}
