import { signal } from "nsh";

export type DropTarget = "viewport" | "tabs" | `tab:${string}`;

export function UiState() {
  const message = signal("");
  const target = signal<DropTarget | null>(null);
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  function clearStatus() {
    clearTimeout(statusTimer);
    statusTimer = undefined;
    message.set("");
  }
  return {
    status: {
      message: () => message(),
      clear: clearStatus,
      show(text: string) {
        clearStatus();
        message.set(text);
        if (text) statusTimer = setTimeout(clearStatus, 6000);
      },
    },
    drag: {
      target: () => target(),
      enter: (next: DropTarget) => target.set(next),
      leave: (previous: DropTarget) => { if (target() === previous) target.set(null); },
      clear: () => target.set(null),
    },
    dispose() { clearStatus(); target.set(null); },
  };
}
