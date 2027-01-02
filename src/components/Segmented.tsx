// A row of small mutually exclusive choices (the sidebar's chip controls).

import { ToggleGroup, ToggleGroupItem } from "nsh-ui";

export function Segmented<T extends string>(props: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  return (
    <ToggleGroup
      class="w-full"
      size="sm"
      value={[props.value]}
      onChange={({ value }) => value[0] && props.onChange(value[0] as T)}
    >
      {props.options.map((opt) => (
        <ToggleGroupItem value={opt} class="flex-1 min-w-0">
          {props.labels?.[opt] ?? opt}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
