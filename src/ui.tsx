// UI components: tab bar, 3D viewport, side panel and small controls.

import { type CanvasRenderingContext2D, Canvas, Image, type ImageAsset, Text, View, colorScheme } from "nsh";
import { ColorField, ColorPicker, ColorSlider, ColorSwatch, Switch, Tab, Tabs, Tooltip } from "nsh/base";
import addIcon from "./icons/add.svg";
import darkIcon from "./icons/dark_mode.svg";
import folderIcon from "./icons/folder_open.svg";
import layersIcon from "./icons/layers.svg";
import lightIcon from "./icons/light_mode.svg";
import {
  type ColourMode,
  type DisplayMode,
  type Lighting,
  type ViewFlags,
  renderScene,
  renderGizmo,
} from "./render";
import { triCount } from "./mesh";
import { type SceneObject } from "./scene";
import { type Camera, DEFAULT_CAMERA } from "./camera";
import {
  type TabDoc,
  activeDoc,
  activeId,
  addPickedToActive,
  closeDoc,
  docs,
  dragging,
  newEmptyDoc,
  openDroppedAsTabs,
  openPicked,
  selectDoc,
  setObjectColor,
  statusMsg,
  toggleTheme,
} from "./state";
import { btnLook, chipLook, iconBtnLook, palette, rowLook, switchLook, tabLook, tooltipLook } from "./palette";

// ---------------------------------------------------------------- small controls

/** A row of small mutually exclusive choices. */
export function Segmented<T extends string>(props: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  return (
    <View class="flex-row gap-1">
      {props.options.map((opt) => {
        const on = opt === props.value;
        return (
          <View
            role="button"
            onPress={() => props.onChange(opt)}
            class={chipLook(on)}
          >
            <Text class={on ? "text-xs text-primary-foreground" : "text-xs text-foreground"}>
              {props.labels?.[opt] ?? opt}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** A labelled on/off switch row. */
export function ToggleRow(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const look = switchLook();
  return (
    <View class={rowLook()}>
      <Text class="text-sm text-foreground">{props.label}</Text>
      <Switch
        checked={props.checked}
        onChange={(e) => props.onChange(e.checked)}
        accessibilityLabel={props.label}
        trackClass={look.trackClass}
        thumbClass={look.thumbClass}
      />
    </View>
  );
}

/** A section header in the side panel. */
function Section(props: { title: string }) {
  return <Text class="mt-3 mb-1 text-xs font-semibold text-muted-foreground">{props.title}</Text>;
}

/** A small text button. */
export function Btn(props: { label: string; onPress: () => void }) {
  return (
    <View role="button" onPress={props.onPress} class={btnLook()}>
      <Text class="text-sm text-foreground">{props.label}</Text>
    </View>
  );
}

/** A square icon button: the icon tinted with the theme's foreground; its label is the tooltip and the screen-reader name. */
export function IconButton(props: { label: string; icon: ImageAsset; onPress: () => void; testID?: string }) {
  const tip = tooltipLook();
  return (
    <View
      role="button"
      onPress={props.onPress}
      class={iconBtnLook()}
      testID={props.testID}
      tooltip={
        <Tooltip class={tip.bubble}>
          <Text class={tip.label}>{props.label}</Text>
        </Tooltip>
      }
      accessibilityLabel={props.label}
    >
      <Image src={props.icon} style={{ width: 18, height: 18, tintColor: palette().text }} />
    </View>
  );
}

// ---------------------------------------------------------------- viewport

export function Viewport(props: { doc: () => TabDoc }) {
  // Drag state: the last pointer position, and whether this drag pans (Shift or
  // Alt held at press — the mode is latched for the whole drag, so pressing an
  // extra key mid-drag doesn't flip it).
  let last: { x: number; y: number } | null = null;
  let panning = false;
  // The viewport's size, tracked from the canvas draw: the zoom-to-cursor maths
  // needs it, and the wheel event carries the cursor position but not the box.
  let size = { width: 1, height: 1 };

  const drag = (e: { locationX: number; locationY: number }) => {
    if (!last) {
      last = { x: e.locationX, y: e.locationY };
      return;
    }
    const dx = e.locationX - last.x;
    const dy = e.locationY - last.y;
    last = { x: e.locationX, y: e.locationY };
    if (panning) {
      // Pan follows the pointer: the model moves with the drag, screen-locked.
      props.doc().camera.update((c) => ({ ...c, panX: c.panX + dx, panY: c.panY + dy }));
      return;
    }
    // Orbit: yaw spins the turntable, pitch lifts the camera's elevation above
    // the horizon (Z is up, so the XY plane is the build plate).
    props.doc().camera.update((c) => ({
      ...c,
      yaw: c.yaw + dx * 0.01,
      pitch: Math.max(-1.55, Math.min(1.55, c.pitch + dy * 0.01)),
    }));
  };

  // Wheel zoom stays under the pointer: the point at the cursor keeps its
  // screen position while the scale changes — panX' = panX + (m - centre)(1 - r).
  const zoomAt = (e: { delta: { y: number }; deltaMode: string; position?: { x: number; y: number } }) => {
    const dy = e.deltaMode === "lines" ? e.delta.y * 16 : e.delta.y;
    const mx = e.position?.x ?? size.width / 2;
    const my = e.position?.y ?? size.height / 2;
    props.doc().camera.update((c) => {
      const zoom = Math.max(0.05, Math.min(100, c.zoom * Math.exp(-dy * 0.0015)));
      const ratio = zoom / c.zoom;
      if (ratio === 1) return c;
      return {
        ...c,
        zoom,
        panX: c.panX + (mx - size.width / 2 - c.panX) * (1 - ratio),
        panY: c.panY + (my - size.height / 2 - c.panY) * (1 - ratio),
      };
    });
  };

  const draw = (cx: CanvasRenderingContext2D, s: { width: number; height: number }) => {
    size = s;
    const doc = activeDoc();
    if (doc) renderScene(cx, s.width, s.height, doc.objects, doc.camera(), doc.flags(), palette());
  };

  const drawGizmo = (cx: CanvasRenderingContext2D, s: { width: number; height: number }) => {
    renderGizmo(cx, s.width, s.height, props.doc().camera(), palette());
  };

  return (
    <View
      class="flex-1"
      testID="viewport"
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        last = { x: e.locationX, y: e.locationY };
        panning = !!(e.modifiers?.shift || e.modifiers?.alt);
      }}
      onResponderMove={drag}
      onResponderRelease={() => { last = null; }}
      onResponderTerminationRequest={() => false}
      onWheel={zoomAt}
    >
      <Canvas draw={draw} style={{ flex: 1 }} />
      <View
        style={{ position: "absolute", top: 8, right: 8, width: 96, height: 96 }}
        role="button"
        onPress={() => props.doc().camera.set({ ...DEFAULT_CAMERA })}
        accessibilityLabel="Orientation cube — click to reset the view"
      >
        <Canvas draw={drawGizmo} style={{ width: 96, height: 96 }} />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- side panel

export function Sidebar(props: { doc: () => TabDoc }) {
  const doc = props.doc; // an accessor: read it inside JSX so bindings follow tab switches

  const setFlag = <K extends keyof ViewFlags>(key: K, value: ViewFlags[K]) =>
    doc().flags.update((f) => ({ ...f, [key]: value }));

  const objects = doc().objects;
  const verts = objects.reduce((s, o) => s + o.mesh.positions.length / 3, 0);
  const tris = objects.reduce((s, o) => s + triCount(o.mesh), 0);

  return (
    <View class="w-64 border-l border-foreground/10 p-3" style={{ flexDirection: "column" }}>
      <Text class="text-sm font-semibold text-foreground">{doc().name}</Text>
      <Text class="text-xs text-muted-foreground">
        {verts.toLocaleString()} vertices · {tris.toLocaleString()} triangles
      </Text>

      <Section title="Lighting" />
      <Segmented<Lighting>
        options={["flat", "lambert", "twoside"]}
        value={doc().flags().lighting}
        onChange={(v) => setFlag("lighting", v)}
        labels={{ flat: "Flat", lambert: "Lambert", twoside: "Two-sided" }}
      />

      <Section title="Colouring" />
      <Segmented<ColourMode>
        options={doc().objects.some((o) => o.mesh.colors) ? ["solid", "normal", "vertex"] : ["solid", "normal"]}
        value={doc().flags().colour}
        onChange={(v) => setFlag("colour", v)}
        labels={{ solid: "Solid", normal: "By normal", vertex: "Vertex colours" }}
      />

      <Section title="Display" />
      <Segmented<DisplayMode>
        options={["solid", "wire", "both"]}
        value={doc().flags().display}
        onChange={(v) => setFlag("display", v)}
        labels={{ solid: "Solid", wire: "Wire", both: "Solid + wire" }}
      />

      <Section title="Scene" />
      <ToggleRow label="Axis lines (RGB)" checked={doc().flags().axes} onChange={(v) => setFlag("axes", v)} />
      <ToggleRow label="XY plane" checked={doc().flags().plane} onChange={(v) => setFlag("plane", v)} />
      <ToggleRow label="Backface culling" checked={doc().flags().cull} onChange={(v) => setFlag("cull", v)} />

      {objects.length > 0 && (
        <>
          <Section title={`Objects (${objects.length})`} />
          {objects.map((o) => (
            <ObjectRow obj={o} onColor={(c) => setObjectColor(doc().id, o.id, c)} />
          ))}
        </>
      )}

      <View class="flex-row gap-2 pt-3">
        <Btn label="Reset view" onPress={() => doc().camera.set({ ...DEFAULT_CAMERA })} />
      </View>
    </View>
  );
}

/**
 * One object in the view's list: its name and triangle count, and the way to
 * pick its colour — a `ColorPicker` wrapping a hue slider and a hex field,
 * its swatch previewing the colour on the first line.
 */
function ObjectRow(props: { obj: SceneObject; onColor: (color: string) => void }) {
  const o = props.obj;
  return (
    <View class="py-1">
      <ColorPicker
        value={o.color}
        onChange={(e) => props.onColor(e.value)}
        class="flex-col gap-2"
        style={{ minWidth: 0 }}
      >
        <View class="flex-row items-center gap-2">
          <ColorSwatch class="size-4 rounded-(--radius)" />
          <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis", minWidth: 0 }}>{o.name}</Text>
          <Text class="text-xs text-muted-foreground">{triCount(o.mesh).toLocaleString()} tris</Text>
        </View>
        <View class="flex-row items-center gap-2">
          <ColorSlider
            colorSpace="hsb"
            channel="hue"
            fillThumb
            class="h-6 flex-1 px-2"
            trackClass="h-2 rounded-full"
            thumbClass="size-4 rounded-full border-2 border-background shadow-sm"
            accessibilityLabel={`${o.name} hue`}
          />
          <ColorField
            class="w-24 border border-foreground/20 rounded-(--radius) px-1 py-0.5 text-xs text-foreground"
            accessibilityLabel={`${o.name} hex`}
          />
        </View>
      </ColorPicker>
    </View>
  );
}

// ---------------------------------------------------------------- top bar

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
                    <Text class="text-sm text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis", flexShrink: 1, minWidth: 30 }}>{doc.name}</Text>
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

// ---------------------------------------------------------------- status line

export function StatusBar() {
  // statusMsg() must be read inside the JSX: a component body runs once, so a
  // body-level const would snapshot the initial "" and never update. Read this
  // way the message renders on both headless and the real GTK target (verified
  // 2026-12-21). Note: setStatus auto-clears 6 s after the last message.
  return (
    <View class="border-t border-foreground/10 px-3 py-0.5" style={{ minHeight: 22 }}>
      <Text class="text-xs text-foreground">{statusMsg()}</Text>
    </View>
  );
}