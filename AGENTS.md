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
nsh test         # headless app tests (none committed yet; fixtures in src/testFixtures.ts)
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
- **State**: `src/state.ts` exposes the `appState` singleton; components read `appState.tabs`, `.preferences`,
  `.ui` and `.files`. `src/state/` holds tabs + mesh lifetimes (`tabs.ts`), on-demand window creation
  (`windows.ts`), persisted prefs (`preferences.ts`: theme + last 50 STL paths only), transient UI state (`ui.ts`)
  and shared file actions (`files.ts`). Documents keep stable UUIDs and belong to a window (their `owner` id):
  every window renders a `Shell` (`src/components/Shell.tsx`) showing only the documents it owns, closing a window
  retires the documents it owned, and "Open in New Window" (tab context menu) moves a document by changing its owner.
  `main` is the declared first window; imperative ones are `win:<uuid>` (unique per window, so `Window.open` never
  focuses an old one by accident). Tab labels derive from their objects.
- **Models**: `src/mesh.ts` (mesh + counts), `src/scene.ts` (scene objects: id/name/colour/mesh, distinct random
  colours by default), `src/geometry.ts`, `src/camera.ts`, `src/io.ts`.
- **Rendering**: `ext/mesh-native/src/gpu.rs` is the wgpu renderer — perspective, depth testing, shading, wireframe,
  axes, XY plane. Mesh buffers upload once per object; orbit/pan/zoom/display changes update uniforms. Wireframe edges
  are generated in the fragment shader (no CPU projection/sorting); indexed meshes are expanded to triangle vertices
  once on upload (24 GPU bytes per triangle corner). `src/render.ts` draws only the orientation cube on Canvas.
  A GPU adapter is required at runtime.
- **UI**: `src/components/` (drop zones, tab bar, viewport, sidebar, controls); `src/palette.ts` owns theme colours
  and shared control looks; design tokens live in `theme.json` (`cssVars` for theme/light/dark) and reach the UI via
  Tailwind-style class strings resolved natively.
- **Opening files from outside** (double-click, Open With, CLI args): `Application.on("openFiles")` is subscribed in
  `State().init()` (`src/state.ts`); nsh delivers the launch arguments and system-opened files there as absolute paths.
  On Linux, declaring `fileTypes` makes the runtime build the GTK app with `HANDLES_OPEN`, and GApplication then runs
  the app **once**: a second launch hands its files to the running app and exits (the runtime picks the flag from
  `singleInstance`/`fileTypes`/`schemes` in `nsh-platform-linux/src/app.rs`; there is no opt-out, and macOS/Windows
  also run one instance). An "Open With" burst fills the app's only window while it
  holds nothing loaded (at most one empty document); once that window shows a mesh,
  or with several windows open, each burst opens a window of their own (the rule
  lives in `state.ts`'s `onOpenFiles`).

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

- **Browser drag & drop**: dragging a file link from a browser offers `text/x-moz-url`; nsh 0.10.1 routes it through
  `web_link()` which accepts only http(s), so `file://` URLs are silently discarded — use the **Open…** picker.
  Upstream: [longbridge/nsh#7185](https://github.com/longbridge/nsh/issues/7185). Don't "fix" app-side.
- **Narrow windows**: the tab strip scrolls horizontally once tabs overflow it (each tab keeps a
  min width, `TopBar.tsx`); the "+ New Tab" drop hint sits outside the scroller so it stays visible.
- Runtime needs GTK 4.14+ (Ubuntu 24.04+, Debian 13+, Fedora 40+).
- Only theme and the 50 STL recents are persisted; everything else is in-memory by design.
- When changing `nsh.json` keys, remember unknown keys are warnings (left out), not errors — verify with `nsh check`
  and inspect the generated `.nsh/out/<name>/*.desktop` after `nsh package`.