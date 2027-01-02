// A square icon button: the library's ghost Button, the app's own icon, its
// label as the tooltip and the screen-reader name.

import { Image, type ImageAsset } from "nsh";
import { Button, Tooltip } from "nsh-ui";
import { palette } from "../palette";

export function IconButton(props: {
  label: string;
  icon: ImageAsset;
  /** Omit inside an overlay's `trigger` slot: the overlay owns the trigger press. */
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      accessibilityLabel={props.label}
      testID={props.testID}
      onPress={props.onPress}
      tooltip={<Tooltip>{props.label}</Tooltip>}
    >
      <Image src={props.icon} style={{ width: 18, height: 18, tintColor: palette().text }} />
    </Button>
  );
}
