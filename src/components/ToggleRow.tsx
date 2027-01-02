// A labelled on/off switch row: the label at the leading edge, the library's
// Switch at the trailing one.

import { Text, View } from "nsh";
import { Switch } from "nsh-ui";

export function ToggleRow(props: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View class="flex-row items-center justify-between py-0.5">
      <Text class="text-sm text-foreground">{props.label}</Text>
      <Switch
        checked={props.checked}
        onChange={({ checked }) => props.onChange(checked)}
        accessibilityLabel={props.label}
      />
    </View>
  );
}
