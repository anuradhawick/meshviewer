// Scene framing and the small Canvas orientation gizmo. Meshes render in gpu.rs.
import type { CanvasRenderingContext2D } from "nsh";
import type { Bounds, V3 } from "./mesh";
import { type SceneObject } from "./scene";
import { type Camera, rotationMatrix } from "./camera";

export type Lighting = "flat" | "lambert" | "twoside";
export type ColourMode = "solid" | "normal" | "vertex";
export type DisplayMode = "solid" | "wire" | "both";

export interface ViewFlags {
  lighting: Lighting;
  colour: ColourMode;
  display: DisplayMode;
  axes: boolean;
  plane: boolean;
  cull: boolean;
}

export const DEFAULT_FLAGS: ViewFlags = {
  lighting: "lambert",
  colour: "solid",
  display: "solid",
  axes: true,
  plane: true,
  cull: true,
};

export interface Palette {
  bg: string;
  wire: string;
  plane: string;
  planeEdge: string;
  axisX: string;
  axisY: string;
  axisZ: string;
  text: string;
}

/**
 * Union bounds of every object in the scene: objects keep their model-space
 * positions and scales as loaded, and the view fits the whole union.
 */
function sceneBounds(objects: readonly SceneObject[]): Bounds {
  if (!objects.length) return { center: [0, 0, 0], radius: 1, size: [0, 0, 0] };
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const { mesh } of objects) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], mesh.min[k]);
      max[k] = Math.max(max[k], mesh.max[k]);
    }
  }
  const center: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const size: V3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  // Half the union box diagonal encloses every vertex at every camera angle.
  return { center, radius: Math.hypot(...size) / 2 || 1, size };
}

/**
 * The scene's frame for the GPU viewport: the union centre, the fit radius and
 * the build plate's extent (the farthest bounding-box corner in x or y
 * from the origin).
 */
export function sceneFrame(objects: readonly SceneObject[]): {
  center: V3;
  radius: number;
  planeExtent: number;
} {
  const b = sceneBounds(objects);
  const planeExtent = Math.max(
    Math.abs(b.center[0] - b.size[0] / 2),
    Math.abs(b.center[0] + b.size[0] / 2),
    Math.abs(b.center[1] - b.size[1] / 2),
    Math.abs(b.center[1] + b.size[1] / 2),
  );
  return { center: b.center, radius: b.radius, planeExtent };
}

/** The orientation cube and axis triad for the top-right corner. */
export function renderGizmo(
  cx: CanvasRenderingContext2D,
  w: number,
  h: number,
  camera: Camera,
  palette: Palette,
): void {
  cx.clearRect(0, 0, w, h);
  const scale = Math.min(w, h) * 0.28;
  const m = rotationMatrix(camera.yaw, camera.pitch);
  const proj = (x: number, y: number, z: number): [number, number] => [
    w / 2 + (m[0] * x + m[1] * y + m[2] * z) * scale,
    h / 2 - (m[3] * x + m[4] * y + m[5] * z) * scale,
  ];

  // Cube corners and edges.
  const corners: [number, number, number][] = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push([x, y, z]);
  const screen = corners.map(([x, y, z]) => proj(x, y, z));
  const edge = (a: number, b: number) => {
    cx.beginPath();
    cx.moveTo(screen[a][0], screen[a][1]);
    cx.lineTo(screen[b][0], screen[b][1]);
    cx.strokeStyle = palette.wire;
    cx.lineWidth = 1;
    cx.stroke();
  };
  // Corner bit indices differ in exactly one axis from corner i.
  for (let i = 0; i < 8; i++) {
    for (let k = 0; k < 3; k++) {
      const j = i ^ (1 << k);
      if (j > i) edge(i, j);
    }
  }

  // Axis triad from the centre.
  const axis = (dir: V3, colour: string, label: string) => {
    const [ox, oy] = proj(0, 0, 0);
    const [ex, ey] = proj(dir[0] * 1.45, dir[1] * 1.45, dir[2] * 1.45);
    cx.beginPath();
    cx.moveTo(ox, oy);
    cx.lineTo(ex, ey);
    cx.strokeStyle = colour;
    cx.lineWidth = 2;
    cx.stroke();
    cx.fillStyle = colour;
    cx.font = "10px sans-serif";
    cx.textAlign = "center";
    cx.textBaseline = "middle";
    cx.fillText(label, ex + (ex - ox) * 0.12, ey + (ey - oy) * 0.12);
  };
  axis([1, 0, 0], palette.axisX, "X");
  axis([0, 1, 0], palette.axisY, "Y");
  axis([0, 0, 1], palette.axisZ, "Z");
}
