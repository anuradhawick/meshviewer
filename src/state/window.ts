import { signal } from "nsh";
import type { AppState } from "./app";
import { DocumentState, type MeshSource } from "./document";
import { FileActions } from "./files";
import { DragState, StatusState } from "./ui";

export class WindowState {
  readonly id: string;
  readonly status = new StatusState();
  readonly drag = new DragState();
  readonly preferences: AppState["preferences"];
  readonly files: FileActions;
  #tabs = signal<DocumentState[]>([]);
  #active = signal<DocumentState | null>(null);
  #disposed = false;

  constructor(id: string, app: AppState) {
    this.id = id;
    this.preferences = app.preferences;
    this.files = new FileActions(this, app);
  }

  get tabs(): readonly DocumentState[] {
    return this.#tabs();
  }
  get active() {
    return this.#active();
  }
  get disposed() {
    return this.#disposed;
  }

  select(doc: DocumentState) {
    if (this.tabs.includes(doc)) this.#active.set(doc);
  }

  attach(doc: DocumentState) {
    if (this.disposed || doc.disposed || this.tabs.includes(doc)) return;
    this.#tabs.update((list) => [...list, doc]);
    this.#active.set(doc);
  }

  create(sources: MeshSource[] = []) {
    if (this.disposed) throw new Error("Window closed");
    const doc = new DocumentState(sources);
    this.attach(doc);
    return doc;
  }

  detach(doc: DocumentState) {
    if (!this.tabs.includes(doc)) return;
    const kept = this.tabs.filter((item) => item !== doc);
    if (this.active === doc) this.#active.set(kept.at(-1) ?? null);
    this.#tabs.set(kept);
  }

  close(doc: DocumentState) {
    if (!this.tabs.includes(doc)) return;
    this.detach(doc);
    doc.dispose();
  }

  closeLeft(doc: DocumentState) {
    this.#closeRange(doc, "left");
  }
  closeRight(doc: DocumentState) {
    this.#closeRange(doc, "right");
  }

  #closeRange(doc: DocumentState, side: "left" | "right") {
    const i = this.tabs.indexOf(doc);
    if (i < 0) return;
    const closing = side === "left" ? this.tabs.slice(0, i) : this.tabs.slice(i + 1);
    if (this.active && closing.includes(this.active)) this.select(doc);
    this.#tabs.set(side === "left" ? this.tabs.slice(i) : this.tabs.slice(0, i + 1));
    closing.forEach((item) => item.dispose());
  }

  closeAll() {
    const closing = this.tabs;
    this.#active.set(null);
    this.#tabs.set([]);
    closing.forEach((doc) => doc.dispose());
  }

  dispose() {
    if (this.disposed) return;
    this.#disposed = true;
    this.closeAll();
    this.status.dispose();
    this.drag.clear();
  }
}
