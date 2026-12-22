// The side panel: the view's display flags (lighting, colouring, display mode,
// scene toggles) and its object list, each object a row with its own colour.

import { Text, View } from "nsh";
import { DEFAULT_CAMERA } from "../camera";
import { triCount, vertexCount } from "../mesh";
import { type ColourMode, type DisplayMode, type Lighting, type ViewFlags } from "../render";
import { removeObject, setObjectColor, type TabDoc } from "../state";
import { Btn } from "./Btn";
import { ObjectRow } from "./ObjectRow";
import { Section } from "./Section";
import { Segmented } from "./Segmented";
import { ToggleRow } from "./ToggleRow";

export function Sidebar(props: { doc: () => TabDoc }) {
  const doc = props.doc; // an accessor: read it inside JSX so bindings follow tab switches

  const setFlag = <K extends keyof ViewFlags>(key: K, value: ViewFlags[K]) =>
    doc().flags.update((f) => ({ ...f, [key]: value }));

  return (
    <View class="w-64 border-l border-foreground/10 p-3" style={{ flexDirection: "column" }}>
      <Text class="text-sm font-semibold text-foreground">{doc().name}</Text>
      <Text class="text-xs text-muted-foreground">
        {doc().objects.reduce((s, o) => s + vertexCount(o.mesh), 0).toLocaleString()} vertices ·{" "}
        {doc().objects.reduce((s, o) => s + triCount(o.mesh), 0).toLocaleString()} triangles
      </Text>

      <Section title="Lighting" />
      <Segmented<Lighting>
        options={["flat", "lambert", "twoside"]}
        value={doc().flags().lighting}
        onChange={(v) => setFlag("lighting", v)}
        labels={{ flat: "Flat", lambert: "Lambert", twoside: "Two-sided" }}
      />

      <Section title="Colouring" />
      <Segmented<ColourMode>
        options={doc().objects.some((o) => o.mesh.colors) ? ["solid", "normal", "vertex"] : ["solid", "normal"]}
        value={doc().flags().colour}
        onChange={(v) => setFlag("colour", v)}
        labels={{ solid: "Solid", normal: "By normal", vertex: "Vertex colours" }}
      />

      <Section title="Display" />
      <Segmented<DisplayMode>
        options={["solid", "wire", "both"]}
        value={doc().flags().display}
        onChange={(v) => setFlag("display", v)}
        labels={{ solid: "Solid", wire: "Wire", both: "Solid + wire" }}
      />

      <Section title="Scene" />
      <ToggleRow label="Axis lines (RGB)" checked={doc().flags().axes} onChange={(v) => setFlag("axes", v)} />
      <ToggleRow label="XY plane" checked={doc().flags().plane} onChange={(v) => setFlag("plane", v)} />
      <ToggleRow label="Backface culling" checked={doc().flags().cull} onChange={(v) => setFlag("cull", v)} />

      {doc().objects.length > 0 && (
        <>
          <Section title={`Objects (${doc().objects.length})`} />
          {doc().objects.map((o) => (
            <ObjectRow obj={o} onColor={(c) => setObjectColor(doc().id, o.id, c)} onRemove={() => removeObject(doc().id, o.id)} />
          ))}
        </>
      )}

      <View class="flex-row gap-2 pt-3">
        <Btn label="Reset view" onPress={() => doc().camera.set({ ...DEFAULT_CAMERA })} />
      </View>
    </View>
  );
}