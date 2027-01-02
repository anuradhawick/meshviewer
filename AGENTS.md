# AGENTS.md

Working notes for AI coding agents in this repository. Human-facing docs: `README.md`.

## What this is

Mesh Viewer — a native Linux desktop mesh viewer (OBJ/STL/3MF/PLY/glTF/OFF/STEP) built with
[Native Shell (nsh)](https://nsh.dev): TSX UI rendered by native GTK 4 widgets, mesh parsing and rendering in a Rust
nshm extension (`ext/mesh-native`, wgpu). Not Electron, not a webview.

## Toolchain & commands

The whole toolchain is the single `nsh` CLI (install: `curl -fsSL https://nsh.dev/install.sh | sh`).

```sh
nsh run .        # build + run with hot reload (GTK on Linux)
nsh check        # TypeScript + Rust type checks — run before committing
nsh test         # headless app tests
nsh package --target linux [--format deb|rpm|appimage|flatpak]
./install.sh     # user-level desktop install (see "Desktop integration")
```

- `.nsh/` is generated (types, test runners, build output) and gitignored — never edit or commit it.
  `tsconfig.json` extends `.nsh/tsconfig.json`; keep that contract.
- `nsh run`/`package` strip TS types without checking them; only `nsh check` type-checks.

## Architecture

- **Entry**: `App.tsx` calls `mount()`; the root declares the first window (`<Window id="main">`, which carries the
  `window` block's launch defaults) and hosts the window scenes — once a root declares `<Window>` scenes, the plain
  root's implicit main window is not opened. Desktop windows come from `nsh/desktop`.
- **State**: `App.tsx` creates one `AppState` from `src/state/app.ts` for shared preferences and live window coordination.
  The declared `main` and imperative `win:<uuid>` windows each pass a `WindowState` to their `Shell` through props.
  State classes expose reactive getters over private nsh signals. Read getters inside bindings so they track changes.
  `WindowState` in `src/state/window.ts` owns tabs and selection, with local drag/status (`ui.ts`) and file actions (`files.ts`).
  `DocumentState` in `document.ts` owns stable UUIDs, scene objects, camera, display flags and native mesh lifetimes. Move a document
  with detach/attach, never close it during transfer. Pending additions follow the document. Closing a window
  disposes its remaining documents and timers. Only theme and the last 50 STL paths persist (`preferences.ts`).
- **Models**: `ext/mesh-native/src/lib.rs` (MeshSummary and MeshBounds, exported to TS by JsObject), `src/scene.ts` (scene objects: id/name/colour/mesh, distinct random
  colours by default), `src/camera.ts`.
- **Rendering**: `ext/mesh-native/src/gpu.rs` is the wgpu renderer — perspective, depth testing, shading, wireframe,
  axes, XY plane. Mesh buffers upload once per object; orbit/pan/zoom/display changes update uniforms. Wireframe edges
  are generated in the fragment shader (no CPU projection/sorting); indexed meshes are expanded to triangle vertices
  once on upload (24 GPU bytes per triangle corner). `src/render.ts` draws only the orientation cube on Canvas.
  A GPU adapter is required at runtime.
- **UI**: `src/components/` (drop zones, tab bar, viewport, sidebar, controls); the generic controls (icon buttons,
  segmented choices, switch rows, menus, empty state, shortcut help, object details) are thin compositions over
  **nsh-ui** (NSH's official component library, pinned in `nsh.lock`, needs NSH 0.12); `src/palette.ts` owns theme
  colours and the few looks still drawn by hand (tab strip, drop zones, colour picker, context menu); design tokens
  live in `theme.json` (`cssVars` for theme/light/dark) and reach the UI via Tailwind-style class strings resolved
  natively; nsh-ui components take their looks from the same tokens.
- **Opening files from outside** (double-click, Open With, CLI args): `Application.on("openFiles")` is subscribed in
  `App.tsx`; nsh delivers the launch arguments and system-opened files there as absolute paths.
  On Linux, declaring `fileTypes` makes the runtime build the GTK app with `HANDLES_OPEN`, and GApplication then runs
  the app **once**: a second launch hands its files to the running app and exits (the runtime picks the flag from
  `singleInstance`/`fileTypes`/`schemes` in `nsh-platform-linux/src/app.rs`; there is no opt-out, and macOS/Windows
  also run one instance). An "Open With" burst fills the app's only window while it
  holds nothing loaded (at most one empty document); once that window shows a mesh,
  or with several windows open, each burst opens a window of their own (the rule
  lives in `AppState.openFiles`).

## Desktop integration & packaging

- `nsh.json` drives packaging: `name`, `id` (`com.anuradhawick.meshviewer`), `version`, `build`, `theme`, `window`,
  `icon`, `fileTypes`. `nsh package --target linux` emits `<id>.desktop` + AppStream metainfo; `fileTypes` becomes the
  desktop `MimeType=` line, `icon` becomes the `.desktop` `Icon=`.
- `install.sh` (user-level, no root): payload → `~/.local/opt/<name>`, symlink `~/.local/bin/<runner>`,
  desktop entry → `~/.local/share/applications`, icon → `~/.local/share/icons/hicolor/512x512/apps`. It honours
  `XDG_DATA_HOME`/`XDG_BIN_HOME` and reads the output directory name from `nsh.json`'s `name` (currently `MeshViewer`);
  the packaged runner is renamed after `name` too. `./install.sh --uninstall` removes everything it installed.
- Icon source of truth: `assets/icon.png` (1024×1024 RGBA, transparent bg); `web/icon.png` is the same file.

## Website

`web/` is a dependency-free single page (inline CSS, theme tokens mirrored from `theme.json`);
`.github/workflows/pages.yml` publishes it to GitHub Pages on pushes to `main` touching `web/**`.
First deploy needs the repo's Pages source set to "GitHub Actions".

## Gotchas

- **Browser drag & drop**: dragging a file link from a browser offers `text/x-moz-url`; nsh ≤0.10.1 routed it through
  `web_link()` which accepts only http(s), so `file://` URLs were silently discarded. Fixed upstream in **nsh 0.11.1**
  ([longbridge/nsh#7185](https://github.com/longbridge/nsh/issues/7185), PR #7195): `decode_moz_url` now keeps `file://`
  URLs and routes them to the file-drop path. On 0.11.1+ browser file-link drags work like file-manager drags; on older
  runtimes use the **Open…** picker. Don't "fix" app-side.
- **Narrow windows**: the tab strip scrolls horizontally once tabs overflow it (each tab keeps a
  min width, `TopBar.tsx`); the "+ New Tab" drop hint sits outside the scroller so it stays visible.
- Runtime needs GTK 4.14+ (Ubuntu 24.04+, Debian 13+, Fedora 40+).
- Only theme and the 50 STL recents are persisted; everything else is in-memory by design.
- When changing `nsh.json` keys, remember unknown keys are warnings (left out), not errors — verify with `nsh check`
  and inspect the generated `.nsh/out/<name>/*.desktop` after `nsh package`.
