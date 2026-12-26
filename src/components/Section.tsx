// A section header in the side panel.

import { Text } from "nsh";

export function Section(props: { title: string }) {
  return <Text class="mt-3 mb-1 text-xs font-semibold text-muted-foreground">{props.title}</Text>;
}
