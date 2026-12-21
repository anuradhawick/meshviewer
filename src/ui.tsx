// UI components: tab bar, 3D viewport, side panel and small controls.

import { type CanvasRenderingContext2D, Canvas, Text, View, colorScheme } from "nsh";
import { NumberInput, Switch, Tab, Tabs } from "nsh/base";
import {
  type Camera,
  type ColourMode,
  type DisplayMode,
  type Lighting,
  type ViewFlags,
  DEFAULT_CAMERA,
  renderScene,
  renderGizmo,
} from "./render";
import { type Mesh, type Transform, type V3, DEFAULT_TRANSFORM } from "./mesh";
import {
  type TabDoc,
  activeDoc,
  activeId,
  closeDoc,
  docs,
  openPicked,
  palette,
  selectDoc,
  statusMsg,
  toggleTheme,
} from "./state";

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
            class={on ? "rounded-(--radius) bg-primary px-2 py-1" : "rounded-(--radius) px-2 py-1 hover:bg-foreground/10"}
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
  return (
    <View class="flex-row items-center justify-between py-0.5">
      <Text class="text-sm text-foreground">{props.label}</Text>
      <Switch
        checked={props.checked}
        onChange={(e) => props.onChange(e.checked)}
        accessibilityLabel={props.label}
        trackClass={`w-10 h-5 rounded-full ${props.checked ? "bg-primary" : "bg-foreground/25"}`}
        thumbClass="w-4 h-4 rounded-full bg-background"
      />
    </View>
  );
}

/** One transform group: a label plus three numeric fields (X, Y, Z). */
export function VecRow(props: { label: string; value: V3; step: number; onChange: (v: V3) => void }) {
  const set = (k: number, v: number | null) => {
    if (v === null || !Number.isFinite(v)) return;
    const next: V3 = [...props.value];
    next[k] = v;
    props.onChange(next);
  };
  return (
    <View class="flex-row items-center gap-2 py-0.5">
      <Text class="w-14 text-sm text-foreground">{props.label}</Text>
      {(["X", "Y", "Z"] as const).map((axis, k) => (
        <View class="flex-1 flex-row items-center gap-1">
          <Text class="text-xs text-muted-foreground">{axis}</Text>
          <View class="flex-1">
            <NumberInput
              value={props.value[k]}
              step={props.step}
              onChange={(e) => set(k, e.value)}
              accessibilityLabel={`${props.label} ${axis}`}
              inputClass="border border-foreground/20 rounded-(--radius) px-1 py-0.5 text-xs text-foreground"
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Triangle count of a mesh: indexed faces, or positions as a triangle soup. */
function triCount(mesh: Mesh): number {
  return mesh.indices ? mesh.indices.length / 3 : mesh.positions.length / 9;
}

/** A section header in the side panel. */
function Section(props: { title: string }) {
  return <Text class="mt-3 mb-1 text-xs font-semibold text-muted-foreground">{props.title}</Text>;
}

/** A small text button. */
export function Btn(props: { label: string; onPress: () => void }) {
  return (
    <View role="button" onPress={props.onPress} class="rounded-(--radius) border border-foreground/20 px-3 py-1 hover:bg-foreground/10">
      <Text class="text-sm text-foreground">{props.label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- viewport

export function Viewport(props: { doc: () => TabDoc }) {
  let last: { x: number; y: number } | null = null;

  const orbit = (e: { locationX: number; locationY: number }) => {
    if (!last) {
      last = { x: e.locationX, y: e.locationY };
      return;
    }
    const dx = e.locationX - last.x;
    const dy = e.locationY - last.y;
    last = { x: e.locationX, y: e.locationY };
    props.doc().camera.update((c) => ({
      ...c,
      yaw: c.yaw + dx * 0.01,
      pitch: Math.max(-1.55, Math.min(1.55, c.pitch + dy * 0.01)),
    }));
  };

  const zoom = (e: { delta: { y: number }; deltaMode: string }) => {
    const dy = e.deltaMode === "lines" ? e.delta.y * 16 : e.delta.y;
    props.doc().camera.update((c) => ({ ...c, zoom: Math.max(0.05, Math.min(100, c.zoom * Math.exp(-dy * 0.0015))) }));
  };

  const draw = (cx: CanvasRenderingContext2D, size: { width: number; height: number }) => {
    const doc = activeDoc();
    if (doc) renderScene(cx, size.width, size.height, doc.mesh, doc.transform(), doc.camera(), doc.flags(), palette());
  };

  const drawGizmo = (cx: CanvasRenderingContext2D, size: { width: number; height: number }) => {
    renderGizmo(cx, size.width, size.height, props.doc().camera(), palette());
  };

  return (
    <View
      class="flex-1"
      testID="viewport"
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => { last = { x: e.locationX, y: e.locationY }; }}
      onResponderMove={orbit}
      onResponderRelease={() => { last = null; }}
      onResponderTerminationRequest={() => false}
      onWheel={zoom}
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

  const setTransform = (key: keyof Transform) => (v: V3) => doc().transform.update((t) => ({ ...t, [key]: v }));

  return (
    <View class="w-64 border-l border-foreground/10 p-3" style={{ flexDirection: "column" }}>
      <Text class="text-sm font-semibold text-foreground">{doc().name}</Text>
      <Text class="text-xs text-muted-foreground">
        {(doc().mesh.positions.length / 3).toLocaleString()} vertices · {triCount(doc().mesh).toLocaleString()} triangles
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
        options={doc().mesh.colors ? ["solid", "normal", "vertex"] : ["solid", "normal"]}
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

      <Section title="Scale" />
      <VecRow label="Scale" value={doc().transform().scale} step={0.1} onChange={setTransform("scale")} />

      <Section title="Move" />
      <VecRow label="Move" value={doc().transform().translate} step={0.5} onChange={setTransform("translate")} />

      <Section title="Rotate (degrees)" />
      <VecRow label="Rotate" value={doc().transform().rotate} step={5} onChange={setTransform("rotate")} />

      <View class="flex-row gap-2 pt-3">
        <Btn
          label="Reset transform"
          onPress={() =>
            doc().transform.set({
              scale: [...DEFAULT_TRANSFORM.scale] as V3,
              translate: [...DEFAULT_TRANSFORM.translate] as V3,
              rotate: [...DEFAULT_TRANSFORM.rotate] as V3,
            })
          }
        />
        <Btn label="Reset view" onPress={() => doc().camera.set({ ...DEFAULT_CAMERA })} />
      </View>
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
      >
        <Each of={docs()} key={(item) => item.id}>
          {(item) => {
            const doc = item();
            return (
              <Tab
                  selected={doc.id === activeId()}
                  onPress={() => selectDoc(doc.id)}
                  accessibilityLabel={doc.name}
                  style={{ flexShrink: 1, minWidth: 0 }}
                >
                  <View class="flex-row items-center gap-1 px-2 py-1" style={{ minWidth: 0, flexShrink: 1 }}>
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
      <Btn label="Open…" onPress={() => void openPicked()} />
      <Btn label={colorScheme() === "dark" ? "Light mode" : "Dark mode"} onPress={toggleTheme} />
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