import { randomUUID } from "crypto";
import { cleanup, mount } from "nsh";
import { Application, Window } from "nsh/desktop";
import { Shell } from "./src/components/Shell";
import { bindShortcuts } from "./src/shortcuts";
import { AppState } from "./src/state/app";
import type { DocumentState } from "./src/state/document";
import type { WindowState } from "./src/state/window";

function App() {
  const app = new AppState();
  const main = app.register("main");
  main.create();

  function move(source: WindowState, doc: DocumentState) {
    if (!source.tabs.includes(doc)) return;
    const destination = openWindow();
    source.detach(doc);
    destination.attach(doc);
  }

  function shell(win: WindowState) {
    return <Shell win={win} move={(doc) => move(win, doc)} />;
  }

  function openWindow() {
    const win = app.register(`win:${randomUUID()}`);
    try {
      // Imperative windows need the defaults declared for main in nsh.json.
      const ref = Window.open(() => shell(win), {
        id: win.id,
        kind: "normal",
        defaultSize: { width: 1100, height: 720 },
        minSize: { width: 560, height: 420 },
      });
      ref.on("close", () => app.close(win));
      return win;
    } catch (error) {
      app.close(win);
      throw error;
    }
  }

  bindShortcuts(app, () => openWindow().create());
  const unsubscribe = Application.on("openFiles", ({ paths }) => app.openFiles(paths, openWindow));
  void app.preferences.init();
  cleanup(() => {
    unsubscribe();
    app.dispose();
  });

  return (
    <Window
      id="main"
      onOpenChange={(event) => {
        if (!event.open) app.close(main);
      }}
    >
      {shell(main)}
    </Window>
  );
}

mount(App);
