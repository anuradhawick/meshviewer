import { randomUUID } from "crypto";
import { basename, isAbsolute, normalize } from "path";
import { fileURLToPath } from "url";
import { MeshNative } from "mesh-native";
import type { MeshSource, DocumentState } from "./document";
import type { AppState } from "./app";
import type { WindowState } from "./window";

function errorMessage(error: unknown): string {
  if ((error as { code?: string })?.code === "ENOENT") return "file no longer exists";
  return error instanceof Error ? error.message : String(error);
}

function pathsOf(uris: readonly string[]) {
  const paths: string[] = [];
  for (const uri of uris) {
    if (isAbsolute(uri)) {
      paths.push(uri);
    } else if (/^file:\/\//i.test(uri)) {
      try {
        paths.push(fileURLToPath(uri));
      } catch {
        // Ignore invalid file URLs without dropping the other files in the batch.
      }
    }
  }
  return paths;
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

  open(paths: readonly string[], target = this.#win.active) {
    return this.#run(paths, target);
  }

  openTabs(paths: readonly string[]) {
    return this.#run(paths);
  }

  async pick() {
    const target = this.#win.active;
    try {
      const paths = await MeshNative.pickFiles();
      await this.open(paths, target);
    } catch (error) {
      this.#destination(target)?.status.show(`Could not open file picker: ${errorMessage(error)}`);
    }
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
            const mesh = await MeshNative.load(path, randomUUID());
            if (doc.replaceMesh(id, mesh)) count++;
            else MeshNative.dropMesh(mesh.id);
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

  drop(uris: readonly string[]) {
    return this.openTabs(pathsOf(uris));
  }
  dropInto(uris: readonly string[], doc: DocumentState | null) {
    return this.open(pathsOf(uris), doc);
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
    const triangles = sources.reduce((sum, s) => sum + s.mesh.triangleCount, 0);
    owner.status.show(
      `Added ${sources.length} mesh${sources.length === 1 ? "" : "es"} to the view — ${triangles.toLocaleString()} triangles more`,
    );
    for (const { path } of sources) void this.#app.preferences.remember(path, owner.status.show);
  }

  // Omitted target opens separate tabs. Null adds a batch to an empty window.
  async #run(paths: readonly string[], target?: DocumentState | null) {
    const start = this.#destination(target);
    if (!start || !paths.length) return;
    await start.status.track(async () => {
      const sources: MeshSource[] = [];
      let failure = "";
      for (const input of paths) {
        if (target?.disposed || (!target && this.#win.disposed)) break;
        const path = normalize(input);
        try {
          const source = { path, mesh: await MeshNative.load(path, randomUUID()) };
          if (target !== undefined) sources.push(source);
          else if (this.#win.disposed) MeshNative.dropMesh(source.mesh.id);
          else {
            this.#openOne(source);
            this.#win.status.clear();
            void this.#app.preferences.remember(path, this.#win.status.show);
          }
        } catch (error) {
          failure = `Could not open ${basename(path)}: ${errorMessage(error)}`;
        }
      }

      const owner = this.#destination(target);
      if (!owner) {
        for (const { mesh } of sources) MeshNative.dropMesh(mesh.id);
        return;
      }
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
}
