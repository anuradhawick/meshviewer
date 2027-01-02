<p align="center">
  <img src="assets/icon.png" alt="Mesh Viewer" width="640">
</p>

<h1 align="center">Mesh Viewer</h1>

<p align="center">
  <strong>A native 3D mesh viewer for Windows, macOS and Linux.</strong><br>
  OBJ · STL · 3MF · PLY · glTF / GLB · OFF · STEP<br>
  Built with <a href="https://nsh.dev">Native Shell</a> — TSX UI, native widgets, no Electron, no webview.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: GPL-3.0-only" src="https://img.shields.io/badge/license-GPL--3.0--only-blue"></a>
  <a href="https://anuradhawick.com/meshviewer/"><img alt="Website" src="https://img.shields.io/website?url=https%3A%2F%2Fanuradhawick.com%2Fmeshviewer%2F&up_message=anuradhawick.com%2Fmeshviewer"></a>
</p>

---

## What it is

Mesh Viewer is a lightweight desktop tool for quickly looking at 3D meshes: drop a file in, orbit it, colour it,
inspect it. Choose solid or wireframe display, adjust lighting, and view several meshes together.

## Sample meshes

Try the models shown in the [screenshot gallery](https://anuradhawick.com/meshviewer/#screenshots).

| Sample | Triangles | What to try |
| --- | ---: | --- |
| [Trefoil](web/meshes/trefoil.obj) (OBJ) | 5,040 | Choose **Solid + wire** to see how the triangles follow the knot. |
| [Spiral vase](web/meshes/spiral-vase.obj) (OBJ) | 145,440 | Use **Lambert** lighting and orbit the vase to inspect the flutes. |
| [Gear assembly](web/meshes/gears.zip) (ZIP) | 7,200 | Extract the archive and drop all three OBJ files together into the viewport. |

The gears are also available separately as [Drive gear](web/meshes/drive-gear.obj),
[Pinion](web/meshes/pinion.obj) and [Idler](web/meshes/idler.obj).

## Features

**Working with files**

- **Tabs** across the top — one per view, `×` closes a tab. Dropping files onto **New Tab** or the unused tab
  strip opens them as new tabs; dropping onto an existing tab adds meshes to that view. Repeated drops are allowed.
- **Drag & drop, by zone**: files dropped on the viewport are added to the current view as objects (multi-drop stacks
  them). The folder button opens the system file picker.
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
- **Native desktop UI** with system file dialogs and GPU rendering via wgpu on all three platforms.

## Supported formats

| Format | Notes |
| --- | --- |
| **3MF** | meshes, build instances and nested components; units and transforms; geometry only |
| **STL** | binary and ASCII |
| **OBJ** | geometry (`mtl` materials not yet) |
| **PLY** | ascii, binary LE/BE; normals and colours |
| **glTF / GLB** | 2.0, embedded buffers |
| **OFF** | incl. COFF face colours |
| **STEP** | AP203 / AP214 / AP242 B-rep solids, tessellated on open |

## Install

Install the latest stable release for your user account. The installers download
the prebuilt app from GitHub Releases and check its SHA-256 checksum before
extracting it. All platforms need a compatible graphics adapter.

**macOS (Apple silicon) and Linux (x86_64)**

```sh
curl -fsSL https://anuradhawick.com/meshviewer/install.sh | sh
```

On macOS, open `MeshViewer.app` in `~/Applications`. The app is ad hoc signed
and Apple has not notarized it. On Linux, use the applications menu or
`~/.local/bin/MeshViewer`. Linux requires GTK 4.14 or newer.

**Windows (x64) in PowerShell**

```powershell
irm https://anuradhawick.com/meshviewer/install.ps1 | iex
```

Open **Mesh Viewer** from the Start menu. The app lives in
`%LOCALAPPDATA%\Programs\MeshViewer`.

Close Mesh Viewer and rerun the same command to update. To inspect the installers
or use additional options, download [install.sh](web/install.sh) or
[install.ps1](web/install.ps1) and run it locally.

| Action | macOS and Linux | Windows PowerShell |
| --- | --- | --- |
| Install a specific release | `sh install.sh --version 0.1.5` | `.\install.ps1 -Version 0.1.5` |
| Choose an installation prefix | `sh install.sh --dir "$HOME/Apps"` | `.\install.ps1 -InstallDir "$HOME\Apps"` |
| Uninstall and keep preferences | `sh install.sh --uninstall` | `.\install.ps1 -Uninstall` |

For a custom installation, pass the same directory option when updating or
uninstalling. The repository’s [root install.sh](install.sh) builds from source
on Linux. Use the installer that created your installation to remove it.

## Manual downloads

Choose a package under **Assets** on [GitHub Releases](https://github.com/anuradhawick/meshviewer/releases).

### Windows x64

Download the portable ZIP ending in `-windows-x64.zip`.
If you only see **Source code (zip)**, that release has no Windows build.

1. In File Explorer, right-click the ZIP and choose **Extract All**.
2. Open the extracted `MeshViewer` folder and run `MeshViewer.exe`. Keep the `nsh` folder beside it.
3. Drag a mesh into the window or press `Ctrl+O` to open one.

### macOS · Apple silicon

Download the ZIP ending in `-macos-arm64.zip` and double-click it in Finder.
Drag `MeshViewer.app` to **Applications**. The app is ad hoc signed and has
not been notarized by Apple, so macOS may block it on first launch.

### Linux x86_64

The Flatpak uses the GNOME runtime. The Debian package and AppImage require
GTK 4.14 or newer on the host, available on Ubuntu 24.04 and newer.

**Flatpak**

Download `MeshViewer.flatpak` from [GitHub Releases](https://github.com/anuradhawick/meshviewer/releases)
and run these commands from the download directory.

```sh
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user ./MeshViewer.flatpak
flatpak run com.anuradhawick.meshviewer
```

Flatpak may ask to install the GNOME runtime from Flathub. To update Mesh Viewer,
download the latest bundle and repeat the install command.

**Debian / Ubuntu**

```sh
sudo apt install ./meshviewer_*.deb
```

This installs Mesh Viewer in your application menu and adds it to **Open With** for supported mesh files.
Choose it as your default viewer through your file manager if desired.

**AppImage**

```sh
chmod +x MeshViewer-x86_64.AppImage
./MeshViewer-x86_64.AppImage
```

The AppImage needs GTK 4 and WebKitGTK 6.0 installed on your system. On Ubuntu:

```sh
sudo apt install libgtk-4-1 libwebkitgtk-6.0-4
```

## Controls

| Action | Control |
| --- | --- |
| Show keyboard shortcuts | Click the info icon at the bottom right of the viewport |
| New tab / window | `Ctrl+T` / `Ctrl+N` |
| Open meshes in the current tab | `Ctrl+O` |
| Next / previous tab | `Ctrl+Tab` / `Ctrl+Shift+Tab` |
| Close active tab | `Ctrl+W` |
| Rotate | Left mouse drag or arrow keys |
| Pan | Middle mouse drag, Shift/Alt + drag, or `Shift` + arrow keys |
| Zoom | Mouse wheel, slider below the cube, or `+` / `−` (with or without `Ctrl`) |
| Reset zoom | Magnifier button below the slider or `Ctrl+0` |
| Reset orientation | Cube button below the slider |
| Reset view | Click the orientation cube or circular arrow below the slider, or press `Home` |
| Show or hide an object | Click the eye beside its colour swatch |
| Inspect dimensions and file details | Click the object’s info button. Dimensions follow the model’s X, Y and Z axes. |
| Collapse or restore the sidebar | Click the chevron on the divider |
| Reload every mesh in the tab | Click the bottom-right reload button or press `Ctrl+R`. Hidden objects reload too. |
| Change object colour | Click its colour swatch in the sidebar |

Drop files onto the viewport or an existing tab to add them to that view. Drop onto **New Tab** to open
separate views. You can drop the same file more than once.

The folder button, `Ctrl+O` and Recent files add meshes to the current tab, even if the file is already
open elsewhere. To start a separate view, press `Ctrl+T` first.

## Tips

- Use the history button to reopen any of your 50 most recent STLs.
- Use the theme button to switch between light and dark. Your choice and recent files are saved between runs.
- For files dragged from a web browser, use the folder button if dropping does not work.
- If tab names become too narrow, widen the window or close unused tabs.

## Windows testing

See [Testing on Windows with Docker](tests/README.md) for the standard build and the optional
software OpenGL build for virtual machines.

## License

GPL-3.0-only — see [LICENSE](LICENSE).
