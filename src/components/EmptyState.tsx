// The home page: a drop target and a clean starting point while no view is open.

import { Text, View } from "nsh";
import { MESH_EXTENSIONS } from "../mesh";

export function EmptyState() {
  return (
    <View class="flex-1 items-center justify-center gap-2 p-6">
      <Text class="text-lg text-foreground">Drop mesh files here to add them to the view</Text>
      <Text class="text-sm text-muted-foreground">
        Supported: {MESH_EXTENSIONS.join(", ").toUpperCase()} — or use “Open…” above
      </Text>
    </View>
  );
}
