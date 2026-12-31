import { basename, normalize } from "path";
import { MeshNative } from "mesh-native";
import { loadMeshAt } from "../io";
import { triCount } from "../mesh";
import type { MeshSource, DocumentState } from "./document";
import type { AppState } from "./app";
import type { WindowState } from "./window";

function errorMessage(error: unknown): string {
  if ((error as { code?: string })?.code === "ENOENT") return "file no longer exists";
  return error instanceof Error ? error.message : String(error);
}

function pathsOf(uris: readonly string[]) {
  return uris
    .filter((uri) => uri.startsWith("file://"))
    .map((uri) => {
      try {
        return decodeURIComponent(uri.slice(7));
      } catch {
        return uri.slice(7);
      }
    });
}

// A reload follows its document across windows.
const reloading = new WeakSet<DocumentState>();

export class FileActions {
  #win: WindowState;
  #app: AppState;

  constructor(win: WindowState, app: AppState) {
    this.#win = win;
    this.#app = app;
  }

  open(paths: readonly string[]) {
    return this.#run(paths);
  }
  add(paths: readonly string[], doc: DocumentState | null) {
    return this.#run(paths, doc);
  }
  async reload(doc: DocumentState) {
    if (doc.disposed || !doc.objects.length || reloading.has(doc)) return;
    reloading.add(doc);
    try {
      await this.#win.status.track(async () => {
        // Read sequentially to bound peak memory, without retaining old mesh buffers.
        const sources = doc.objects.map(({ id, path }) => ({ id, path }));
        const failures: string[] = [];
        let count = 0;
        for (const { id, path } of sources) {
          if (doc.disposed) return;
          if (!doc.objects.some((obj) => obj.id === id)) continue;
          try {
            if (doc.replaceMesh(id, await loadMeshAt(path))) count++;
          } catch (error) {
            failures.push(basename(path));
            console.warn("Cannot reload", path, error);
          }
        }
        const summary = `Reloaded ${count} of ${sources.length} ${sources.length === 1 ? "mesh" : "meshes"}`;
        this.#destination(doc)?.status.show(
          failures.length
            ? `${summary}. Kept existing geometry for ${failures.join(", ")}`
            : summary,
        );
      });
    } finally {
      reloading.delete(doc);
    }
  }

  pick() {
    return this.#choose();
  }
  pickInto(doc: DocumentState | null) {
    return this.#choose(doc);
  }
  drop(uris: readonly string[]) {
    return this.open(pathsOf(uris));
  }
  dropInto(uris: readonly string[], doc: DocumentState | null) {
    return this.add(pathsOf(uris), doc);
  }

  // A captured document can move while a picker or parser is pending.
  #destination(doc?: DocumentState | null) {
    if (doc) return doc.disposed ? undefined : this.#app.locate(doc);
    return this.#win.disposed ? undefined : this.#win;
  }

  #openOne(source: MeshSource) {
    const tabs = this.#win.tabs;
    if (tabs.length === 1 && !tabs[0].objects.length) tabs[0].add([source]);
    else this.#win.create([source]);
  }

  #addBatch(owner: WindowState, target: DocumentState | null, sources: MeshSource[]) {
    if (target) {
      target.add(sources);
      owner.select(target);
    } else {
      owner.create(sources);
    }
    const triangles = sources.reduce((sum, s) => sum + triCount(s.mesh), 0);
    owner.status.show(
      `Added ${sources.length} mesh${sources.length === 1 ? "" : "es"} to the view — ${triangles.toLocaleString()} triangles more`,
    );
    for (const { path } of sources) void this.#app.preferences.remember(path, owner.status.show);
  }

  #selectExisting(path: string) {
    const existing = this.#win.tabs.find((doc) => doc.objects.some((obj) => obj.path === path));
    if (!existing) return false;
    this.#win.select(existing);
    void this.#app.preferences.remember(path, this.#win.status.show);
    return true;
  }

  // Omitted target opens separate tabs. Null adds a batch to an empty window.
  async #run(paths: readonly string[], target?: DocumentState | null, reuse = false) {
    const start = this.#destination(target);
    if (!start || !paths.length) return;
    await start.status.track(async () => {
      const sources: MeshSource[] = [];
      let failure = "";
      for (const input of paths) {
        if (target?.disposed || (!target && this.#win.disposed)) return;
        const path = normalize(input);
        try {
          if (reuse && this.#selectExisting(path)) continue;
          const source = { path, mesh: await loadMeshAt(path) };
          if (target !== undefined) sources.push(source);
          else if (!this.#win.disposed) {
            this.#openOne(source);
            this.#win.status.clear();
            void this.#app.preferences.remember(path, this.#win.status.show);
          }
        } catch (error) {
          failure = `Could not open ${basename(path)}: ${errorMessage(error)}`;
        }
      }

      const owner = this.#destination(target);
      if (!owner) return;
      if (target !== undefined && sources.length) {
        try {
          this.#addBatch(owner, target, sources);
        } catch (error) {
          failure = `Could not add meshes: ${errorMessage(error)}`;
        }
      }
      if (failure) owner.status.show(failure);
    });
  }

  async #choose(target?: DocumentState | null) {
    try {
      const paths = await MeshNative.pickFiles();
      await this.#run(paths, target, target === undefined);
    } catch (error) {
      this.#destination(target)?.status.show(`Could not open file picker: ${errorMessage(error)}`);
    }
  }
}
