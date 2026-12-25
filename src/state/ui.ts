import { computed, signal } from "nsh";

export type DropTarget = "viewport" | "tabs" | `tab:${string}`;

export function UiState() {
  const status = StatusState();
  const drag = DragState();

  function dispose() {
    status.clear();
    drag.clearAll();
  }

  return { status, drag, dispose };
}

function StatusState() {
  const message = signal("");
  const pendingCount = signal(0);
  const loading = computed(() => pendingCount() !== 0);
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

  function startLoading() {
    pendingCount.update((x) => x + 1);
  }

  function stopLoading() {
    pendingCount.update((x) => x - 1);
  }

  return { message, show, clear, loading, startLoading, stopLoading };
}

function DragState() {
  // One feedback record per window: a file drag paints hints only in the
  // window the pointer is over, so each window keeps its own record.
  const records = signal<Record<string, { active: boolean; target: DropTarget | null }>>({});
  const timers: Record<string, ReturnType<typeof setTimeout>> = {};

  function record(winId: string) {
    return records()[winId] ?? { active: false, target: null };
  }

  function active(winId: string) {
    return record(winId).active;
  }

  function target(winId: string) {
    return record(winId).target;
  }

  function set(winId: string, next: { active: boolean; target: DropTarget | null }) {
    records.update((map) => ({ ...map, [winId]: next }));
  }

  function enter(winId: string, next: DropTarget) {
    clearTimeout(timers[winId]);
    set(winId, { active: true, target: next });
  }

  function leave(winId: string, previous: DropTarget) {
    if (target(winId) !== previous) return;
    set(winId, { active: record(winId).active, target: null });
    // Native destinations send leave before enter. End feedback next turn
    // unless the next destination cancels this timer in enter().
    clearTimeout(timers[winId]);
    timers[winId] = setTimeout(() => clear(winId), 0);
  }

  function clear(winId: string) {
    clearTimeout(timers[winId]);
    delete timers[winId];
    records.update((map) => {
      const next = { ...map };
      delete next[winId];
      return next;
    });
  }

  function clearAll() {
    Object.keys(timers).forEach(clear);
    records.set({});
  }

  return { active, target, enter, leave, clear, clearAll };
}
