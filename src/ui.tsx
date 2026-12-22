// UI components: tab bar, 3D viewport, side panel and small controls.

import { type CanvasRenderingContext2D, Canvas, Image, type ImageAsset, Text, View, colorScheme, gpuView, signal } from "nsh";
import { ColorField, ColorPicker, ColorSlider, ColorSwatch, Popover, Switch, Tab, Tabs, Tooltip } from "nsh/base";
import addIcon from "./icons/add.svg";
import closeIcon from "./icons/close.svg";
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
  sceneFrame,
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
  removeObject,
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

/**
 * The GPU viewport: the app's own native renderer (`mesh/scene`, mesh-native's
 * gpu.rs), drawn off the JS thread — the meshes reach it through the native
 * store (state.ts puts one per object), the camera and flags ride as props.
 * It takes the solid display mode; the canvas path takes wire and both (the
 * mesh's own edges are CPU work for now), and it is the canvas that answers
 * when the device has no GPU (a GPU view draws nothing of its own without
 * one — the viewport would then be blank, so the canvas stays the safe default
 * wherever a GPU is not promised).
 */
interface GpuSceneProps {
  meshes: { id: string; color: string }[];
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
  center: number[];
  radius: number;
  planeExtent: number;
  lighting: number;
  colour: number;
  cull: boolean;
  axes: boolean;
  plane: boolean;
  palette: Record<string, string>;
}
const GpuScene = gpuView<GpuSceneProps, { frame: { n: number; t: number } }>("mesh/scene", {
  props: [
    "meshes",
    "yaw",
    "pitch",
    "zoom",
    "panX",
    "panY",
    "center",
    "radius",
    "planeExtent",
    "lighting",
    "colour",
    "cull",
    "axes",
    "plane",
    "palette",
  ],
  events: ["frame"],
});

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

  // The GPU viewport draws the solid display mode; the canvas takes wire and
  // both (the mesh's edges are CPU work for now) and every no-GPU device.
  // The doc must be read through the accessor where it is used (props.doc()):
  // a component body runs once, so a body-level `const doc = activeDoc()`
  // snapshots the doc and its objects array for the life of the component —
  // the GPU renderer's `meshes` prop would then never change (the × removal
  // wrote a fresh doc, but no binding followed it). Prop expressions that
  // call the accessor are bindings that update natively.
  const doc = props.doc;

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
      {/* The renderer choice is a binding, not a body snapshot: the component
          body runs once, so a body-level `gpu` const froze the branch and the
          display toggle (solid ↔ wire) never reached the canvas. `<If>` runs
          again when the condition's truth changes, swapping the two views. */}
      <If when={doc()?.flags().display === "solid"}>
        <GpuScene
          meshes={doc().objects.map((o) => ({ id: String(o.id), color: o.color }))}
          yaw={doc().camera().yaw}
          pitch={doc().camera().pitch}
          zoom={doc().camera().zoom}
          panX={doc().camera().panX}
          panY={doc().camera().panY}
          center={sceneFrame(doc().objects).center}
          radius={sceneFrame(doc().objects).radius}
          planeExtent={sceneFrame(doc().objects).planeExtent}
          lighting={doc().flags().lighting === "flat" ? 0 : doc().flags().lighting === "twoside" ? 2 : 1}
          colour={doc().flags().colour === "solid" ? 0 : doc().flags().colour === "normal" ? 1 : 2}
          cull={doc().flags().cull}
          axes={doc().flags().axes}
          plane={doc().flags().plane}
          palette={{
            bg: palette().bg,
            plane: palette().plane,
            planeEdge: palette().planeEdge,
            axisX: palette().axisX,
            axisY: palette().axisY,
            axisZ: palette().axisZ,
          }}
          onLayout={(e) => {
            size = { width: e.bounds.size.width, height: e.bounds.size.height };
          }}
          style={{ flex: 1 }}
        />
      </If>
      <If when={doc()?.flags().display !== "solid"}>
        <Canvas draw={draw} style={{ flex: 1 }} />
      </If>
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

  return (
    <View class="w-64 border-l border-foreground/10 p-3" style={{ flexDirection: "column" }}>
      <Text class="text-sm font-semibold text-foreground">{doc().name}</Text>
      <Text class="text-xs text-muted-foreground">
        {doc().objects.reduce((s, o) => s + o.mesh.positions.length / 3, 0).toLocaleString()} vertices ·{" "}
        {doc().objects.reduce((s, o) => s + triCount(o.mesh), 0).toLocaleString()} triangles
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

      {doc().objects.length > 0 && (
        <>
          <Section title={`Objects (${doc().objects.length})`} />
          {doc().objects.map((o) => (
            <ObjectRow obj={o} onColor={(c) => setObjectColor(doc().id, o.id, c)} onRemove={() => removeObject(doc().id, o.id)} />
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
 * One object in the view's list: a name row (colour swatch opening the
 * colour popup, name, triangle count, remove) — one control per line, every
 * group flush with the row edges. The popup holds the hue slider with the hex
 * editor below it.
 */
function ObjectRow(props: { obj: SceneObject; onColor: (color: string) => void; onRemove: () => void }) {
  const o = props.obj;
  const open = signal(false);
  const tip = tooltipLook();
  return (
    <ColorPicker value={o.color} onChange={(e) => props.onColor(e.value)} style={{ minWidth: 0 }}>
      <View class="flex-row items-center gap-2 py-1">
        <Popover
          open={open()}
          onOpenChange={({ open: next }) => open.set(next)}
          popupClass={tip.bubble}
          trigger={
            <View role="button" onPress={() => open.set(!open())} accessibilityLabel={`${o.name} colour`} class="rounded-full">
              <ColorSwatch color={o.color} class="size-4 rounded-full" />
            </View>
          }
        >
          <View class="flex-col gap-2 p-2" style={{ width: 220 }}>
            <ColorSlider
              colorSpace="hsb"
              channel="hue"
              fillThumb
              class="w-full"
              trackStyle={{ height: 8 }}
              trackClass="rounded-full"
              thumbClass="size-4 rounded-full border-2 border-background shadow-sm"
              thumbStyle={{ height: 16, width: 16 }}
              accessibilityLabel={`${o.name} hue`}
            />
            <ColorField
              class="w-full border border-foreground/20 rounded-(--radius) px-2 py-1 text-xs text-foreground"
              accessibilityLabel={`${o.name} hex`}
            />
          </View>
        </Popover>
        <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis", minWidth: 0 }}>{o.name}</Text>
        <Text class="text-xs text-muted-foreground">{triCount(o.mesh).toLocaleString()} tris</Text>
        <IconButton label={`Remove ${o.name}`} icon={closeIcon} onPress={props.onRemove} testID={`remove-object-${o.id}`} />
      </View>
    </ColorPicker>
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