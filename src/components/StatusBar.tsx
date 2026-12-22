// The status line under the viewport.

import { Text, View } from "nsh";
import { statusMsg } from "../state";

export function StatusBar() {
  // statusMsg() must be read inside the JSX: a component body runs once, so a
  // body-level const would snapshot the initial "" and never update. Read this
  // way the message renders on both headless and the real GTK target (verified
  // 2026-12-21). Note: setStatus auto-clears 6 s after the last message.
  return (
    <View testID="statusbar" class="border-t border-foreground/10 px-3 py-0.5" style={{ minHeight: 22 }}>
      <Text class="text-xs text-foreground">{statusMsg()}</Text>
    </View>
  );
}