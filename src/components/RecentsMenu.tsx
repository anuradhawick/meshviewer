import { signal, Text, windowSize } from "nsh";
import { Menu, MenuItem } from "nsh/base";
import { basename } from "path";
import historyIcon from "../icons/history.svg";
import { recentMenuLook } from "../palette";
import type { ShellProps } from "./Shell";
import { IconButton } from "./IconButton";

export function RecentsMenu(props: Pick<ShellProps, "win" | "preferences">) {
  const open = signal(false);
  const look = recentMenuLook();
  return (
    <Menu
      open={open()}
      onOpenChange={(event) => open.set(event.open)}
      align="end"
      popupClass={look.popup}
      popupStyle={{
        width: Math.min(400, windowSize().width - 24),
        maxHeight: Math.max(0, windowSize().height - 80),
      }}
      trigger={
        <IconButton
          label="Recent STL files"
          icon={historyIcon}
          testID="recents-menu"
          onPress={() => open.set(!open())}
        />
      }
    >
      <Text class="px-3 py-2 text-xs font-semibold text-muted-foreground">Recent STL files</Text>
      <If
        when={props.preferences.recents.length > 0}
        else={
          <MenuItem disabled class={look.row}>
            <Text class="text-sm text-muted-foreground">No recent STL files</Text>
          </MenuItem>
        }
      >
        <Each of={props.preferences.recents} key={(path) => path}>
          {(path) => (
            <MenuItem
              class={look.row}
              testID={`recent-file-${encodeURIComponent(path())}`}
              accessibilityLabel={path()}
              onSelect={() => {
                const selected = path();
                open.set(false);
                void props.win.files.open([selected]);
              }}
            >
              <Text
                class="text-sm text-popover-foreground"
                style={{ numberOfLines: 1, textOverflow: "ellipsis" }}
              >
                {basename(path())}
              </Text>
              <Text
                class="text-xs text-muted-foreground"
                style={{ numberOfLines: 1, textOverflow: "ellipsis" }}
              >
                {path()}
              </Text>
            </MenuItem>
          )}
        </Each>
      </If>
    </Menu>
  );
}
