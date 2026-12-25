// Windows opened on demand: "Open in New Window" and system "Open With"
// bursts that get a window of their own. Each window gets a unique id, so
// Window.open never focuses an existing one by accident; closing a window
// retires the documents it owns.
import { randomUUID } from "crypto";
import { Window } from "nsh/desktop";
import { Shell } from "../components/Shell";
import { appState } from "../state";

/** The id of the window the root declares (App.tsx); it carries the
 * nsh.json `window` block's launch defaults. */
export const MAIN_WINDOW_ID = "main";

// Mirrors nsh.json's `window` block: the manifest supplies these to the
// declared main window, Window.open windows need them spelled out.
const windowOptions = {
  kind: "normal" as const,
  defaultSize: { width: 1100, height: 720 },
  minSize: { width: 560, height: 420 },
};

/** Opens a viewer window and returns its id. Closing it retires its docs. */
export function openViewerWindow(): string {
  const winId = `win:${randomUUID()}`;
  const ref = Window.open(() => <Shell winId={winId} />, {
    id: winId,
    ...windowOptions,
  });
  ref.on("close", () => appState.tabs.retireWindow(winId));
  return winId;
}

/** Moves a document to a fresh window of its own. The window it leaves
 * stays open (possibly empty). */
export function openInNewWindow(docId: string) {
  const winId = openViewerWindow();
  appState.tabs.moveTo(docId, winId);
}