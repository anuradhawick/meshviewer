# Testing on Windows with Docker

Use [Dockur Windows](https://github.com/dockur/windows) to run Windows 11 on a
Linux host with KVM and Docker Compose. Allow space for a 64 GB virtual disk
and the Windows installation files.

## Start Windows

Run these commands from the repository root.

```sh
mkdir -p tests/vmdir/storage tests/vmdir/shared
docker compose -f tests/windows.compose.yml up -d
```

Open the [Windows desktop](http://127.0.0.1:8006/) in your browser. The first
start downloads and installs Windows.

## Build on Linux

Use [nsh](https://nsh.dev/docs/installation/) 0.12.0, Rust, Clang and LLD.
Using [cargo-xwin](https://github.com/rust-cross/cargo-xwin) accepts the
[Microsoft SDK license](https://go.microsoft.com/fwlink/?LinkId=2086102).

```sh
cargo install cargo-xwin --locked
rustup target add x86_64-pc-windows-msvc
```

### OpenGL build for the Docker VM

Use this build if the triangle count appears but the viewport stays blank.
Install `curl` and `bsdtar` (provided by `libarchive-tools` on Ubuntu), then run the helper.

```sh
./tests/build-windows-gl.sh
```

The [build script](build-windows-gl.sh) forces OpenGL in a temporary copy of
nsh 0.12.0 and statically links the Visual C++ runtime. It downloads and checks
[the Mesa 26.3.3 Windows archive](https://github.com/pal1000/mesa-dist-win/releases/tag/26.3.3)
and puts the required DLLs beside the executable. Mesa's llvmpipe renders on
the CPU, so the VM needs no GPU passthrough.

### Standard Windows build

To test the default graphics backend, run these commands.

```sh
nsh package --target windows --out tests/vmdir/build
cp -a tests/vmdir/build/MeshViewer tests/vmdir/shared/
cp web/meshes/trefoil.obj tests/vmdir/shared/
```

## Test in Windows

Close all MeshViewer windows before switching builds. In File Explorer, copy
the entire folder from the read-only shared drive to the Windows desktop.

| Build | Folder to copy | Launch from the desktop copy |
| --- | --- | --- |
| OpenGL | `Z:\MeshViewer-GL` | Run `Run-OpenGL.cmd` to open the bundled trefoil. |
| Standard | `Z:\MeshViewer` | Run `MeshViewer.exe`, press **Ctrl+O** and open `Z:\trefoil.obj`. |

Orbit, pan and zoom. Hide and show the mesh, inspect its details and reload
it from disk. After each rebuild, close the app and copy the updated folder again.

## Stop Windows

Shut down Windows from the Start menu, then run this on Linux. The virtual disk
remains in `tests/vmdir/storage`.

```sh
docker compose -f tests/windows.compose.yml down
```
