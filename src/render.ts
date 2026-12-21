// Software 3D renderer on a Canvas 2D context: Z-up orbit camera, painter's
// sort, flat shading, wireframe, axes and the XY build plate. Pure functions,
// no signals.
//
// Performance notes (the renderer runs in QuickJS, an interpreter with no JIT):
// per-frame buffers are module-level scratch arrays grown on demand and reused,
// so a frame allocates nothing per vertex or per face; the solid colour mode
// quantises face brightness to a precomputed table instead of building a CSS
// colour string per face; the painter's sort is a counting sort over quantised
// depth. The fit scale is rotation-invariant (it comes from the bounding
// sphere, not the projected box), so the model keeps a steady size while it
// orbits and zooming to a point is exact.

import type { CanvasRenderingContext2D } from "nsh";
import {
  type Bounds,
  type Transform,
  type V3,
  boundsOf,
  isIdentityTransform,
  transformedPositions,
} from "./geometry";
import { type Mesh, MESH_EXTENSIONS } from "./mesh";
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
  face: string;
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

let vScrX = new Float32Array(0); // screen x per vertex
let vScrY = new Float32Array(0); // screen y per vertex
let vVz = new Float32Array(0); // view-space z per vertex (towards the viewer)
let keptTri = new Uint32Array(0); // triangle number per kept (unculled) face
let keptDepth = new Uint16Array(0); // quantised view depth per kept face: the sort key
let keptFillLevel = new Uint8Array(0); // fill colour-table level per kept face (solid mode)
let keptStrokeLevel = new Uint8Array(0); // stroke colour-table level per kept face
let keptFill: string[] = []; // per-face colour string, non-solid colour modes only
let order = new Uint32Array(0); // kept positions, depth-sorted
let counts = new Int32Array(DEPTH_LEVELS + 1);
let planeScr = new Float32Array(8); // the build-plate quad's screen corners

function ensureScratch(nVertices: number, nFaces: number): void {
  if (vScrX.length < nVertices) {
    vScrX = new Float32Array(nVertices);
    vScrY = new Float32Array(nVertices);
    vVz = new Float32Array(nVertices);
  }
  if (keptTri.length < nFaces + 1) {
    keptTri = new Uint32Array(nFaces + 1);
    keptDepth = new Uint16Array(nFaces + 1);
    keptFillLevel = new Uint8Array(nFaces + 1);
    keptStrokeLevel = new Uint8Array(nFaces + 1);
    order = new Uint32Array(nFaces + 1);
  }
}

// ---------------------------------------------------------------- scene cache

// The transformed positions and bounds depend only on (mesh, transform): cache
// them by object identity, so orbiting a tab re-projects without copying.
let cacheMesh: Mesh | null = null;
let cacheTransform: Transform | null = null;
let cachePos: Float32Array = new Float32Array(0);
let cacheBounds: Bounds = { center: [0, 0, 0], radius: 1, size: [0, 0, 0] };

function ensureScene(mesh: Mesh, transform: Transform): void {
  if (mesh === cacheMesh && transform === cacheTransform) return;
  cacheMesh = mesh;
  cacheTransform = transform;
  cachePos = isIdentityTransform(transform) ? mesh.positions : transformedPositions(mesh.positions, transform);
  cacheBounds = boundsOf(cachePos);
}

// ---------------------------------------------------------------- scene

/** Draw the scene into a canvas of size (w, h). */
export function renderScene(
  cx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mesh: Mesh,
  transform: Transform,
  camera: Camera,
  flags: ViewFlags,
  palette: Palette,
): void {
  cx.clearRect(0, 0, w, h);
  cx.fillStyle = palette.bg;
  cx.fillRect(0, 0, w, h);

  // An empty tab is the home page and a drop target: draw the invitation
  // instead of projecting a mesh that has none (a zero-radius bounds divides
  // by zero and paints nothing at all).
  if (mesh.positions.length === 0) {
    cx.textAlign = "center";
    cx.fillStyle = palette.text;
    cx.font = "14px sans-serif";
    cx.fillText("Drop a mesh file here to open it", w / 2, h / 2 - 8);
    cx.font = "11px sans-serif";
    cx.fillText(`Supported: ${MESH_EXTENSIONS.join(", ").toUpperCase()}`, w / 2, h / 2 + 12);
    return;
  }

  ensureScene(mesh, transform);
  const pos = cachePos;
  const bounds = cacheBounds;
  const [cxo, cyo, czo] = bounds.center;
  const invR = 1 / bounds.radius;
  const n = pos.length / 3;
  const indices = mesh.indices;
  const faceCount = indices ? indices.length / 3 : n / 3;
  ensureScratch(n, faceCount);

  const m = rotationMatrix(camera.yaw, camera.pitch);
  const scale = camera.zoom * fitScale(w, h);
  // Pan folds into the centre: screen = centre + view · scale.
  const ox = w / 2 + camera.panX;
  const oy = h / 2 + camera.panY;

  // Pass 1: rotate every vertex into view space (+z towards the viewer),
  // perspective-divide and map to the screen.
  for (let v = 0; v < n; v++) {
    const x = (pos[v * 3] - cxo) * invR;
    const y = (pos[v * 3 + 1] - cyo) * invR;
    const z = (pos[v * 3 + 2] - czo) * invR;
    const rx = m[0] * x + m[1] * y + m[2] * z;
    const ry = m[3] * x + m[4] * y + m[5] * z;
    const rz = m[6] * x + m[7] * y + m[8] * z;
    const denom = PERSP - rz;
    const pf = PERSP / (denom > 0.4 ? denom : 0.4);
    vScrX[v] = ox + rx * pf * scale;
    vScrY[v] = oy - ry * pf * scale;
    vVz[v] = rz;
  }

  // The fill/stroke colour tables for this frame's palette.
  const faceBase = rgbString(palette.face);
  const wireBase = rgbString(palette.wire);
  const fillTable: string[] = [];
  const strokeTable: string[] = [];
  const solid = flags.colour === "solid";
  for (let l = 0; l < LEVELS; l++) {
    const bright = BRIGHT_MIN + (BRIGHT_SPAN * l) / (LEVELS - 1);
    fillTable.push(css([faceBase[0] * bright, faceBase[1] * bright, faceBase[2] * bright]));
    strokeTable.push(css([wireBase[0] * bright, wireBase[1] * bright, wireBase[2] * bright]));
  }

  // Pass 2: collect the visible faces — cull, light, colour, depth-bucket.
  const cull = flags.cull;
  const wantFill = flags.display !== "wire";
  const wantStroke = flags.display !== "solid";
  let keptCount = 0;
  for (let f = 0; f < faceCount; f++) {
    const a = indices ? indices[f * 3] : f * 3;
    const b = indices ? indices[f * 3 + 1] : f * 3 + 1;
    const c = indices ? indices[f * 3 + 2] : f * 3 + 2;
    // Screen-space winding: with the canvas y-axis pointing down, the outward
    // faces of an outward-CCW-wound mesh (the STL / glTF convention) come out
    // with a negative signed area, so that is the side we keep.
    const area = (vScrX[b] - vScrX[a]) * (vScrY[c] - vScrY[a]) - (vScrY[b] - vScrY[a]) * (vScrX[c] - vScrX[a]);
    if (cull && area >= 0) continue;

    // The face normal in view space, from the world-space triangle.
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const e1x = pos[b * 3] - ax, e1y = pos[b * 3 + 1] - ay, e1z = pos[b * 3 + 2] - az;
    const e2x = pos[c * 3] - ax, e2y = pos[c * 3 + 1] - ay, e2z = pos[c * 3 + 2] - az;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const vnx = m[0] * nx + m[1] * ny + m[2] * nz;
    const vny = m[3] * nx + m[4] * ny + m[5] * nz;
    const vnz = m[6] * nx + m[7] * ny + m[8] * nz;
    const dot = vnx * LIGHT[0] + vny * LIGHT[1] + vnz * LIGHT[2];
    const bright = flags.lighting === "flat" ? 1
      : flags.lighting === "twoside" ? BRIGHT_MIN + BRIGHT_SPAN * Math.abs(dot)
      : BRIGHT_MIN + BRIGHT_SPAN * Math.max(0, dot);

    keptTri[keptCount] = f;
    keptDepth[keptCount] = depthLevel((vVz[a] + vVz[b] + vVz[c]) / 3);
    // Floor the wire brightness so lines stay visible on the dark background
    // even when Lambert lighting darkens back-facing edges.
    keptStrokeLevel[keptCount] = brightLevel(Math.max(bright, 0.5));
    if (solid) {
      // The fast path: brightness alone picks the colour, from the table.
      keptFillLevel[keptCount] = brightLevel(bright);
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
        colour = [faceBase[0] * bright, faceBase[1] * bright, faceBase[2] * bright];
      }
      keptFill[keptCount] = css(colour);
    }
    keptCount++;
  }
  keptFill.length = keptCount;

  // The XY build plate as one translucent quad, depth-sorted with the mesh.
  if (flags.plane) {
    const s = Math.max(bounds.size[0], bounds.size[1]) * 0.75;
    const corners = [-s, -s, 0, s, -s, 0, s, s, 0, -s, s, 0];
    let depth = 0;
    for (let i = 0; i < 4; i++) {
      const x = (corners[i * 3] - cxo) * invR;
      const y = (corners[i * 3 + 1] - cyo) * invR;
      const z = (corners[i * 3 + 2] - czo) * invR;
      const rx = m[0] * x + m[1] * y + m[2] * z;
      const ry = m[3] * x + m[4] * y + m[5] * z;
      const rz = m[6] * x + m[7] * y + m[8] * z;
      const denom = PERSP - rz;
      const pf = PERSP / (denom > 0.4 ? denom : 0.4);
      planeScr[i * 2] = ox + rx * pf * scale;
      planeScr[i * 2 + 1] = oy - ry * pf * scale;
      depth += rz;
    }
    keptTri[keptCount] = faceCount; // the plate's sentinel triangle number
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
  // geometry. A run ends where the fill level, the stroke level or the build
  // plate does.
  const emitTri = (j: number) => {
    const t = keptTri[j];
    const a = indices ? indices[t * 3] : t * 3;
    const b = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const c = indices ? indices[t * 3 + 2] : t * 3 + 2;
    cx.moveTo(vScrX[a], vScrY[a]);
    cx.lineTo(vScrX[b], vScrY[b]);
    cx.lineTo(vScrX[c], vScrY[c]);
    // fill() closes each subpath implicitly; stroke() does not, so a stroke
    // pass closes every subpath itself.
    if (wantStroke) cx.closePath();
  };
  let i = 0;
  while (i < keptCount) {
    if (keptTri[order[i]] === faceCount) {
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
      if (keptTri[j] === faceCount) break;
      if (wantFill && (solid ? keptFillLevel[j] : keptFill[j]) !== fk0) break;
      if (wantStroke && keptStrokeLevel[j] !== sk0) break;
      emitTri(j);
      k++;
    }
    if (wantFill) {
      // Index with the level, not fk0: in non-solid modes fk0 is a colour
      // string (keptFill), which TS rightly refuses as an array index.
      cx.fillStyle = solid ? fillTable[keptFillLevel[j0]] : keptFill[j0];
      cx.fill();
    }
    if (wantStroke) {
      cx.strokeStyle = strokeTable[sk0];
      cx.stroke();
    }
    i = k;
  }

  // Axis lines through the origin, drawn on top.
  if (flags.axes) {
    const a = bounds.radius * 1.25 * invR; // in view-space units, like the mesh
    const drawAxis = (dir: V3, colour: string) => {
      const p0 = axisPoint(-a, dir);
      const p1 = axisPoint(a, dir);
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

  function axisPoint(length: number, dir: V3): [number, number] {
    // A point `length` view-units from the rotation centre along a world axis.
    // The mesh is centred and normalised to unit half-extent, so the axes live
    // in that same normalised view space: rotate the direction, project, done.
    const x = length * dir[0];
    const y = length * dir[1];
    const z = length * dir[2];
    const rx = m[0] * x + m[1] * y + m[2] * z;
    const ry = m[3] * x + m[4] * y + m[5] * z;
    const rz = m[6] * x + m[7] * y + m[8] * z;
    const denom = PERSP - rz;
    const pf = PERSP / (denom > 0.4 ? denom : 0.4);
    return [ox + rx * pf * scale, oy - ry * pf * scale];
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