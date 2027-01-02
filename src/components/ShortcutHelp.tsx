import { keymap, Scroll, signal, Text, View, windowSize } from "nsh";
import { Kbd, Popover } from "nsh-ui";
import infoIcon from "../icons/info.svg";
import { commands } from "../shortcuts";
import { IconButton } from "./IconButton";

function Shortcut(props: { action: string; keys: string }) {
  return (
    <View class="flex-row items-center justify-between">
      <Text class="text-sm text-foreground">{props.action}</Text>
      <Kbd>{props.keys}</Kbd>
    </View>
  );
}

export function ShortcutHelp() {
  const open = signal(false);
  return (
    <Popover
      open={open()}
      onOpenChange={(event) => open.set(event.open)}
      placement="left"
      align="end"
      trigger={
        <IconButton icon={infoIcon} label="Keyboard shortcuts" testID="keyboard-shortcuts" />
      }
    >
      <View class="flex-col p-3 gap-3" style={{ width: 298 }}>
        <Text class="text-sm font-semibold text-foreground">Keyboard shortcuts</Text>
        <Scroll style={{ maxHeight: Math.min(430, windowSize().height - 130) }}>
          <View class="flex-col gap-2 pr-2">
            <Each of={Object.entries(commands)} key={([key]) => key}>
              {(entry) => <Shortcut action={entry()[1]} keys={keymap.label(entry()[0])} />}
            </Each>
            <Shortcut action="Orbit" keys="Arrow keys" />
            <Shortcut action="Pan" keys="Shift + arrows" />
            <Shortcut action="Zoom in" keys="+  or  Ctrl + +" />
            <Shortcut action="Zoom out" keys="−  or  Ctrl + −" />
          </View>
        </Scroll>
      </View>
    </Popover>
  );
}
