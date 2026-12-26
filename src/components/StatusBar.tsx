// The status line under the viewport.

import {
  Animated,
  createAnimatedValue,
  effect,
  reduceMotion,
  Text,
  View,
} from "nsh";
import type { StatusState } from "../state/ui";
import { Progress } from "nsh/base";

export function StatusBar(props: { status: StatusState }) {
  const sweep = createAnimatedValue(220 / 3);
  effect(() => {
    if (!props.status.loading || reduceMotion()) {
      sweep.set(220 / 3);
      return;
    }
    const animation = Animated.keyframes(sweep, {
      keyframes: [0, (220 * 2) / 3],
      duration: 900,
      direction: "alternate",
      iterations: "infinite",
    });
    void animation.start();
    return () => animation.stop();
  });

  return (
    <View
      testID="statusbar"
      class="flex-row items-center justify-between gap-3 border-t border-foreground/10 px-3 py-0.5"
      style={{ minHeight: 22 }}
    >
      <Text class="flex-1 text-xs text-foreground">
        {props.status.message ||
          (props.status.loading ? "Loading meshes…" : "")}
      </Text>
      <If when={props.status.loading}>
        <Progress
          testID="loading-progress"
          indeterminate
          accessibilityLabel="Loading meshes"
          style={{ width: 220, flexShrink: 0 }}
          trackClass="h-1 overflow-hidden rounded-full bg-foreground/10"
          indicatorStyle={{ transform: [{ translateX: sweep }] }}
          indicatorClass="h-full w-1/3 rounded-full bg-primary"
        />
      </If>
    </View>
  );
}
