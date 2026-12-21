// Pure 3D geometry: transforms, bounds, normals. No IO, no UI, no signals —
// everything here is a function of its arguments.

export type V3 = [number, number, number];

export interface Transform {
  /** Per-axis scale factor. */
  scale: V3;
  /** Translation in mesh units. */
  translate: V3;
  /** Rotation in degrees, applied X then Y then Z. */
  rotate: V3;
}

export const DEFAULT_TRANSFORM: Transform = {
  scale: [1, 1, 1],
  translate: [0, 0, 0],
  rotate: [0, 0, 0],
};

/** Whether a transform leaves the geometry untouched (the renderer skips its copy). */
export function isIdentityTransform(t: Transform): boolean {
  return (
    t.scale[0] === 1 && t.scale[1] === 1 && t.scale[2] === 1 &&
    t.translate[0] === 0 && t.translate[1] === 0 && t.translate[2] === 0 &&
    t.rotate[0] === 0 && t.rotate[1] === 0 && t.rotate[2] === 0
  );
}

/** Apply a transform to a position buffer, returning a new buffer. */
export function transformedPositions(src: Float32Array, t: Transform): Float32Array {
  const out = new Float32Array(src.length);
  const [sx, sy, sz] = t.scale;
  const [tx, ty, tz] = t.translate;
  const rx = (t.rotate[0] * Math.PI) / 180;
  const ry = (t.rotate[1] * Math.PI) / 180;
  const rz = (t.rotate[2] * Math.PI) / 180;
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i] * sx, y = src[i + 1] * sy, z = src[i + 2] * sz;
    const y1 = y * cx - z * sxr, z1 = y * sxr + z * cx; // rotate X
    const x2 = x * cy + z1 * syr, z2 = -x * syr + z1 * cy; // rotate Y
    const x3 = x2 * cz - y1 * szr, y3 = x2 * szr + y1 * cz; // rotate Z
    out[i] = x3 + tx;
    out[i + 1] = y3 + ty;
    out[i + 2] = z2 + tz;
  }
  return out;
}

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
  return { center, radius: Math.sqrt(radiusSq) || 1, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

/** Unit face normal of triangle (a, b, c); indices into the position buffer. */
export function faceNormal(pos: Float32Array, a: number, b: number, c: number): V3 {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  const e1: V3 = [pos[b * 3] - ax, pos[b * 3 + 1] - ay, pos[b * 3 + 2] - az];
  const e2: V3 = [pos[c * 3] - ax, pos[c * 3 + 1] - ay, pos[c * 3 + 2] - az];
  const n: V3 = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ];
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / len, n[1] / len, n[2] / len];
}

/** Smooth per-vertex normals accumulated from triangle face normals. */
export function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let f = 0; f + 2 < indices.length; f += 3) {
    const n = faceNormal(positions, indices[f], indices[f + 1], indices[f + 2]);
    for (const v of [indices[f], indices[f + 1], indices[f + 2]]) {
      normals[v * 3] += n[0];
      normals[v * 3 + 1] += n[1];
      normals[v * 3 + 2] += n[2];
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= len;
    normals[i + 1] /= len;
    normals[i + 2] /= len;
  }
  return normals;
}

/** Triangulate a face's corner list as a fan. */
export function fanTriangles(corners: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i + 1 < corners.length; i++) out.push(corners[0], corners[i], corners[i + 1]);
  return out;
}