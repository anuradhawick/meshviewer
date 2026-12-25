// Picker, drop and history actions all use this one load-and-attach path.
import { basename, normalize } from "path";
import { MeshNative } from "mesh-native";
import { loadMeshAt } from "../io";
import { triCount } from "../mesh";
import { type TabsState, type MeshSource } from "./tabs";
import { type PreferencesState } from "./preferences";
import { UiState } from "./ui";

export type FileDestination =
  | { kind: "new-tabs"; owner: string }
  | { kind: "tab"; id: string | null; owner: string };

function errorMessage(error: unknown): string {
  if ((error as { code?: string })?.code === "ENOENT")
    return "file no longer exists";
  return error instanceof Error ? error.message : String(error);
}

export function FileActions(
  tabs: ReturnType<typeof TabsState>,
  preferences: ReturnType<typeof PreferencesState>,
  status: ReturnType<typeof UiState>["status"],
) {
  async function open(
    paths: readonly string[],
    destination: FileDestination,
  ) {
    const sources: MeshSource[] = [];

    for (const input of paths) {
      const path = normalize(input);
      try {
        status.startLoading();
        const source = { path, mesh: await loadMeshAt(path) };
        if (destination.kind === "new-tabs") {
          // An empty lone tab in the destination window is the same as no
          // tab at all: open the file in it.
          const docs = tabs.items().filter((doc) => doc.owner() === destination.owner);
          const empty =
            docs.length === 1 && docs[0].objects().length === 0
              ? docs[0]
              : null;
          if (empty) tabs.addMeshes(empty.id, [source], destination.owner);
          else tabs.create([source], destination.owner);
          status.clear();
          void preferences.remember(path);
        } else {
          sources.push(source);
        }
      } catch (error) {
        status.show(`Could not open ${basename(path)}: ${errorMessage(error)}`);
      } finally {
        status.stopLoading();
      }
    }
    status.startLoading();
    if (destination.kind === "tab" && tabs.addMeshes(destination.id, sources, destination.owner)) {
      const triangles = sources.reduce(
        (sum, source) => sum + triCount(source.mesh),
        0,
      );
      status.show(
        `Added ${sources.length} mesh${sources.length === 1 ? "" : "es"} to the view — ${triangles.toLocaleString()} triangles more`,
      );
      for (const { path } of sources) void preferences.remember(path);
    }
    status.stopLoading();
  }

  function drop(uris: readonly string[], destination: FileDestination) {
    const paths = uris
      .filter((uri) => uri.startsWith("file://"))
      .map((uri) => {
        try {
          return decodeURIComponent(uri.slice(7));
        } catch {
          return uri.slice(7);
        }
      });
    return open(paths, destination);
  }

  async function pick(destination: FileDestination) {
    try {
      const paths = await MeshNative.pickFiles();
      if (destination.kind === "tab") return await open(paths, destination);
      // Preserve Open's existing-tab behaviour; drops and recents allow copies.
      for (const input of paths) {
        const path = normalize(input);
        const existing = tabs
          .items()
          .filter((doc) => doc.owner() === destination.owner)
          .find((doc) => doc.objects().some((object) => object.path === path));
        if (existing) {
          tabs.select(destination.owner, existing.id);
          void preferences.remember(path);
        } else {
          await open([path], destination);
        }
      }
    } catch (error) {
      status.show(`Could not open file picker: ${errorMessage(error)}`);
    }
  }

  return { open, drop, pick };
}
