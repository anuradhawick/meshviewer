<p align="center">
  <img src="assets/icon.png" alt="Mesh Viewer" width="640">
</p>

<h1 align="center">Mesh Viewer</h1>

<p align="center">
  <strong>A simple, native viewer for common mesh formats.</strong><br>
  OBJ · STL · PLY · glTF / GLB · OFF in a native GTK 4 window on Linux, with GPU-rendered meshes.<br>
  Built with <a href="https://nsh.dev">Native Shell</a> — TSX UI, native widgets, no Electron, no webview.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: GPL-3.0-only" src="https://img.shields.io/badge/license-GPL--3.0--only-blue"></a>
  <a href="https://anuradhawick.com/meshviewer/"><img alt="Website" src="https://img.shields.io/website?url=https%3A%2F%2Fanuradhawick.com%2Fmeshviewer%2F&up_message=anuradhawick.com%2Fmeshviewer"></a>
</p>

---

## What it is

Mesh Viewer is a lightweight desktop tool for quickly looking at 3D meshes: drop a file in, orbit it, colour it,
inspect it. Every format is parsed by a native Rust extension and drawn by a wgpu renderer — wireframe edges are
generated in the fragment shader, so even 200k-triangle STLs stay responsive.

## Features

**Working with files**

- **Tabs** across the top — one per open mesh, `×` closes a tab. Dropping files onto **New Tab** or the unused tab
  strip opens them as new tabs; dropping onto an existing tab adds meshes to that view. Repeated drops are allowed.
- **Drag & drop, by zone**: files dropped on the viewport are added to the current view as objects (multi-drop stacks
  them); **Add to view…** (layers) and **Open…** (folder) pick through the system file picker.
- **Recent STLs**: the history button lists the 50 most recently opened STL paths, newest first, without duplicates;
  remembered between runs.

**Rendering & scene**

- **Display**: solid, wireframe, or solid + wire, with backface culling.
- **Lighting**: flat, Lambert, two-sided.
- **Colouring**: solid, by face normal, or vertex colours (PLY).
- **Objects per view**: a view holds any number of meshes as separate objects, each with its own distinct random
  colour (pickable per object via hue slider or hex field).
- **Scene**: RGB axis lines (X red, Y green, Z blue) and a grey shaded XY plane, each toggleable.
- **Navigation**: orbit by dragging, zoom with the wheel, pan with middle-mouse or Shift/Alt-drag; an orientation
  cube with an axis triad resets the view on click.

**App**

- **Preferences** remembered between runs (light/dark mode, recents); follows the system theme.
- **Native everything**: real GTK 4 widgets (Pango text, system dialogs), no embedded browser.

## Supported formats

| Format | Notes |
| --- | --- |
| **STL** | binary and ASCII |
| **OBJ** | geometry (`mtl` materials not yet) |
| **PLY** | ascii, binary LE/BE; normals and colours |
| **glTF / GLB** | 2.0, embedded buffers |
| **OFF** | incl. COFF face colours |

## Clone & run

Requirements: the [nsh](https://nsh.dev) CLI, GTK 4.14+ (Ubuntu 24.04+, Debian 13+, Fedora 40+) and a GPU adapter.

```sh
curl -fsSL https://nsh.dev/install.sh | sh     # install the nsh CLI
git clone https://github.com/anuradhawick/meshviewer
cd meshviewer
nsh run .
```

`nsh run .` builds the TSX entry and the Rust extension in `ext/mesh-native` with hot reload — edits show up in
seconds.

## Install a desktop entry

```sh
./install.sh
```

Packages the app (`nsh package --target linux`) and installs it for the current user, no root: the runner to
`~/.local/opt/MeshViewer` (named after `nsh.json`'s `name`), a runner symlink in `~/.local/bin`, the `.desktop` entry to
`~/.local/share/applications` and the icon to `~/.local/share/icons/hicolor`. The entry declares `MimeType`
associations for the supported formats (from `nsh.json` `fileTypes`), so the desktop opens mesh files with the app —
double-click, "Open With…" or `MeshViewer model.stl` all open the file. As on macOS and Windows, the desktop runs one
instance of an associated app: a second launch opens its files in the running window (replacing a lone empty tab
rather than adding one). `./install.sh --uninstall` removes everything it installed.

## Build release packages

```sh
nsh package --target linux                        # directory + .tar.gz in .nsh/out
nsh package --target linux --format deb            # Debian package
nsh package --target linux --format rpm            # RPM package
nsh package --target linux --format appimage       # AppImage
nsh package --target linux --format flatpak        # Flatpak manifest (+ bundle with flatpak-builder)
```

## Development

```sh
nsh check      # TypeScript + Rust type checks
nsh test       # headless app tests
```

#On Linux, if `nsh run` reports “OS file watch limit reached”, raise the per-user
inotify watch limit with `sudo sysctl -w fs.inotify.max_user_watches=524288`, then restart it.
NSH recursively watches the project, including generated Rust build directories.

## Layout

| File | What it is |
| --- | --- |
| `App.tsx` | Window layout: top bar, viewport + sidebar, empty state, drop handling |
| `src/mesh.ts` | Mesh model and counts; format parsing lives in the native extension |
| `src/scene.ts` | The scene model: objects (id, name, colour, mesh) and the distinct-by-default random colours |
| `ext/mesh-native/src/gpu.rs` | GPU renderer: perspective, depth testing, shading, wireframe, axes and XY plane |
| `src/render.ts` | Cached scene bounds and the Canvas orientation cube |
| `src/state.ts` | `appState = State()`: the single entry point for application state |
| `src/state/` | Tabs and mesh lifetimes, theme/recents preferences, transient UI state, shared file actions |
| `src/palette.ts` | Theme colours and the shared control looks (switch, chip, button, tab, tooltip) |
| `src/components/` | UI components: two file drop zones, tab bar, viewport, side panel, controls |
| `web/` | The single-page website (see below) |

## Website

A single-page site lives in `web/` and is published to GitHub Pages by
[`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main`:
**https://anuradhawick.github.io/meshviewer/**

## Notes

- All mesh display modes use the native wgpu renderer. Mesh buffers are uploaded once per object; orbit, pan, zoom
  and display changes update uniforms. Solid surfaces use a depth buffer; wireframe edges are generated in the
  fragment shader, without CPU projection or sorting. Indexed meshes are expanded to triangle vertices once on upload
  to support these edges (24 GPU bytes per triangle corner). Canvas draws only the orientation cube.
- Mesh files are read and parsed by the Rust extension off the engine thread.
- **Drag & drop on Linux**: file-manager drags (XDG sources offering `text/uri-list`) reach the app and open the
  file — verified end-to-end on GTK against real X11 XDND drag sources. Dragging a file link out of a web browser
  offers `text/x-moz-url`; nsh 0.10.1 decodes that format but routes the URL through `web_link()`, which accepts only
  http(s), so `file://` URLs are silently discarded — use **Open…** for browser-sourced files — filed upstream as
  [longbridge/nsh#7185](https://github.com/longbridge/nsh/issues/7185).
- **Duplicate opens**: repeated drops always create independent objects or tabs. The native **Open…** picker switches
  to an existing tab when the chosen path is already open.
- **Narrow windows**: the tab strip shrinks tabs to ellipsised labels and clips beyond the available width; widen the
  window (or close tabs) to see full labels.

## Ideas for v2

- 3MF import; glTF external `.bin` buffers; OBJ `mtl` materials; right-drag pan; split view; screenshot export.

## License

GPL-3.0-only — see [LICENSE](LICENSE).