import { signal } from "nsh";
import type { AppState } from "../state";
import { DocumentState, type MeshSource } from "./document";
import { FileActions } from "./files";
import { DragState, StatusState } from "./ui";

export class WindowState {
  readonly id: string;
  readonly status = new StatusState();
  readonly drag = new DragState();
  readonly files: FileActions;
  private readonly _tabs = signal<DocumentState[]>([]);
  private readonly _active = signal<DocumentState | null>(null);
  private _disposed = false;

  constructor(id: string, app: AppState) {
    this.id = id;
    this.files = new FileActions(this, app);
  }

  get tabs(): readonly DocumentState[] {
    return this._tabs();
  }
  get active() {
    return this._active();
  }
  get disposed() {
    return this._disposed;
  }

  select(doc: DocumentState) {
    if (this.tabs.includes(doc)) this._active.set(doc);
  }

  attach(doc: DocumentState) {
    if (this.disposed || doc.disposed || this.tabs.includes(doc)) return;
    this._tabs.update((list) => [...list, doc]);
    this._active.set(doc);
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
    if (this.active === doc) this._active.set(kept.at(-1) ?? null);
    this._tabs.set(kept);
  }

  close(doc: DocumentState) {
    if (!this.tabs.includes(doc)) return;
    this.detach(doc);
    doc.dispose();
  }

  closeLeft(doc: DocumentState) {
    this.closeRange(doc, "left");
  }
  closeRight(doc: DocumentState) {
    this.closeRange(doc, "right");
  }

  private closeRange(doc: DocumentState, side: "left" | "right") {
    const i = this.tabs.indexOf(doc);
    if (i < 0) return;
    const closing = side === "left" ? this.tabs.slice(0, i) : this.tabs.slice(i + 1);
    if (this.active && closing.includes(this.active)) this.select(doc);
    this._tabs.set(side === "left" ? this.tabs.slice(i) : this.tabs.slice(0, i + 1));
    closing.forEach((item) => item.dispose());
  }

  closeAll() {
    const closing = this.tabs;
    this._active.set(null);
    this._tabs.set([]);
    closing.forEach((doc) => doc.dispose());
  }

  dispose() {
    if (this.disposed) return;
    this._disposed = true;
    this.closeAll();
    this.status.dispose();
    this.drag.clear();
  }
}
