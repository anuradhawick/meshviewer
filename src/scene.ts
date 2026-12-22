// The scene model: a view (tab document) holds several independent objects,
// each with its own colour. Objects are plain data — no signals, no identity
// beyond the id — so the renderer can sort and shade them as one scene.

import { type Mesh } from "./mesh";

export interface SceneObject {
  id: number;
  name: string;
  /** The object's colour as `#rrggbb`; the renderer shades it by brightness. */
  color: string;
  mesh: Mesh;
  /** The file path this object was dropped from, or null (picker / empty). */
  path: string | null;
  /** The file size in bytes, for the picker's dedupe-by-name+size. */
  size: number;
}

let nextObjectId = 1;
let colorSeq = 0;

/** A fresh object id (the sidebar and the renderer key objects by it). */
export function newSceneObjectId(): number {
  return nextObjectId++;
}

/**
 * A distinct-by-default colour: hues walk the golden angle apart (137.5°, the
 * phyllotaxis step) with a little jitter, so any run of added objects stays
 * visually distinct instead of colliding on one hue. Saturation and lightness
 * stay in a mid band — readable on both the light and the dark page.
 */
export function randomObjectColor(): string {
  const n = colorSeq++;
  const hue = (n * 137.508) % 360;
  const sat = 0.55 + ((n * 37) % 25) / 100; // 0.55..0.79
  const lit = 0.45 + ((n * 53) % 17) / 100; // 0.45..0.61
  return hslToHex(hue, sat, lit);
}

/** HSL (h in degrees, s/l in 0..1) as `#rrggbb`. */
export function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): string => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    const v = Math.round(Math.max(0, Math.min(1, c)) * 255);
    return v.toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}