// The 3D viewport: the GPU renderer (GpuScene) takes the solid display mode;
// the canvas takes wire and both (the mesh's own edges are CPU work for now)
// and every no-GPU device — a GPU view draws nothing of its own without one,
// so the canvas is the safe default wherever a GPU is not promised.

import { Canvas, type CanvasRenderingContext2D, computed, View } from "nsh";
import { DEFAULT_CAMERA } from "../camera";
import { palette } from "../palette";
import { renderGizmo, renderScene, sceneFrame } from "../render";
import { activeDoc, type TabDoc } from "../state";
import { GpuScene } from "./GpuScene";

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

  // The doc is read through the accessor where it is used (props.doc()): a
  // component body runs once, so a body-level snapshot of the doc would freeze
  // the renderer's props — the × removal wrote a fresh doc, but nothing
  // followed it. Prop expressions that call the accessor are bindings that
  // update natively. The scene frame is one computed read by three props: it
  // walks every vertex, and computed runs it once per change, not once per prop.
  const doc = props.doc;
  const frame = computed(() => sceneFrame(doc().objects));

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
      {/* The renderer choice is a binding, not a body snapshot: `<If>` runs
          again when the condition's truth changes, swapping the two views. */}
      <If when={doc()?.flags().display === "solid"} else={<Canvas draw={draw} style={{ flex: 1 }} />}>
        <GpuScene
          meshes={doc().objects.map((o) => ({ id: String(o.id), color: o.color }))}
          yaw={doc().camera().yaw}
          pitch={doc().camera().pitch}
          zoom={doc().camera().zoom}
          panX={doc().camera().panX}
          panY={doc().camera().panY}
          center={frame().center}
          radius={frame().radius}
          planeExtent={frame().planeExtent}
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