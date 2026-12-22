import { signal } from "nsh";

export type DropTarget = "viewport" | "tabs" | `tab:${string}`;

export function UiState() {
  const message = signal("");
  const target = signal<DropTarget | null>(null);
  const dragging = signal(false);
  let dragEndTimer: ReturnType<typeof setTimeout> | undefined;
  function clearDrag() {
    clearTimeout(dragEndTimer);
    dragEndTimer = undefined;
    target.set(null);
    dragging.set(false);
  }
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
      active: () => dragging(),
      target: () => target(),
      enter(next: DropTarget) {
        clearTimeout(dragEndTimer);
        dragEndTimer = undefined;
        dragging.set(true);
        target.set(next);
      },
      leave(previous: DropTarget) {
        if (target() !== previous) return;
        target.set(null);
        // Native destinations send leave before enter. Keep feedback mounted
        // during that handoff; an unmatched leave ends it on the next turn.
        dragEndTimer = setTimeout(clearDrag, 0);
      },
      clear: clearDrag,
    },
    dispose() { clearStatus(); clearDrag(); },
  };
}
