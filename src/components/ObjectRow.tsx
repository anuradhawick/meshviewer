// One object in the view's list: a name row — colour swatch opening the colour
// popup, name, triangle count, remove (×). The popup holds the hue slider with
// the hex editor below it; every group sits flush with the row edges.

import { signal, Text, View } from "nsh";
import { ColorField, ColorPicker, ColorSlider, Popover } from "nsh/base";
import closeIcon from "../icons/close.svg";
import { triCount } from "../mesh";
import { colorPickerLook } from "../palette";
import { type SceneObject } from "../scene";
import { IconButton } from "./IconButton";

export function ObjectRow(props: { obj: () => SceneObject; onColor: (color: string) => void; onRemove: () => void }) {
  const obj = props.obj;
  const open = signal(false);
  const look = colorPickerLook();
  return (
    <ColorPicker value={obj().color} format="hex" onChange={(e) => props.onColor(e.formatted)} style={{ minWidth: 0 }}>
      <View class="flex-row items-center gap-2 py-1">
        <Popover
          open={open()}
          onOpenChange={({ open: next }) => open.set(next)}
          popupClass={look.popup}
          trigger={
            <View role="button" onPress={() => open.set(!open())} accessibilityLabel={`${obj().name} colour`} class={look.trigger}>
              {/* The swatch's look, but not the interactive ColorSwatch: a pressable
                  child inside the trigger eats the trigger's press in a flex row
                  and the popover never opens (bisected 2026-12-22). */}
              <View testID={`object-color-${obj().id}`} class="size-4 rounded-full border border-foreground/20" style={{ backgroundColor: obj().color }} />
            </View>
          }
        >
          <View testID={`color-popup-${obj().id}`} class="flex-col gap-3 p-3 bg-popover rounded-(--radius)" style={{ width: 220 }}>
            <ColorSlider
              colorSpace="hsb"
              channel="hue"
              fillThumb
              class="w-full h-6 justify-center px-2"
              trackStyle={{ height: 8 }}
              trackClass="rounded-full"
              thumbClass={look.thumb}
              thumbStyle={{ height: 16, width: 16 }}
              accessibilityLabel={`${obj().name} hue`}
            />
            <ColorField
              class={look.field}
              accessibilityLabel={`${obj().name} hex`}
            />
          </View>
        </Popover>
        <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis", minWidth: 0 }}>
          {obj().name}
        </Text>
        <Text class="text-xs text-muted-foreground">{triCount(obj().mesh).toLocaleString()} tris</Text>
        <IconButton label={`Remove ${obj().name}`} icon={closeIcon} onPress={props.onRemove} testID={`remove-object-${obj().id}`} />
      </View>
    </ColorPicker>
  );
}