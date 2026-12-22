// A small text button.

import { Text, View } from "nsh";
import { btnLook } from "../palette";

export function Btn(props: { label: string; onPress: () => void }) {
  return (
    <View role="button" onPress={props.onPress} class={btnLook()}>
      <Text class="text-sm text-foreground">{props.label}</Text>
    </View>
  );
}