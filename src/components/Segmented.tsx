// A row of small mutually exclusive choices (the sidebar's chip controls).

import { Text, View } from "nsh";
import { chipLook } from "../palette";

export function Segmented<T extends string>(props: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  return (
    <View class="flex-row gap-1">
      {props.options.map((opt) => {
        const on = opt === props.value;
        return (
          <View role="button" onPress={() => props.onChange(opt)} class={chipLook(on)}>
            <Text class={on ? "text-xs text-primary-foreground" : "text-xs text-foreground"}>
              {props.labels?.[opt] ?? opt}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
