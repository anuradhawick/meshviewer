import { signal } from "nsh";

export type DropTarget = "viewport" | "tabs" | `tab:${string}`;

export class StatusState {
  #message = signal("");
  #pending = signal(0);
  #timer?: ReturnType<typeof setTimeout>;
  #disposed = false;

  get message() {
    return this.#message();
  }
  get loading() {
    return this.#pending() > 0;
  }

  clear() {
    clearTimeout(this.#timer);
    this.#message.set("");
  }

  // Also passed to preferences as an error callback.
  readonly show = (text: string) => {
    if (this.#disposed) return;
    this.clear();
    this.#message.set(text);
    if (text) this.#timer = setTimeout(() => this.clear(), 6000);
  };

  async track(work: () => Promise<void>) {
    if (this.#disposed) return;
    this.#pending.update((n) => n + 1);
    try {
      await work();
    } finally {
      if (!this.#disposed) this.#pending.update((n) => n - 1);
    }
  }

  dispose() {
    this.#disposed = true;
    this.clear();
    this.#pending.set(0);
  }
}

export class DragState {
  #active = signal(false);
  #target = signal<DropTarget | null>(null);
  #timer?: ReturnType<typeof setTimeout>;

  get active() {
    return this.#active();
  }
  get target() {
    return this.#target();
  }

  enter(next: DropTarget) {
    clearTimeout(this.#timer);
    this.#active.set(true);
    this.#target.set(next);
  }

  leave(previous: DropTarget) {
    if (this.target !== previous) return;
    this.#target.set(null);
    // Native destinations send leave before enter. Keep feedback until next turn.
    this.#timer = setTimeout(() => this.clear(), 0);
  }

  clear() {
    clearTimeout(this.#timer);
    this.#active.set(false);
    this.#target.set(null);
  }
}
