# Mesh Viewer

A simple, native viewer for common mesh formats, built with [Native Shell (nsh.dev)](https://nsh.dev) — TSX UI, native
GTK 4 window on Linux.

## Features

- **Tabs** across the top — one per open mesh, `×` closes a tab. Dropping files onto **New Tab** or the unused tab strip opens them as new tabs; dropping onto an existing tab adds meshes to that view. Repeated drops are allowed.
- **Drag & drop, by zone**: files dropped on the viewport are added to the current view as objects (multi-drop stacks them, repeats allowed); files dropped on **New Tab** open as new tabs, and drops on existing tabs add objects to those views. **Add to view…** (layers) and **Open…** (folder) pick through the system file picker.
- **Recent STLs**: the history button lists the 50 most recently opened STL paths, newest first, without duplicates. The menu scrolls within the window; selecting an entry opens a new tab. History is remembered between runs.
- **Objects per view**: a view holds any number of meshes as separate objects; each object gets a distinct random colour by default, pickable per object (hue slider or hex field).
- **Lighting**: flat, Lambert, two-sided.
- **Colouring**: solid, by face normal, or vertex colours (PLY).
- **Display**: solid, wireframe, or solid + wire; backface culling toggle.
- **Scene**: RGB axis lines (X red, Y green, Z blue) and a grey shaded XY plane, each toggleable.
- **Orientation cube** with an axis triad in the top-right — click it to reset the view.
- **Orbit** by dragging the viewport, **zoom** with the mouse wheel, **pan** with middle-mouse drag or Shift/Alt-drag.
- **Preferences** remembered between runs: light/dark mode and the recent STL list. Each tab starts with the built-in view defaults; its display settings are temporary.
- Formats: **OBJ** (geometry; `mtl` materials not yet), **STL** (binary and ASCII), **PLY** (ascii, binary LE/BE; normals and colours), **GLB / glTF** (2.0, embedded buffers), **OFF** (incl. COFF face colours).

## Run

```sh
nsh run .
```

The Linux runtime needs GTK 4.14+ (Ubuntu 24.04+, Debian 13+, Fedora 40+). Install the nsh CLI with
`curl -fsSL https://nsh.dev/install.sh | sh`.

## Check

```sh
nsh check                     # Rust and TypeScript checks
```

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
| `src/testFixtures.ts` | Generated base64 fixtures for tests |

## Notes

- Components use `appState.tabs`, `.preferences`, `.ui` and `.files`. Documents keep stable UUIDs;
  their labels derive from their objects. Only theme and the last 50 unique STL paths are persisted.

- All mesh display modes use the native wgpu renderer. Mesh buffers are uploaded once per object;
  orbit, pan, zoom and display changes update uniforms. Solid surfaces use a depth buffer;
  wireframe edges are generated in the fragment shader, without CPU projection or sorting.
  Indexed meshes are expanded to triangle vertices once on upload to support these edges
  (24 GPU bytes per triangle corner). Canvas draws only the orientation cube. A GPU adapter is required.
- Mesh files are read and parsed by the Rust extension off the engine thread.
- **Drag & drop on Linux**: file-manager drags (XDG sources offering `text/uri-list`) reach the app and open the file —
  verified end-to-end on GTK against real X11 XDND drag sources (the file-manager and Chromium message layouts).
  Dragging a file link out of a web
  browser (e.g. Chrome) offers `text/x-moz-url`; nsh 0.10.1 decodes that format but routes the URL through
  `web_link()`, which accepts only http(s), so `file://` URLs are silently discarded — use **Open…** for
  browser-sourced files — filed upstream as [longbridge/nsh#7185](https://github.com/longbridge/nsh/issues/7185).
- **Duplicate opens**: repeated drops always create independent objects or tabs. The native **Open…** picker
  switches to an existing tab when the chosen path is already open.
- **Narrow windows**: the tab strip shrinks tabs to ellipsised labels and clips beyond the available width; widen the
  window (or close tabs) to see full labels.

## Ideas for v2

- 3MF import; glTF external `.bin` buffers; OBJ `mtl` materials; right-drag pan; split view; screenshot export.
## License

GPL-3.0-only — see [LICENSE](LICENSE).
