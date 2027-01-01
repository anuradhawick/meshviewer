// All mesh display modes use the native GPU renderer. Canvas draws only the gizmo.

import {
  Canvas,
  type CanvasRenderingContext2D,
  computed,
  signal,
  View,
  type MouseEvent,
} from "nsh";
import reloadIcon from "../icons/reload.svg";
import orientationIcon from "../icons/reset_orientation.svg";
import resetIcon from "../icons/reset_view.svg";
import zoomIcon from "../icons/reset_zoom.svg";
import { palette } from "../palette";
import { renderGizmo, sceneFrame } from "../render";
import type { DocumentState } from "../state/document";
import { GpuScene } from "./GpuScene";
import { IconButton } from "./IconButton";
import { ShortcutHelp } from "./ShortcutHelp";
import { ZoomControl } from "./ZoomControl";

export function Viewport(props: { doc: () => DocumentState; onReload: () => void }) {
  // Drag state: the last pointer position, and whether this drag pans (Shift or
  // Alt held at press — the mode is latched for the whole drag, so pressing an
  // extra key mid-drag doesn't flip it).
  let last: { x: number; y: number } | null = null;
  let panning = false;
  // Native mouse moves report the held button; the responder handles primary
  // button/touch drags. Keep their positions separate to avoid double movement.
  let mousePosition: { x: number; y: number } | null = null;

  const mouseMove = (e: MouseEvent) => {
    if (e.pressedButton === "middle" && mousePosition) {
      doc().pan(e.position.x - mousePosition.x, e.position.y - mousePosition.y);
    }
    mousePosition = e.position;
  };
  // The viewport's size, tracked from the GPU view's layout: the zoom-to-cursor maths
  // needs it, and the wheel event carries the cursor position but not the box.
  let size = { width: 1, height: 1 };
  const height = signal(720);
  const cube = () => Math.max(64, Math.min(96, height() - 294));
  const sliderTravel = () => Math.max(12, Math.min(48, Math.floor((height() - 362) / 2)));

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
      doc().pan(dx, dy);
      return;
    }
    // Orbit: yaw spins the turntable, pitch lifts the camera's elevation above
    // the horizon (Z is up, so the XY plane is the build plate).
    doc().orbit(dx * 0.01, dy * 0.01);
  };

  const drawGizmo = (cx: CanvasRenderingContext2D, s: { width: number; height: number }) => {
    renderGizmo(cx, s.width, s.height, props.doc().camera, palette());
  };

  // Read the current document reactively; compute its frame once per object-list change.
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
      onResponderRelease={() => {
        last = null;
      }}
      onResponderTerminationRequest={() => false}
      onWheel={(e) => {
        const dy = e.deltaMode === "lines" ? e.delta.y * 16 : e.delta.y;
        doc().zoomTo(
          doc().camera.zoom * Math.exp(-dy * 0.0015),
          e.position ? e.position.x - size.width / 2 : 0,
          e.position ? e.position.y - size.height / 2 : 0,
        );
      }}
      onMouseEnter={(e) => {
        mousePosition = e.position;
      }}
      onMouseMove={mouseMove}
      onMouseUp={(e) => {
        mousePosition = e.position;
      }}
      onMouseLeave={() => {
        mousePosition = null;
      }}
    >
      <GpuScene
        meshes={doc().objects.map((o) => ({
          id: String(o.id),
          color: o.color,
          visible: o.visible,
        }))}
        yaw={doc().camera.yaw}
        pitch={doc().camera.pitch}
        zoom={doc().camera.zoom}
        panX={doc().camera.panX}
        panY={doc().camera.panY}
        center={frame().center}
        radius={frame().radius}
        planeExtent={frame().planeExtent}
        lighting={doc().flags.lighting === "flat" ? 0 : doc().flags.lighting === "twoside" ? 2 : 1}
        colour={doc().flags.colour === "solid" ? 0 : doc().flags.colour === "normal" ? 1 : 2}
        display={doc().flags.display === "solid" ? 0 : doc().flags.display === "wire" ? 1 : 2}
        cull={doc().flags.cull}
        axes={doc().flags.axes}
        plane={doc().flags.plane}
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
          size = e.bounds.size;
          height.set(size.height);
        }}
        style={{ flex: 1 }}
      />
      <View
        style={{
          position: "absolute",
          top: 8,
          right: 56 - cube() / 2,
          width: cube(),
          height: cube(),
        }}
        role="button"
        onPress={() => props.doc().resetView()}
        accessibilityLabel="Orientation cube — click to reset the view"
      >
        <Canvas draw={drawGizmo} style={{ width: cube(), height: cube() }} />
      </View>
      <View
        class="absolute flex-col items-center gap-2"
        style={{ top: cube() + 16, right: 32, width: 48 }}
      >
        <ZoomControl
          zoom={doc().camera.zoom}
          zoomTo={(level) => doc().zoomTo(level)}
          travel={sliderTravel()}
        />
        <View class="flex-col rounded-(--radius) border border-border bg-background/90">
          <IconButton
            label="Reset zoom"
            icon={zoomIcon}
            onPress={() => doc().resetZoom()}
            testID="reset-zoom"
          />
          <IconButton
            label="Reset orientation"
            icon={orientationIcon}
            onPress={() => doc().resetOrientation()}
            testID="reset-orientation"
          />
          <IconButton
            label="Reset view"
            icon={resetIcon}
            onPress={() => doc().resetView()}
            testID="reset-view"
          />
        </View>
      </View>
      <View
        class="absolute flex-col rounded-(--radius) border border-border bg-background/90"
        style={{ bottom: 8, right: 40 }}
      >
        <If when={doc().objects.length > 0}>
          <IconButton
            label="Reload all meshes in this tab from disk"
            icon={reloadIcon}
            onPress={props.onReload}
            testID="reload-tab"
          />
        </If>
        <ShortcutHelp />
      </View>
    </View>
  );
}
