// One object in the view's list: a name row — colour swatch opening the colour
// popup, name, triangle count, remove (×). The popup holds the hue slider with
// the hex editor below it; every group sits flush with the row edges.

import { signal, Text, View } from "nsh";
import { ColorField, ColorPicker, ColorSlider, ColorSwatch, Popover } from "nsh/base";
import closeIcon from "../icons/close.svg";
import { triCount } from "../mesh";
import { tooltipLook } from "../palette";
import { type SceneObject } from "../scene";
import { IconButton } from "./IconButton";

export function ObjectRow(props: { obj: SceneObject; onColor: (color: string) => void; onRemove: () => void }) {
  const o = props.obj;
  const open = signal(false);
  const tip = tooltipLook();
  return (
    <ColorPicker value={o.color} onChange={(e) => props.onColor(e.value)} style={{ minWidth: 0 }}>
      <View class="flex-row items-center gap-2 py-1">
        <Popover
          open={open()}
          onOpenChange={({ open: next }) => open.set(next)}
          popupClass={tip.bubble}
          trigger={
            <View role="button" onPress={() => open.set(!open())} accessibilityLabel={`${o.name} colour`} class="rounded-full">
              <ColorSwatch color={o.color} class="size-4 rounded-full" />
            </View>
          }
        >
          <View class="flex-col gap-2 p-2" style={{ width: 220 }}>
            <ColorSlider
              colorSpace="hsb"
              channel="hue"
              fillThumb
              class="w-full"
              trackStyle={{ height: 8 }}
              trackClass="rounded-full"
              thumbClass="size-4 rounded-full border-2 border-background shadow-sm"
              thumbStyle={{ height: 16, width: 16 }}
              accessibilityLabel={`${o.name} hue`}
            />
            <ColorField
              class="w-full border border-foreground/20 rounded-(--radius) px-2 py-1 text-xs text-foreground"
              accessibilityLabel={`${o.name} hex`}
            />
          </View>
        </Popover>
        <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis", minWidth: 0 }}>
          {o.name}
        </Text>
        <Text class="text-xs text-muted-foreground">{triCount(o.mesh).toLocaleString()} tris</Text>
        <IconButton label={`Remove ${o.name}`} icon={closeIcon} onPress={props.onRemove} testID={`remove-object-${o.id}`} />
      </View>
    </ColorPicker>
  );
}