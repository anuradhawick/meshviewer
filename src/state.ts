import { Preferences } from "./state/preferences";
import { WindowState } from "./state/window";
import type { DocumentState } from "./state/document";

export type { DocumentState } from "./state/document";
export type { WindowState } from "./state/window";

export class AppState {
  private readonly live = new Map<string, WindowState>();
  readonly preferences = new Preferences((message) => {
    const win = this.live.get("main") ?? this.live.values().next().value;
    win?.status.show(message);
  });

  locate(doc: DocumentState) {
    for (const win of this.live.values()) if (win.tabs.includes(doc)) return win;
  }

  register(id: string) {
    const win = new WindowState(id, this);
    this.live.set(id, win);
    return win;
  }

  close(win: WindowState) {
    this.live.delete(win.id);
    win.dispose();
  }

  openFiles(paths: string[], openWindow: () => WindowState) {
    const sole = this.live.size === 1 ? this.live.values().next().value : undefined;
    const fill = sole && sole.tabs.length <= 1 && !sole.tabs[0]?.objects.length;
    return (fill ? sole : openWindow()).files.open(paths);
  }

  dispose() {
    for (const win of this.live.values()) this.close(win);
  }
}
