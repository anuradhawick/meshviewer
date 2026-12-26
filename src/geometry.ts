// Shared geometry types and the bounds fallback.

export type V3 = [number, number, number];

export interface Bounds {
  center: V3;
  radius: number;
  size: V3;
}

/** Axis-aligned bounds of a position buffer. */
export function boundsOf(positions: Float32Array): Bounds {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const center: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  let radiusSq = 0;
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const d = positions[i + k] - center[k];
      radiusSq = Math.max(radiusSq, d * d);
    }
  }
  return {
    center,
    radius: Math.sqrt(radiusSq) || 1,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
  };
}
