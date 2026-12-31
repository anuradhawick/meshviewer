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
    <View class="w-full flex-row gap-1">
      {props.options.map((opt) => {
        const on = opt === props.value;
        return (
          <View role="button" onPress={() => props.onChange(opt)} class={chipLook(on)}>
            <Text
              class={`text-center text-xs ${on ? "text-primary-foreground" : "text-foreground"}`}
              style={{ numberOfLines: 1 }}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              {props.labels?.[opt] ?? opt}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
