// Software 3D renderer on a Canvas 2D context: Z-up orbit camera, painter's
// sort, flat shading, wireframe, axes and the XY build plate. A view is a
// scene of independent objects, each with its own colour; one depth sort and
// one draw loop cover them all, so objects occlude each other correctly. Pure
// functions, no signals.
//
// Performance notes (the renderer runs in QuickJS, an interpreter with no JIT):
// every loop whose cost scales with the mesh runs in the native `mesh-native`
// extension — the per-vertex transform (`project`), the per-face cull / light
// / depth-bucket pass (`collect`), and the bounds scan (`bounds`) — with the
// JS loops below as the fallback and the only path for the per-face colour
// modes. The JS side is left with what cannot cross cheaply: the counting
// sort, the batched path building and the canvas calls themselves. The fit
// scale is rotation-invariant (it comes from the scene's bounding sphere, not
// the projected box), so the model keeps a steady size while it orbits and
// zooming to a point is exact.

import type { CanvasRenderingContext2D } from "nsh";
import { MeshNative } from "mesh-native";
import { type Bounds, type V3, boundsOf, faceNormalsOf } from "./geometry";
import { type Mesh, MESH_EXTENSIONS } from "./mesh";
import { f32View, u16View, u32View } from "./io";
import { type SceneObject } from "./scene";
import { type Camera, fitScale, rotationMatrix } from "./camera";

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

/** Light direction in view space (towards the light), normalised. */
const LIGHT: V3 = (() => {
  const l: V3 = [0.4, 0.55, 0.75];
  const len = Math.hypot(l[0], l[1], l[2]);
  return [l[0] / len, l[1] / len, l[2] / len];
})();

const PERSP = 3.5;

/** Colour-table levels; brightness spans BRIGHT_MIN..1. */
const LEVELS = 64;
const BRIGHT_MIN = 0.3;
const BRIGHT_SPAN = 0.7;

/**
 * Painter's-sort depth buckets. Finer than the colour levels on purpose: the
 * buckets decide draw order, and a coarse quantisation ties the two faces of a
 * thin shell (same bucket, file order) so the interior leaks through the hull.
 * 512 buckets over view z ±2 is ~0.2 mm at Benchy's scale — thinner than any
 * printable wall.
 */
const DEPTH_LEVELS = 512;

function css(rgb: V3): string {
  const c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgb(${c(rgb[0])},${c(rgb[1])},${c(rgb[2])})`;
}

function rgbString(hex: string): V3 {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

/** Quantise a brightness in BRIGHT_MIN..1 to a colour-table level. */
function brightLevel(bright: number): number {
  const l = Math.round(((bright - BRIGHT_MIN) / BRIGHT_SPAN) * (LEVELS - 1));
  return l < 0 ? 0 : l > LEVELS - 1 ? LEVELS - 1 : l;
}

/** Quantise a view depth in -2..2 to a sort bucket. */
function depthLevel(d: number): number {
  const l = Math.round(((d + 2) / 4) * (DEPTH_LEVELS - 1));
  return l < 0 ? 0 : l > DEPTH_LEVELS - 1 ? DEPTH_LEVELS - 1 : l;
}

// ---------------------------------------------------------------- scratch

let keptTri = new Uint32Array(0); // triangle number, local to its object, per kept face
let keptObj = new Uint16Array(0); // object index per kept face; objects.length marks the plate
let keptDepth = new Uint16Array(0); // quantised view depth per kept face: the sort key
let keptFillLevel = new Uint32Array(0); // packed (object index << 6) | colour-table level
let keptStrokeLevel = new Uint8Array(0); // stroke colour-table level per kept face
let keptFill: string[] = []; // per-face colour string, non-solid colour modes only
let order = new Uint32Array(0); // kept positions, depth-sorted
let counts = new Int32Array(DEPTH_LEVELS + 1);
let planeScr = new Float32Array(8); // the build-plate quad's screen corners

function ensureScratch(nFaces: number): void {
  if (keptTri.length < nFaces + 1) {
    keptTri = new Uint32Array(nFaces + 1);
    keptObj = new Uint16Array(nFaces + 1);
    keptDepth = new Uint16Array(nFaces + 1);
    keptFillLevel = new Uint32Array(nFaces + 1);
    keptStrokeLevel = new Uint8Array(nFaces + 1);
    order = new Uint32Array(nFaces + 1);
  }
}

// ---------------------------------------------------------------- projection

/** One object's projected buffers: screen x/y and view z, per vertex. */
interface Projected {
  sx: Float32Array;
  sy: Float32Array;
  vz: Float32Array;
}

let objScr: Projected[] = [];
let nativeProjectBroken = false;
let nativeCollectBroken = false;
let nativeBoundsBroken = false;
const mScr = new Float32Array(9);
const cScr = new Float32Array(3);
const EMPTY_BYTES = new Uint8Array(0);

/** A typed array's raw little-endian bytes, the convention the native calls use. */
function bytesOf(t: ArrayBufferView): Uint8Array {
  return new Uint8Array(t.buffer, t.byteOffset, t.byteLength);
}

/**
 * Project one object's vertices: centre-normalise, rotate by the camera
 * matrix, perspective-divide, scale and offset. Native when the extension is
 * there (the per-vertex transform is the cost that scales with the mesh),
 * the JS loop below as the fallback.
 */
function projectObject(i: number, pos: Float32Array, m: number[], c: V3, invR: number, scale: number, ox: number, oy: number): void {
  const n = pos.length / 3;
  if (n === 0) {
    objScr[i] = { sx: new Float32Array(0), sy: new Float32Array(0), vz: new Float32Array(0) };
    return;
  }
  if (!nativeProjectBroken) {
    try {
      for (let k = 0; k < 9; k++) mScr[k] = m[k];
      cScr[0] = c[0];
      cScr[1] = c[1];
      cScr[2] = c[2];
      const payload = MeshNative.project(bytesOf(pos), bytesOf(mScr), bytesOf(cScr), invR, scale, ox, oy) as unknown as Record<string, Uint8Array | null>;
      const sx = f32View(payload["sx"]);
      const sy = f32View(payload["sy"]);
      const vz = f32View(payload["vz"]);
      if (sx && sy && vz && sx.length === n) {
        objScr[i] = { sx, sy, vz };
        return;
      }
    } catch {
      nativeProjectBroken = true; // one failure is enough: fall back for good
    }
  }
  const prev = objScr[i];
  const sx = prev && prev.sx.length >= n ? prev.sx : new Float32Array(n);
  const sy = prev && prev.sy.length >= n ? prev.sy : new Float32Array(n);
  const vz = prev && prev.vz.length >= n ? prev.vz : new Float32Array(n);
  const [cxo, cyo, czo] = c;
  for (let v = 0; v < n; v++) {
    const x = (pos[v * 3] - cxo) * invR;
    const y = (pos[v * 3 + 1] - cyo) * invR;
    const z = (pos[v * 3 + 2] - czo) * invR;
    const rx = m[0] * x + m[1] * y + m[2] * z;
    const ry = m[3] * x + m[4] * y + m[5] * z;
    const rz = m[6] * x + m[7] * y + m[8] * z;
    const denom = PERSP - rz;
    const pf = PERSP / (denom > 0.4 ? denom : 0.4);
    sx[v] = ox + rx * pf * scale;
    sy[v] = oy - ry * pf * scale;
    vz[v] = rz;
  }
  objScr[i] = { sx, sy, vz };
}

// ---------------------------------------------------------------- scene cache

// The scene's bounds depend only on the object list: cache them by its identity
// (a new list means a structural change, so the cache misses once).
let cacheObjs: SceneObject[] | null = null;
let cacheBounds: Bounds = { center: [0, 0, 0], radius: 1, size: [0, 0, 0] };

/** One object's bounds: native when the extension is there (a large mesh's
 * bounds is a per-vertex loop the interpreter must not pay), the JS loop
 * otherwise. */
function objectBounds(pos: Float32Array): Bounds {
  if (!nativeBoundsBroken && pos.length > 0) {
    try {
      const p = MeshNative.bounds(bytesOf(pos)) as unknown as Record<string, Uint8Array | null>;
      const center = f32View(p["center"]);
      const size = f32View(p["size"]);
      const radius = f32View(p["radius"]);
      if (center && size && radius && center.length === 3 && size.length === 3 && radius.length === 1) {
        return { center: [center[0], center[1], center[2]], radius: radius[0], size: [size[0], size[1], size[2]] };
      }
    } catch {
      nativeBoundsBroken = true; // one failure is enough: fall back for good
    }
  }
  return boundsOf(pos);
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
  if (bs.length === 0) return { center: [0, 0, 0], radius: 1, size: [0, 0, 0] };
  let min: V3 = [Infinity, Infinity, Infinity];
  let max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const b of bs) {
    for (let k = 0; k < 3; k++) {
      if (b.center[k] - b.size[k] / 2 < min[k]) min[k] = b.center[k] - b.size[k] / 2;
      if (b.center[k] + b.size[k] / 2 > max[k]) max[k] = b.center[k] + b.size[k] / 2;
    }
  }
  const center: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  // The radius covers every object's farthest corner from the union centre.
  let radiusSq = 0;
  for (const b of bs) {
    for (let k = 0; k < 3; k++) {
      const lo = b.center[k] - b.size[k] / 2 - center[k];
      const hi = b.center[k] + b.size[k] / 2 - center[k];
      radiusSq = Math.max(radiusSq, lo * lo, hi * hi);
    }
  }
  cacheBounds = { center, radius: Math.sqrt(radiusSq) || 1, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
  return cacheBounds;
}

/**
 * The scene's frame for the GPU viewport: the union centre, the fit radius and
 * the build plate's extent — the same values renderScene projects with (the
 * plate's extent is the farthest bounding-box corner in x or y from the
 * origin, as renderScene's plate does).
 */
export function sceneFrame(objects: SceneObject[]): { center: V3; radius: number; planeExtent: number } {
  const b = sceneBounds(objects);
  const planeExtent = Math.max(
    Math.abs(b.center[0] - b.size[0] / 2), Math.abs(b.center[0] + b.size[0] / 2),
    Math.abs(b.center[1] - b.size[1] / 2), Math.abs(b.center[1] + b.size[1] / 2),
  );
  return { center: b.center, radius: b.radius, planeExtent };
}

// Solid-mode colour tables, one per object colour, built once per colour string.
const shadeCache = new Map<string, string[]>();

/** The LEVELS brightness steps of a base colour, dark to bright. */
function shadeTable(hex: string): string[] {
  const hit = shadeCache.get(hex);
  if (hit) return hit;
  const base = rgbString(hex);
  const table: string[] = [];
  for (let l = 0; l < LEVELS; l++) {
    const bright = BRIGHT_MIN + (BRIGHT_SPAN * l) / (LEVELS - 1);
    table.push(css([base[0] * bright, base[1] * bright, base[2] * bright]));
  }
  shadeCache.set(hex, table);
  return table;
}

// ---------------------------------------------------------------- scene

/** Draw the scene — every object of the view — into a canvas of size (w, h). */
export function renderScene(
  cx: CanvasRenderingContext2D,
  w: number,
  h: number,
  objects: SceneObject[],
  camera: Camera,
  flags: ViewFlags,
  palette: Palette,
): void {
  cx.clearRect(0, 0, w, h);
  cx.fillStyle = palette.bg;
  cx.fillRect(0, 0, w, h);

  // An empty view is the home page and a drop target: draw the invitation
  // instead of projecting a mesh that has none (a zero-radius bounds divides
  // by zero and paints nothing at all).
  let totalFaces = 0;
  let totalVerts = 0;
  for (const o of objects) {
    totalVerts += o.mesh.positions.length / 3;
    totalFaces += o.mesh.indices ? o.mesh.indices.length / 3 : o.mesh.positions.length / 9;
  }
  if (totalVerts === 0) {
    cx.textAlign = "center";
    cx.fillStyle = palette.text;
    cx.font = "14px sans-serif";
    cx.fillText("Drop mesh files here to add them to the view", w / 2, h / 2 - 8);
    cx.font = "11px sans-serif";
    cx.fillText(`Supported: ${MESH_EXTENSIONS.join(", ").toUpperCase()}`, w / 2, h / 2 + 12);
    return;
  }

  ensureScratch(totalFaces);
  const bounds = sceneBounds(objects);
  const [cxo, cyo, czo] = bounds.center;
  const invR = 1 / bounds.radius;

  const m = rotationMatrix(camera.yaw, camera.pitch);
  const scale = camera.zoom * fitScale(w, h);
  // Pan folds into the centre: screen = centre + view · scale.
  const ox = w / 2 + camera.panX;
  const oy = h / 2 + camera.panY;

  // A model-space point through the same pipeline as the mesh: centre,
  // normalise, rotate, perspective-divide. Used for the axes (which pass
  // through the model origin, not the body's centre) and the build plate.
  const viewOf = (px: number, py: number, pz: number): [number, number, number] => {
    const x = (px - cxo) * invR;
    const y = (py - cyo) * invR;
    const z = (pz - czo) * invR;
    const rx = m[0] * x + m[1] * y + m[2] * z;
    const ry = m[3] * x + m[4] * y + m[5] * z;
    const rz = m[6] * x + m[7] * y + m[8] * z;
    const denom = PERSP - rz;
    const pf = PERSP / (denom > 0.4 ? denom : 0.4);
    return [ox + rx * pf * scale, oy - ry * pf * scale, rz];
  };

  const solid = flags.colour === "solid";
  const wireBase = rgbString(palette.wire);
  const strokeTable: string[] = [];
  for (let l = 0; l < LEVELS; l++) {
    const bright = BRIGHT_MIN + (BRIGHT_SPAN * l) / (LEVELS - 1);
    strokeTable.push(css([wireBase[0] * bright, wireBase[1] * bright, wireBase[2] * bright]));
  }
  // One brightness table per object colour, resolved once per frame.
  const fillTables: string[][] = new Array(objects.length);
  for (let i = 0; i < objects.length; i++) fillTables[i] = shadeTable(objects[i].color);

  const cull = flags.cull;
  const wantFill = flags.display !== "wire";
  const wantStroke = flags.display !== "solid";
  // The lighting enum the native collect expects: 0 flat, 1 lambert, 2 two-sided.
  const lightingCode = flags.lighting === "flat" ? 0 : flags.lighting === "twoside" ? 2 : 1;
  let keptCount = 0;
  for (let oi = 0; oi < objects.length; oi++) {
    const mesh = objects[oi].mesh;
    const pos = mesh.positions;
    const n = pos.length / 3;
    if (n === 0) continue;
    projectObject(oi, pos, m, bounds.center, invR, scale, ox, oy);
    const sc = objScr[oi];
    const indices = mesh.indices;
    const faceCount = indices ? indices.length / 3 : n / 3;

    // The solid-colour fast path: cull, light and depth-bucket every face in
    // one native call. This per-face loop is the cost that scales with the
    // mesh, so the interpreter must not run it — QuickJS is an interpreter
    // with no JIT, and a 225k-triangle Benchy spends seconds in it. The reply
    // is copied into the module-level scratch (a typed-array `set` is a memcpy,
    // not an element loop); the JS loop below is the fallback and the only
    // path for the per-face colour modes.
    if (solid && !nativeCollectBroken) {
      for (let k = 0; k < 9; k++) mScr[k] = m[k];
      try {
        const payload = MeshNative.collect(
          bytesOf(pos),
          indices ? bytesOf(indices) : EMPTY_BYTES,
          bytesOf(sc.sx),
          bytesOf(sc.sy),
          bytesOf(sc.vz),
          bytesOf(mScr),
          cull,
          lightingCode,
          (oi << 6) >>> 0,
          false,
        ) as unknown as Record<string, Uint8Array | null>;
        const triV = u32View(payload["tri"]);
        const depthV = u16View(payload["depth"]);
        const fillV = u32View(payload["fill"]);
        const strokeV = payload["stroke"];
        if (triV && depthV && fillV && strokeV && triV.length === depthV.length && triV.length === fillV.length && triV.length === strokeV.length) {
          keptTri.set(triV);
          keptObj.fill(oi, 0, triV.length);
          keptDepth.set(depthV);
          keptFillLevel.set(fillV);
          keptStrokeLevel.set(strokeV);
          keptCount += triV.length;
          continue; // this object's faces are collected; skip the JS loop
        }
      } catch {
        nativeCollectBroken = true; // one failure is enough: fall back for good
      }
    }

    // Face normals once per mesh, cached on it: later frames read them.
    const fnorm = mesh.faceNormals ?? (mesh.faceNormals = faceNormalsOf(pos, mesh.indices));

    for (let f = 0; f < faceCount; f++) {
      const a = indices ? indices[f * 3] : f * 3;
      const b = indices ? indices[f * 3 + 1] : f * 3 + 1;
      const c = indices ? indices[f * 3 + 2] : f * 3 + 2;
      // Screen-space winding: with the canvas y-axis pointing down, the outward
      // faces of an outward-CCW-wound mesh (the STL / glTF convention) come out
      // with a negative signed area, so that is the side we keep.
      const area = (sc.sx[b] - sc.sx[a]) * (sc.sy[c] - sc.sy[a]) - (sc.sy[b] - sc.sy[a]) * (sc.sx[c] - sc.sx[a]);
      if (cull && area >= 0) continue;

      // The face normal in view space, from the cached world-space one.
      const nx = fnorm[f * 3], ny = fnorm[f * 3 + 1], nz = fnorm[f * 3 + 2];
      const vnx = m[0] * nx + m[1] * ny + m[2] * nz;
      const vny = m[3] * nx + m[4] * ny + m[5] * nz;
      const vnz = m[6] * nx + m[7] * ny + m[8] * nz;
      const dot = vnx * LIGHT[0] + vny * LIGHT[1] + vnz * LIGHT[2];
      const bright = flags.lighting === "flat" ? 1
        : flags.lighting === "twoside" ? BRIGHT_MIN + BRIGHT_SPAN * Math.abs(dot)
        : BRIGHT_MIN + BRIGHT_SPAN * Math.max(0, dot);

      keptTri[keptCount] = f; // local to its object; emitTri resolves via keptObj
      keptObj[keptCount] = oi;
      keptDepth[keptCount] = depthLevel((sc.vz[a] + sc.vz[b] + sc.vz[c]) / 3);
      // Floor the wire brightness so lines stay visible on the dark background
      // even when Lambert lighting darkens back-facing edges.
      keptStrokeLevel[keptCount] = brightLevel(Math.max(bright, 0.5));
      if (solid) {
        // The fast path: object index and brightness alone pick the colour.
        keptFillLevel[keptCount] = (oi << 6) | brightLevel(bright);
      } else {
        let colour: V3;
        if (flags.colour === "normal") {
          colour = [Math.abs(vnx), Math.abs(vny), Math.abs(vnz)];
        } else if (mesh.colors) {
          colour = [
            (mesh.colors[a * 3] + mesh.colors[b * 3] + mesh.colors[c * 3]) / 3 * bright,
            (mesh.colors[a * 3 + 1] + mesh.colors[b * 3 + 1] + mesh.colors[c * 3 + 1]) / 3 * bright,
            (mesh.colors[a * 3 + 2] + mesh.colors[b * 3 + 2] + mesh.colors[c * 3 + 2]) / 3 * bright,
          ];
        } else {
          const base = rgbString(objects[oi].color);
          colour = [base[0] * bright, base[1] * bright, base[2] * bright];
        }
        keptFill[keptCount] = css(colour);
      }
      keptCount++;
    }
  }
  keptFill.length = keptCount;

  // The XY build plate: symmetric across the model origin, scaled by the
  // scene's bounding box (the farthest extent in x or y).
  if (flags.plane) {
    const s = Math.max(
      Math.abs(cxo - bounds.size[0] / 2), Math.abs(cxo + bounds.size[0] / 2),
      Math.abs(cyo - bounds.size[1] / 2), Math.abs(cyo + bounds.size[1] / 2),
    );
    const corners: [number, number][] = [
      [viewOf(-s, -s, 0)[0], viewOf(-s, -s, 0)[1]],
      [viewOf(s, -s, 0)[0], viewOf(s, -s, 0)[1]],
      [viewOf(s, s, 0)[0], viewOf(s, s, 0)[1]],
      [viewOf(-s, s, 0)[0], viewOf(-s, s, 0)[1]],
    ];
    let depth = 0;
    for (let i = 0; i < 4; i++) {
      planeScr[i * 2] = corners[i][0];
      planeScr[i * 2 + 1] = corners[i][1];
      depth += viewOf(i & 1 ? s : -s, i & 2 ? s : -s, 0)[2];
    }
    keptObj[keptCount] = objects.length; // the plate's sentinel object index
    keptDepth[keptCount] = depthLevel(depth / 4);
    keptCount++;
  }

  // Painter's algorithm: far (small view z) first — a counting sort over the
  // quantised depth, O(faces) instead of O(faces log faces).
  counts.fill(0);
  for (let k = 0; k < keptCount; k++) counts[keptDepth[k] + 1]++;
  for (let b = 1; b <= DEPTH_LEVELS; b++) counts[b] += counts[b - 1];
  for (let k = 0; k < keptCount; k++) order[counts[keptDepth[k]]++] = k;

  cx.lineWidth = 1;
  // Paint in depth order, batching each run of same-coloured faces into one
  // path: one beginPath/fill (and stroke) per run instead of per face. The VM
  // records every canvas value (1M per drawing headless), and per-face
  // beginPath/closePath/fill calls are what push a 225k-triangle mesh over
  // that budget; batching cuts the per-face calls to the three that carry the
  // geometry. A run ends where the colour, the stroke level or the build plate
  // does.
  const emitTri = (j: number) => {
    const oi = keptObj[j];
    const sc = objScr[oi];
    const indices = objects[oi].mesh.indices;
    const t = keptTri[j];
    const a = indices ? indices[t * 3] : t * 3;
    const b = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const c = indices ? indices[t * 3 + 2] : t * 3 + 2;
    cx.moveTo(sc.sx[a], sc.sy[a]);
    cx.lineTo(sc.sx[b], sc.sy[b]);
    cx.lineTo(sc.sx[c], sc.sy[c]);
    // fill() closes each subpath implicitly; stroke() does not, so a stroke
    // pass closes every subpath itself.
    if (wantStroke) cx.closePath();
  };
  let i = 0;
  while (i < keptCount) {
    if (keptObj[order[i]] === objects.length) {
      // The build plate.
      cx.beginPath();
      cx.moveTo(planeScr[0], planeScr[1]);
      cx.lineTo(planeScr[2], planeScr[3]);
      cx.lineTo(planeScr[4], planeScr[5]);
      cx.lineTo(planeScr[6], planeScr[7]);
      cx.closePath();
      cx.fillStyle = palette.plane;
      cx.fill();
      cx.strokeStyle = palette.planeEdge;
      cx.stroke();
      i++;
      continue;
    }
    const j0 = order[i];
    const fk0 = wantFill ? (solid ? keptFillLevel[j0] : keptFill[j0]) : 0;
    const sk0 = wantStroke ? keptStrokeLevel[j0] : -1;
    cx.beginPath();
    let k = i;
    while (k < keptCount) {
      const j = order[k];
      if (keptObj[j] === objects.length) break;
      if (wantFill && (solid ? keptFillLevel[j] : keptFill[j]) !== fk0) break;
      if (wantStroke && keptStrokeLevel[j] !== sk0) break;
      emitTri(j);
      k++;
    }
    if (wantFill) {
      // Index with the level, not fk0: in non-solid modes fk0 is a colour
      // string (keptFill), which TS rightly refuses as an array index.
      cx.fillStyle = solid ? fillTables[keptFillLevel[j0] >>> 6][keptFillLevel[j0] & 63] : keptFill[j0];
      cx.fill();
    }
    if (wantStroke) {
      cx.strokeStyle = strokeTable[sk0];
      cx.stroke();
    }
    i = k;
  }

  // Axis lines through the model origin, drawn on top.
  if (flags.axes) {
    const a = bounds.radius * 1.25; // model units along each world axis
    const drawAxis = (dir: V3, colour: string) => {
      const p0 = viewOf(-a * dir[0], -a * dir[1], -a * dir[2]);
      const p1 = viewOf(a * dir[0], a * dir[1], a * dir[2]);
      cx.beginPath();
      cx.moveTo(p0[0], p0[1]);
      cx.lineTo(p1[0], p1[1]);
      cx.strokeStyle = colour;
      cx.lineWidth = 2;
      cx.stroke();
    };
    drawAxis([1, 0, 0], palette.axisX);
    drawAxis([0, 1, 0], palette.axisY);
    drawAxis([0, 0, 1], palette.axisZ);
  }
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