// Scene framing and the small Canvas orientation gizmo. Meshes render in gpu.rs.
import type { CanvasRenderingContext2D } from "nsh";
import { MeshNative } from "mesh-native";
import { type Bounds, type V3, boundsOf } from "./geometry";
import { f32View } from "./io";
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

let nativeBoundsBroken = false;
const boundsCache = new WeakMap<Float32Array, Bounds>();
function bytesOf(t: ArrayBufferView): Uint8Array {
  return new Uint8Array(t.buffer, t.byteOffset, t.byteLength);
}

// The scene's bounds depend only on the object list: cache them by its identity
// (a new list means a structural change, so the cache misses once).
let cacheObjs: SceneObject[] | null = null;
let cacheBounds: Bounds = { center: [0, 0, 0], radius: 1, size: [0, 0, 0] };

/** One object's bounds: native when the extension is there (a large mesh's
 * bounds is a per-vertex loop the interpreter must not pay), the JS loop
 * otherwise. */
function objectBounds(pos: Float32Array): Bounds {
  const hit = boundsCache.get(pos);
  if (hit) return hit;
  if (!nativeBoundsBroken && pos.length > 0) {
    try {
      const p = MeshNative.bounds(bytesOf(pos)) as unknown as Record<string, Uint8Array | null>;
      const center = f32View(p["center"]);
      const size = f32View(p["size"]);
      const radius = f32View(p["radius"]);
      if (center && size && radius && center.length === 3 && size.length === 3 && radius.length === 1) {
        const b: Bounds = { center: [center[0], center[1], center[2]], radius: radius[0], size: [size[0], size[1], size[2]] };
        boundsCache.set(pos, b);
        return b;
      }
    } catch {
      nativeBoundsBroken = true; // one failure is enough: fall back for good
    }
  }
  const b = boundsOf(pos);
  boundsCache.set(pos, b);
  return b;
}

/**
 * Union bounds of every object in the scene: objects keep their model-space
 * positions and scales as loaded, and the view fits the whole union. Cached by
 * the object list's identity.
 */
function sceneBounds(objects: SceneObject[]): Bounds {
  if (objects === cacheObjs) return cacheBounds;
  cacheObjs = objects;
  const bs: Bounds[] = [];
  for (const o of objects) {
    if (o.mesh.positions.length > 0) bs.push(objectBounds(o.mesh.positions));
  }
  if (bs.length === 0) return cacheBounds = { center: [0, 0, 0], radius: 1, size: [0, 0, 0] };
  let min: V3 = [Infinity, Infinity, Infinity];
  let max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const b of bs) {
    for (let k = 0; k < 3; k++) {
      if (b.center[k] - b.size[k] / 2 < min[k]) min[k] = b.center[k] - b.size[k] / 2;
      if (b.center[k] + b.size[k] / 2 > max[k]) max[k] = b.center[k] + b.size[k] / 2;
    }
  }
  const center: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const size: V3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  // Half the union box diagonal encloses every vertex at every camera angle.
  cacheBounds = { center, radius: Math.hypot(...size) / 2 || 1, size };
  return cacheBounds;
}

/**
 * The scene's frame for the GPU viewport: the union centre, the fit radius and
 * the build plate's extent (the farthest bounding-box corner in x or y
 * from the origin).
 */
export function sceneFrame(objects: SceneObject[]): { center: V3; radius: number; planeExtent: number } {
  const b = sceneBounds(objects);
  const planeExtent = Math.max(
    Math.abs(b.center[0] - b.size[0] / 2), Math.abs(b.center[0] + b.size[0] / 2),
    Math.abs(b.center[1] - b.size[1] / 2), Math.abs(b.center[1] + b.size[1] / 2),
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
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push([x, y, z]);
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