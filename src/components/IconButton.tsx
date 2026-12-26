// A square icon button: the icon tinted with the theme's foreground; its label
// is the tooltip and the screen-reader name.

import { Image, type ImageAsset, Text, View } from "nsh";
import { Tooltip } from "nsh/base";
import { iconBtnLook, palette, tooltipLook } from "../palette";

export function IconButton(props: {
  label: string;
  icon: ImageAsset;
  onPress: () => void;
  testID?: string;
}) {
  const tip = tooltipLook();
  return (
    <View
      role="button"
      onPress={props.onPress}
      class={iconBtnLook()}
      testID={props.testID}
      tooltip={
        <Tooltip class={tip.bubble}>
          <Text class={tip.label}>{props.label}</Text>
        </Tooltip>
      }
      accessibilityLabel={props.label}
    >
      <Image src={props.icon} style={{ width: 18, height: 18, tintColor: palette().text }} />
    </View>
  );
}
