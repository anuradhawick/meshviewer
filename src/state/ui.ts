import { signal } from "nsh";

export type DropTarget = "viewport" | "tabs" | `tab:${string}`;

export class StatusState {
  private readonly _message = signal("");
  private readonly pending = signal(0);
  private timer?: ReturnType<typeof setTimeout>;
  private disposed = false;

  get message() {
    return this._message();
  }
  get loading() {
    return this.pending() > 0;
  }

  clear() {
    clearTimeout(this.timer);
    this._message.set("");
  }

  // Also passed to preferences as an error callback.
  readonly show = (text: string) => {
    if (this.disposed) return;
    this.clear();
    this._message.set(text);
    if (text) this.timer = setTimeout(() => this.clear(), 6000);
  };

  async track(work: () => Promise<void>) {
    if (this.disposed) return;
    this.pending.update((n) => n + 1);
    try {
      await work();
    } finally {
      if (!this.disposed) this.pending.update((n) => n - 1);
    }
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.pending.set(0);
  }
}

export class DragState {
  private readonly _active = signal(false);
  private readonly _target = signal<DropTarget | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  get active() {
    return this._active();
  }
  get target() {
    return this._target();
  }

  enter(next: DropTarget) {
    clearTimeout(this.timer);
    this._active.set(true);
    this._target.set(next);
  }

  leave(previous: DropTarget) {
    if (this.target !== previous) return;
    this._target.set(null);
    // Native destinations send leave before enter. Keep feedback until next turn.
    this.timer = setTimeout(() => this.clear(), 0);
  }

  clear() {
    clearTimeout(this.timer);
    this._active.set(false);
    this._target.set(null);
  }
}
