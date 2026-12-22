# Mesh Viewer

A simple, native viewer for common mesh formats, built with [Native Shell (nsh.dev)](https://nsh.dev) — TSX UI, native
GTK 4 window on Linux.

## Features

- **Tabs** across the top — one per open mesh, `×` closes a tab. Dropping files onto the tab strip opens them as new tabs; dropping an already-open file switches to its tab.
- **Drag & drop, by zone**: files dropped on the viewport or sidebar are added to the current view as objects (multi-drop stacks them, repeats allowed); files dropped on the tab strip open as new tabs. **Add to view…** (layers) and **Open…** (folder) pick through the system file picker.
- **Objects per view**: a view holds any number of meshes as separate objects; each object gets a distinct random colour by default, pickable per object (hue slider or hex field).
- **Lighting**: flat, Lambert, two-sided.
- **Colouring**: solid, by face normal, or vertex colours (PLY).
- **Display**: solid, wireframe, or solid + wire; backface culling toggle.
- **Scene**: RGB axis lines (X red, Y green, Z blue) and a grey shaded XY plane, each toggleable.
- **Orientation cube** with an axis triad in the top-right — click it to reset the view.
- **Orbit** by dragging the viewport, **zoom** with the mouse wheel, **pan** with Shift/Alt-drag.
- **Light/dark mode**, remembered between runs.
- Formats: **OBJ** (geometry; `mtl` materials not yet), **STL** (binary and ASCII), **PLY** (ascii, binary LE/BE; normals and colours), **GLB / glTF** (2.0, embedded buffers), **OFF** (incl. COFF face colours).

## Run

```sh
nsh run .
```

The Linux runtime needs GTK 4.14+ (Ubuntu 24.04+, Debian 13+, Fedora 40+). Install the nsh CLI with
`curl -fsSL https://nsh.dev/install.sh | sh`.

## Test

```sh
nsh test                      # headless: parsers + the drop-zone flows
```

`fixtures/` holds sample meshes; `src/testFixtures.ts` embeds them as base64 for the headless tests.

## Layout

| File | What it is |
| --- | --- |
| `App.tsx` | Window layout: top bar, viewport + sidebar, empty state, drop handling |
| `src/mesh.ts` | Mesh model and the OBJ / STL / PLY / GLB / OFF parsers, normals — pure, no UI |
| `src/scene.ts` | The scene model: objects (id, name, colour, mesh) and the distinct-by-default random colours |
| `src/render.ts` | Software renderer: orbit camera, perspective, painter's sort across all objects, shading, wireframe, axes, XY plane, orientation cube |
| `src/state.ts` | Signals: open documents (tabs) as object lists, active tab, theme, drop routing |
| `src/palette.ts` | Theme colours and the shared control looks (switch, chip, button, tab, tooltip) |
| `src/ui.tsx` | UI components: tab bar, viewport, side panel, controls |
| `src/testFixtures.ts` | Generated base64 fixtures for tests |

## Notes

- The renderer is a small software rasteriser on the nsh `<Canvas>` (Canvas 2D API): triangles are projected, depth-sorted
  and filled. It handles typical meshes comfortably; very large scans (millions of triangles) would need a backend change.
- Dropped files are read through `fs/promises.readFile` — the runtime grants the dropped paths for the run, so the app
  needs no `capabilities` block (an app without one may do everything; see nsh.dev/docs/sandbox-and-capabilities).
- **Drag & drop on Linux**: file-manager drags (XDG sources offering `text/uri-list`) reach the app and open the file —
  verified end-to-end on GTK against real X11 XDND drag sources (the file-manager and Chromium message layouts).
  Dragging a file link out of a web
  browser (e.g. Chrome) offers `text/x-moz-url`; nsh 0.10.1 decodes that format but routes the URL through
  `web_link()`, which accepts only http(s), so `file://` URLs are silently discarded — use **Open…** for
  browser-sourced files — filed upstream as [longbridge/nsh#7185](https://github.com/longbridge/nsh/issues/7185).
- **Duplicate opens**: opening the same file again switches to its existing tab — drag & drop matches by path, the
  native picker by name+size (it exposes no absolute path).
- **Narrow windows**: the tab strip shrinks tabs to ellipsised labels and clips beyond the available width; widen the
  window (or close tabs) to see full labels.

## Ideas for v2

- 3MF import; glTF external `.bin` buffers; OBJ `mtl` materials; right-drag pan; split view; screenshot export.
## License

GPL-3.0-only — see [LICENSE](LICENSE).
