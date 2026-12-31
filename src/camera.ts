// The view camera: a Z-up turntable, the convention of 3D-printing tools —
// the XY plane is the horizon (the build plate) and Z is vertical. Pure math,
// no canvas: the renderer applies these to its buffers.

export interface Camera {
  /** Yaw in radians: rotation about the vertical Z axis. */
  yaw: number;
  /** Pitch in radians: the camera's elevation above the horizon (0 looks
   * level with the build plate, π/2 looks straight down on it). */
  pitch: number;
  /** Zoom multiplier; 1 fits the mesh. */
  zoom: number;
  /** Screen-space pan in points. */
  panX: number;
  panY: number;
}

// Fivefold zoom either side of the fitted view, symmetric on a log scale.
export const MAX_ZOOM = 5;
export const MIN_ZOOM = 1 / MAX_ZOOM;

export const DEFAULT_CAMERA: Camera = { yaw: 0.6, pitch: 0.45, zoom: 1, panX: 0, panY: 0 };

/**
 * The view rotation as a row-major 3×3 matrix (view = M · world): yaw spins
 * the world about its vertical Z axis, then pitch lifts the view to the
 * camera's elevation. A proper rotation (determinant +1), so windings and
 * handedness survive it.
 */
export function rotationMatrix(yaw: number, pitch: number): number[] {
  const sy = Math.sin(yaw),
    cy = Math.cos(yaw);
  const sp = Math.sin(pitch),
    cp = Math.cos(pitch);
  return [sy, cy, 0, -cy * sp, sy * sp, cp, cy * cp, -sy * cp, sp];
}
