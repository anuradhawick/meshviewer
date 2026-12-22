// The status line under the viewport.

import { Text, View } from "nsh";
import { appState } from "../state";

export function StatusBar() {
  return (
    <View testID="statusbar" class="border-t border-foreground/10 px-3 py-0.5" style={{ minHeight: 22 }}>
      <Text class="text-xs text-foreground">{appState.ui.status.message()}</Text>
    </View>
  );
}