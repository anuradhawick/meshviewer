// A labelled on/off switch row.

import { Text, View } from "nsh";
import { Switch } from "nsh/base";
import { rowLook, switchLook } from "../palette";

export function ToggleRow(props: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const look = switchLook();
  return (
    <View class={rowLook()}>
      <Text class="text-sm text-foreground">{props.label}</Text>
      <Switch
        checked={props.checked}
        onChange={(e) => props.onChange(e.checked)}
        accessibilityLabel={props.label}
        trackClass={look.trackClass}
        thumbClass={look.thumbClass}
      />
    </View>
  );
}
