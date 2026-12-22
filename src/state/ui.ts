import { signal } from "nsh";

export type DropTarget = "viewport" | "tabs" | `tab:${string}`;

export function UiState() {
  const status = StatusState();
  const drag = DragState();

  function dispose() {
    status.clear();
    drag.clear();
  }

  return { status, drag, dispose };
}

function StatusState() {
  const message = signal("");
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clear() {
    clearTimeout(timer);
    message.set("");
  }

  function show(text: string) {
    clear();
    message.set(text);
    if (text) timer = setTimeout(clear, 6000);
  }

  return { message, show, clear };
}

function DragState() {
  const active = signal(false);
  const target = signal<DropTarget | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clear() {
    clearTimeout(timer);
    target.set(null);
    active.set(false);
  }

  function enter(next: DropTarget) {
    clearTimeout(timer);
    active.set(true);
    target.set(next);
  }

  function leave(previous: DropTarget) {
    if (target() !== previous) return;
    target.set(null);
    // Native destinations send leave before enter. End feedback next turn
    // unless the next destination cancels this timer in enter().
    timer = setTimeout(clear, 0);
  }

  return { active, target, enter, leave, clear };
}
