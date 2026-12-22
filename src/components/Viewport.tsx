// All mesh display modes use the native GPU renderer. Canvas draws only the gizmo.

import { Canvas, type CanvasRenderingContext2D, computed, View, type MouseEvent } from "nsh";
import { DEFAULT_CAMERA } from "../camera";
import { palette } from "../palette";
import { renderGizmo, sceneFrame } from "../render";
import { type TabDoc } from "../state";
import { GpuScene } from "./GpuScene";

export function Viewport(props: { doc: () => TabDoc }) {
  // Drag state: the last pointer position, and whether this drag pans (Shift or
  // Alt held at press — the mode is latched for the whole drag, so pressing an
  // extra key mid-drag doesn't flip it).
  let last: { x: number; y: number } | null = null;
  let panning = false;
  // Native mouse moves report the held button; the responder handles primary
  // button/touch drags. Keep their positions separate to avoid double movement.
  let mousePosition: { x: number; y: number } | null = null;

  const pan = (dx: number, dy: number) => {
    props.doc().camera.update((c) => ({ ...c, panX: c.panX + dx, panY: c.panY + dy }));
  };

  const mouseMove = (e: MouseEvent) => {
    if (e.pressedButton === "middle" && mousePosition) {
      pan(e.position.x - mousePosition.x, e.position.y - mousePosition.y);
    }
    mousePosition = e.position;
  };
  // The viewport's size, tracked from the GPU view's layout: the zoom-to-cursor maths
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
      pan(dx, dy);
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
      onMouseEnter={(e) => { mousePosition = e.position; }}
      onMouseMove={mouseMove}
      onMouseUp={(e) => { mousePosition = e.position; }}
      onMouseLeave={() => { mousePosition = null; }}
    >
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
        display={doc().flags().display === "solid" ? 0 : doc().flags().display === "wire" ? 1 : 2}
        cull={doc().flags().cull}
        axes={doc().flags().axes}
        plane={doc().flags().plane}
        palette={{
          bg: palette().bg,
          wire: palette().wire,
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
