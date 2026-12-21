// Software 3D renderer on a Canvas 2D context: orbit camera, painter's sort,
// flat shading, wireframe, axes and an XY plane. Pure functions, no signals.

import type { CanvasRenderingContext2D } from "nsh";
import { type Mesh, type Transform, type V3, boundsOf, faceNormal, transformedPositions } from "./mesh";

export interface Camera {
  /** Orbit angles in radians. */
  yaw: number;
  pitch: number;
  /** Zoom multiplier; 1 fits the mesh. */
  zoom: number;
  /** Screen-space pan in points. */
  panX: number;
  panY: number;
}

export const DEFAULT_CAMERA: Camera = { yaw: 0.6, pitch: 0.45, zoom: 1, panX: 0, panY: 0 };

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

function rotate(yaw: number, pitch: number, x: number, y: number, z: number): V3 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const y2 = y * cp - z1 * sp;
  const z2 = y * sp + z1 * cp;
  return [x1, y2, z2];
}

function css(rgb: V3): string {
  const c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgb(${c(rgb[0])},${c(rgb[1])},${c(rgb[2])})`;
}

function rgbString(hex: string): V3 {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

interface Poly {
  depth: number;
  sx: number[];
  sy: number[];
  fill: string;
  stroke?: string;
}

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

  const pos = transformedPositions(mesh, transform);
  const bounds = boundsOf(pos);
  const [cxo, cyo, czo] = bounds.center;
  const invR = 1 / bounds.radius;
  const PERSP = 3.5;

  // Pass 1: rotate every vertex into view space (+z towards the viewer) and
  // perspective-divide, collecting the screen-space bounding box.
  const n = pos.length / 3;
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pz = new Float64Array(n);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let v = 0; v < n; v++) {
    const [x, y, z] = rotate(camera.yaw, camera.pitch,
      (pos[v * 3] - cxo) * invR, (pos[v * 3 + 1] - cyo) * invR, (pos[v * 3 + 2] - czo) * invR);
    const pf = PERSP / Math.max(0.4, PERSP - z);
    px[v] = x * pf;
    py[v] = y * pf;
    pz[v] = z;
    if (px[v] < minX) minX = px[v];
    if (px[v] > maxX) maxX = px[v];
    if (py[v] < minY) minY = py[v];
    if (py[v] > maxY) maxY = py[v];
  }

  // Pass 2: scale the box to fit with a margin, centred on the canvas plus pan.
  const bw = Math.max(maxX - minX, 1e-9);
  const bh = Math.max(maxY - minY, 1e-9);
  const scale = camera.zoom * Math.min((w * 0.82) / bw, (h * 0.82) / bh);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const toScreen = (u: number, v: number): [number, number] => [
    w / 2 + (u - midX) * scale + camera.panX,
    h / 2 - (v - midY) * scale + camera.panY,
  ];
  for (let v = 0; v < n; v++) {
    const [sx, sy] = toScreen(px[v], py[v]);
    px[v] = sx;
    py[v] = sy;
  }

  const faceBase = rgbString(palette.face);
  const wireBase = rgbString(palette.wire);
  const polys: Poly[] = [];

  const addFace = (a: number, b: number, c: number) => {
    // Screen-space winding: counter-clockwise on screen is front-facing.
    const area = (px[b] - px[a]) * (py[c] - py[a]) - (py[b] - py[a]) * (px[c] - px[a]);
    if (flags.cull && area >= 0) return;
    const nrm = rotate(camera.yaw, camera.pitch, ...faceNormal(pos, a, b, c));
    const dot = nrm[0] * LIGHT[0] + nrm[1] * LIGHT[1] + nrm[2] * LIGHT[2];
    const bright = flags.lighting === "flat" ? 1
      : flags.lighting === "twoside" ? 0.3 + 0.7 * Math.abs(dot)
      : 0.3 + 0.7 * Math.max(0, dot);

    let colour: V3;
    if (flags.colour === "normal") {
      colour = [Math.abs(nrm[0]), Math.abs(nrm[1]), Math.abs(nrm[2])];
    } else if (flags.colour === "vertex" && mesh.colors) {
      colour = [
        (mesh.colors[a * 3] + mesh.colors[b * 3] + mesh.colors[c * 3]) / 3 * bright,
        (mesh.colors[a * 3 + 1] + mesh.colors[b * 3 + 1] + mesh.colors[c * 3 + 1]) / 3 * bright,
        (mesh.colors[a * 3 + 2] + mesh.colors[b * 3 + 2] + mesh.colors[c * 3 + 2]) / 3 * bright,
      ];
    } else {
      colour = [faceBase[0] * bright, faceBase[1] * bright, faceBase[2] * bright];
    }

    polys.push({
      depth: (pz[a] + pz[b] + pz[c]) / 3,
      sx: [px[a], px[b], px[c]],
      sy: [py[a], py[b], py[c]],
      fill: flags.display === "wire" ? "rgba(0,0,0,0)" : css(colour),
      stroke: flags.display === "solid" ? undefined : (() => {
        // Floor the wire brightness so lines stay visible on the dark background
        // even when Lambert lighting darkens back-facing edges.
        const wb = Math.max(bright, 0.5);
        return css([wireBase[0] * wb, wireBase[1] * wb, wireBase[2] * wb]);
      })(),
    });
  };

  if (mesh.indices) {
    for (let f = 0; f + 2 < mesh.indices.length; f += 3) {
      addFace(mesh.indices[f], mesh.indices[f + 1], mesh.indices[f + 2]);
    }
  } else {
    for (let f = 0; f + 2 < n; f += 3) addFace(f, f + 1, f + 2);
  }

  // The XY plane as one translucent quad, depth-sorted with the mesh.
  if (flags.plane) {
    const s = Math.max(bounds.size[0], bounds.size[1]) * 0.75;
    const corners = [-s, -s, 0, s, -s, 0, s, s, 0, -s, s, 0];
    const sx: number[] = [], sy: number[] = [];
    let depth = 0;
    for (let i = 0; i < 4; i++) {
      const [x, y, z] = rotate(camera.yaw, camera.pitch,
        (corners[i * 3] - cxo) * invR, (corners[i * 3 + 1] - cyo) * invR, (corners[i * 3 + 2] - czo) * invR);
      const [pxi, pyi] = toScreen(x * (PERSP / Math.max(0.4, PERSP - z)), y * (PERSP / Math.max(0.4, PERSP - z)));
      sx.push(pxi);
      sy.push(pyi);
      depth += z;
    }
    polys.push({ depth: depth / 4, sx, sy, fill: palette.plane, stroke: palette.planeEdge });
  }

  // Painter's algorithm: far (small z) first.
  polys.sort((p, q) => p.depth - q.depth);

  cx.lineWidth = 1;
  for (const p of polys) {
    cx.beginPath();
    cx.moveTo(p.sx[0], p.sy[0]);
    for (let i = 1; i < p.sx.length; i++) cx.lineTo(p.sx[i], p.sy[i]);
    cx.closePath();
    if (p.fill !== "rgba(0,0,0,0)") {
      cx.fillStyle = p.fill;
      cx.fill();
    }
    if (p.stroke) {
      cx.strokeStyle = p.stroke;
      cx.stroke();
    }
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
    // A point at world origin + length*dir, centred and rotated like the mesh.
    const [x, y, z] = rotate(camera.yaw, camera.pitch,
      (length * dir[0] - cxo) * invR, (length * dir[1] - cyo) * invR, (length * dir[2] - czo) * invR);
    return toScreen(x * (PERSP / Math.max(0.4, PERSP - z)), y * (PERSP / Math.max(0.4, PERSP - z)));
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
  const proj = (x: number, y: number, z: number): [number, number, number] => {
    const [vx, vy, vz] = rotate(camera.yaw, camera.pitch, x, y, z);
    return [w / 2 + vx * scale, h / 2 - vy * scale, vz];
  };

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