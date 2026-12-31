// One object in the view's list: a name row — colour swatch opening the colour
// popup, name, info, remove (×). The popup holds the hue slider with
// the hex editor below it; every group sits flush with the row edges.

import { signal, Text, View } from "nsh";
import { ColorField, ColorPicker, ColorSlider, Popover, Tooltip } from "nsh/base";
import closeIcon from "../icons/close.svg";
import eyeIcon from "../icons/eye.svg";
import hiddenIcon from "../icons/eye_off.svg";
import { colorPickerLook, tooltipLook } from "../palette";
import { type SceneObject } from "../scene";
import { IconButton } from "./IconButton";
import { ObjectInfo } from "./ObjectInfo";

export function ObjectRow(props: {
  obj: () => SceneObject;
  onColor: (color: string) => void;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const obj = props.obj;
  const open = signal(false);
  const look = colorPickerLook();
  const tip = tooltipLook();
  return (
    <ColorPicker
      value={obj().color}
      format="hex"
      onChange={(e) => props.onColor(e.formatted)}
      style={{ minWidth: 0 }}
    >
      <View class="flex-row items-center gap-1 py-1">
        <IconButton
          label={`${obj().visible ? "Hide" : "Show"} ${obj().name}`}
          icon={obj().visible ? eyeIcon : hiddenIcon}
          onPress={props.onToggle}
          testID={`toggle-object-${obj().id}`}
        />
        <Popover
          open={open()}
          onOpenChange={({ open: next }) => open.set(next)}
          popupClass={look.popup}
          trigger={
            <View
              role="button"
              onPress={() => open.set(!open())}
              accessibilityLabel={`${obj().name} colour`}
              class={look.trigger}
            >
              <View
                testID={`object-color-${obj().id}`}
                class="size-4 rounded-full border border-foreground/20"
                style={{ backgroundColor: obj().color }}
              />
            </View>
          }
        >
          <View
            testID={`color-popup-${obj().id}`}
            class="flex-col gap-3 p-3 bg-popover rounded-(--radius)"
            style={{ width: 220 }}
          >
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
            <ColorField class={look.field} accessibilityLabel={`${obj().name} hex`} />
          </View>
        </Popover>
        <Text
          class="flex-1 text-sm text-foreground"
          style={{ numberOfLines: 1, textOverflow: "ellipsis", minWidth: 0 }}
          tooltip={
            <Tooltip class={tip.bubble}>
              <Text class={tip.label}>{obj().name}</Text>
            </Tooltip>
          }
        >
          {obj().name}
        </Text>
        <ObjectInfo obj={obj} />
        <IconButton
          label={`Remove ${obj().name}`}
          icon={closeIcon}
          onPress={props.onRemove}
          testID={`remove-object-${obj().id}`}
        />
      </View>
    </ColorPicker>
  );
}
