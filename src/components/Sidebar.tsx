// The side panel: the view's display flags (lighting, colouring, display mode,
// scene toggles) and its object list, each object a row with its own colour.

import { Scroll, Text, View } from "nsh";
import { triCount, vertexCount } from "../mesh";
import {
  type ColourMode,
  type DisplayMode,
  type Lighting,
  type ViewFlags,
} from "../render";
import { appState, type TabDoc } from "../state";
import { ObjectRow } from "./ObjectRow";
import { Section } from "./Section";
import { Segmented } from "./Segmented";
import { ToggleRow } from "./ToggleRow";

export function Sidebar(props: { doc: () => TabDoc }) {
  const doc = props.doc; // an accessor: read it inside JSX so bindings follow tab switches

  const setFlag = <K extends keyof ViewFlags>(key: K, value: ViewFlags[K]) =>
    doc().flags.update((flags) => ({ ...flags, [key]: value }));

  return (
    <View
      testID="sidebar"
      class="w-64 border-l border-foreground/10 p-3"
      style={{ flexDirection: "column" }}
    >
      <Text class="text-sm font-semibold text-foreground">{doc().name()}</Text>
      <Text class="text-xs text-muted-foreground">
        {doc()
          .objects()
          .reduce((s, o) => s + vertexCount(o.mesh), 0)
          .toLocaleString()}{" "}
        vertices ·{" "}
        {doc()
          .objects()
          .reduce((s, o) => s + triCount(o.mesh), 0)
          .toLocaleString()}{" "}
        triangles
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
        options={
          doc()
            .objects()
            .some((o) => o.mesh.colors)
            ? ["solid", "normal", "vertex"]
            : ["solid", "normal"]
        }
        value={doc().flags().colour}
        onChange={(v) => setFlag("colour", v)}
        labels={{
          solid: "Solid",
          normal: "By normal",
          vertex: "Vertex colours",
        }}
      />

      <Section title="Display" />
      <Segmented<DisplayMode>
        options={["solid", "wire", "both"]}
        value={doc().flags().display}
        onChange={(v) => setFlag("display", v)}
        labels={{ solid: "Solid", wire: "Wire", both: "Solid + wire" }}
      />

      <Section title="Scene" />
      <ToggleRow
        label="Axis lines (RGB)"
        checked={doc().flags().axes}
        onChange={(v) => setFlag("axes", v)}
      />
      <ToggleRow
        label="XY plane"
        checked={doc().flags().plane}
        onChange={(v) => setFlag("plane", v)}
      />
      <ToggleRow
        label="Backface culling"
        checked={doc().flags().cull}
        onChange={(v) => setFlag("cull", v)}
      />

      <If when={doc().objects().length > 0}>
        <Section title={`Objects (${doc().objects().length})`} />
        <Scroll testID="objects-list" class="flex-1" style={{ minHeight: 0 }}>
          <Each of={doc().objects()} key={(o) => o.id}>
            {(obj) => (
              <ObjectRow
                obj={obj}
                onColor={(c) =>
                  appState.tabs.setObjectColor(doc().id, obj().id, c)
                }
                onRemove={() => appState.tabs.removeObject(doc().id, obj().id)}
              />
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  );
}
