// Pure 3D geometry: bounds, normals, triangulation. No IO, no UI, no signals —
// everything here is a function of its arguments.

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
  return { center, radius: Math.sqrt(radiusSq) || 1, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

/** Unit face normals for every face, computed once per mesh (the renderer caches them on it). */
export function faceNormalsOf(positions: Float32Array, indices: Uint32Array | undefined): Float32Array {
  const n = positions.length / 3;
  const f = indices ? indices.length / 3 : n / 3;
  const out = new Float32Array(f * 3);
  for (let i = 0; i < f; i++) {
    const a = indices ? indices[i * 3] : i * 3;
    const b = indices ? indices[i * 3 + 1] : i * 3 + 1;
    const c = indices ? indices[i * 3 + 2] : i * 3 + 2;
    const e1: V3 = [positions[b * 3] - positions[a * 3], positions[b * 3 + 1] - positions[a * 3 + 1], positions[b * 3 + 2] - positions[a * 3 + 2]];
    const e2: V3 = [positions[c * 3] - positions[a * 3], positions[c * 3 + 1] - positions[a * 3 + 1], positions[c * 3 + 2] - positions[a * 3 + 2]];
    const nrm: V3 = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const len = Math.hypot(nrm[0], nrm[1], nrm[2]) || 1;
    out[i * 3] = nrm[0] / len;
    out[i * 3 + 1] = nrm[1] / len;
    out[i * 3 + 2] = nrm[2] / len;
  }
  return out;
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
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (len > 0) {
      normals[i] /= len;
      normals[i + 1] /= len;
      normals[i + 2] /= len;
    }
  }
  return normals;
}

/** Triangulate a face's corner list as a fan. */
export function fanTriangles(corners: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i + 1 < corners.length; i++) out.push(corners[0], corners[i], corners[i + 1]);
  return out;
}