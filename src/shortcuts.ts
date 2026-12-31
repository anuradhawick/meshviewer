import { keymap } from "nsh";
import { focusedWindow } from "nsh/desktop";
import type { AppState } from "./state/app";

export const commands = {
  "ctrl+t": "New tab",
  "ctrl+n": "New window",
  "ctrl+w": "Close tab",
  "ctrl+tab": "Next tab",
  "ctrl+shift+tab": "Previous tab",
  "ctrl+o": "Open file",
  "ctrl+shift+o": "Add to view",
  "ctrl+r": "Reload tab",
  "ctrl+0": "Reset zoom",
  home: "Reset view",
};

// Register once at the app root. Resolve the window and tab at keypress time.
export function bindShortcuts(app: AppState, openWindow: () => void) {
  const win = () => app.windowById(focusedWindow()?.id);
  const doc = () => win()?.active;

  function nextTab(direction: number) {
    const window = win();
    if (!window?.active) return;
    const tabs = window.tabs;
    const index = tabs.indexOf(window.active);
    window.select(tabs[(index + direction + tabs.length) % tabs.length]);
  }

  const actions: Record<keyof typeof commands, () => void> = {
    "ctrl+t": () => win()?.create(),
    "ctrl+n": openWindow,
    "ctrl+o": () => win()?.files.pick(),
    "ctrl+shift+o": () => {
      const window = win();
      window?.files.pickInto(window.active);
    },
    "ctrl+w": () => {
      const window = win();
      if (window?.active) window.close(window.active);
    },
    "ctrl+tab": () => nextTab(1),
    "ctrl+shift+tab": () => nextTab(-1),
    "ctrl+r": () => {
      const window = win();
      if (window?.active) void window.files.reload(window.active);
    },
    "ctrl+0": () => doc()?.resetZoom(),
    home: () => doc()?.resetView(),
  };
  keymap.bind(actions, { when: "notEditing" });

  const zoomIn = () => doc()?.zoomBy(1.2);
  const zoomOut = () => doc()?.zoomBy(1 / 1.2);
  keymap.bind({
    plus: zoomIn,
    "shift+plus": zoomIn,
    "ctrl+plus": zoomIn,
    "ctrl+shift+plus": zoomIn,
    minus: zoomOut,
    "ctrl+minus": zoomOut,
    left: () => doc()?.orbit(-0.1, 0),
    right: () => doc()?.orbit(0.1, 0),
    up: () => doc()?.orbit(0, -0.1),
    down: () => doc()?.orbit(0, 0.1),
    "shift+left": () => doc()?.pan(-24, 0),
    "shift+right": () => doc()?.pan(24, 0),
    "shift+up": () => doc()?.pan(0, -24),
    "shift+down": () => doc()?.pan(0, 24),
  }, { when: "notEditing", repeat: true });
}
