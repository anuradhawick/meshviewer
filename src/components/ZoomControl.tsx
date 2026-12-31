import { Text, View } from "nsh";
import { MAX_ZOOM } from "../camera";

export function ZoomControl(props: { compact: boolean; zoom: number; zoomTo: (level: number) => void }) {
  const travel = () => props.compact ? 28 : 48;
  const centre = () => travel() + 28;
  const percent = () => Math.round(props.zoom * 100);
  const offset = () => -travel() * Math.log(props.zoom) / Math.log(MAX_ZOOM);

  function move(y: number) {
    const position = Math.max(-1, Math.min(1, (centre() - y) / travel()));
    props.zoomTo(MAX_ZOOM ** position);
  }

  return (
    <View class="flex-col items-center gap-1">
      <View
        testID="zoom-control"
        accessibilityLabel={`Zoom ${percent()}%`}
        class="items-center justify-between rounded-full border border-border bg-background/90 py-1"
        style={{
          width: 32,
          height: centre() * 2,
          cursor: "ns-resize",
          pointerEvents: "box-only",
        }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          move(e.locationY);
          return true;
        }}
        onResponderMove={(e) => move(e.locationY)}
        onResponderTerminationRequest={() => false}
        onResponderRelease={(e) => move(e.locationY)}
      >
        <Text class="text-sm font-semibold text-foreground">+</Text>
        <View class="w-0.5 rounded-full bg-foreground/30" style={{ height: travel() * 2 }} />
        <Text class="text-sm font-semibold text-foreground">−</Text>
        <View class="absolute h-px w-5 bg-foreground/40" style={{ top: centre() - 1 }} />
        <View
          testID="zoom-thumb"
          class="absolute size-3 rounded-full bg-primary"
          style={{ top: centre() - 7 + offset() }}
        />
      </View>
      <Text testID="zoom-percent" class="text-xs font-semibold text-foreground">
        {`${percent()}%`}
      </Text>
    </View>
  );
}
