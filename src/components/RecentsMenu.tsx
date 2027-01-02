import { signal, windowSize } from "nsh";
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel } from "nsh-ui";
import { basename } from "path";
import historyIcon from "../icons/history.svg";
import type { WindowState } from "../state/window";
import { IconButton } from "./IconButton";

export function RecentsMenu(props: { win: WindowState }) {
  const open = signal(false);
  return (
    <DropdownMenu
      open={open()}
      onOpenChange={(event) => open.set(event.open)}
      align="end"
      contentStyle={{
        width: Math.min(400, windowSize().width - 24),
        maxHeight: Math.max(0, windowSize().height - 80),
      }}
      trigger={<IconButton label="Recent STL files" icon={historyIcon} testID="recents-menu" />}
    >
      <DropdownMenuLabel>Recent STL files</DropdownMenuLabel>
      <If
        when={props.win.preferences.recents.length > 0}
        else={<DropdownMenuItem disabled>No recent STL files</DropdownMenuItem>}
      >
        <Each of={props.win.preferences.recents} key={(path) => path}>
          {(path) => (
            <DropdownMenuItem
              accessibilityLabel={path()}
              description={path()}
              onSelect={() => {
                const selected = path();
                open.set(false);
                void props.win.files.open([selected]);
              }}
            >
              {basename(path())}
            </DropdownMenuItem>
          )}
        </Each>
      </If>
    </DropdownMenu>
  );
}
