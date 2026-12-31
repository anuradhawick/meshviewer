// The GPU viewport's renderer: the app's own native scene renderer (mesh-native's
// gpu.rs, registered as "mesh/scene"), drawn off the JS thread on its own frames.
// The meshes reach it through the native store (DocumentState registers each object);
// the camera, the scene frame and the flags ride as props — each a binding that
// follows its signal, so the renderer never waits on the JS tree.

import { gpuView } from "nsh";

interface GpuSceneProps {
  meshes: { id: string; color: string; visible: boolean }[];
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
  center: number[];
  radius: number;
  planeExtent: number;
  lighting: number;
  colour: number;
  display: number;
  cull: boolean;
  axes: boolean;
  plane: boolean;
  palette: Record<string, string>;
}

export const GpuScene = gpuView<GpuSceneProps>("mesh/scene", {
  props: [
    "meshes",
    "yaw",
    "pitch",
    "zoom",
    "panX",
    "panY",
    "center",
    "radius",
    "planeExtent",
    "lighting",
    "colour",
    "display",
    "cull",
    "axes",
    "plane",
    "palette",
  ],
});
