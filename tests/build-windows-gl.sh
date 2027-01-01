#!/usr/bin/env bash
# Build a VM-only runner. Never patch Cargo's registry or nsh's workspace in place.
set -euo pipefail
cd "$(dirname "$0")/.."
vm="$PWD/tests/vmdir"
mkdir -p "$vm"/{build,shared}
work=$(mktemp -d "$vm/build/gl.XXXXXX")
trap 'rm -rf "$work"' EXIT

nsh package --target windows --out "$vm/build"
cp -R .nsh/rust-describe "$work/app"
engine=("${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/nsh-engine-0.12.0)
cp -R "${engine[0]}" "$work/engine"
shader="$work/engine/src/shader.rs"
# nsh 0.12.0 sets its own backend order, ignoring WGPU_BACKEND.
sed -i '/^pub(crate) fn backend_order() -> Vec<wgpu::Backends> {/a\    if cfg!(windows) { return vec![wgpu::Backends::GL]; }' "$shader"
grep -Fq 'return vec![wgpu::Backends::GL];' "$shader"
printf '\n[patch.crates-io]\nnsh-engine = { path = "../engine" }\n' >> "$work/app/Cargo.toml"

RUSTFLAGS="-C target-feature=+crt-static" CARGO_PROFILE_RELEASE_OPT_LEVEL=1 \
  cargo xwin build --manifest-path "$work/app/Cargo.toml" \
  -p nsh-app-mesh-native-windows-app --target x86_64-pc-windows-msvc \
  --target-dir "$vm/build/gl-target" --release --no-default-features \
  --features js,shader,crypto,svg,net,webp

out="$work/MeshViewer-GL"
mkdir "$out"
cp -R "$vm/build/MeshViewer/nsh" web/meshes/trefoil.obj "$out/"
cp "$vm/build/gl-target/x86_64-pc-windows-msvc/release/nsh-app-mesh-native-windows-app.exe" "$out/MeshViewer.exe"

archive="$vm/build/mesa3d-26.3.3-release-msvc.7z"
if [[ ! -f "$archive" ]]; then
  curl -fsSL "https://github.com/pal1000/mesa-dist-win/releases/download/26.3.3/${archive##*/}" -o "$work/mesa.7z"
  mv "$work/mesa.7z" "$archive"
fi
echo "13e1eac06eae95235d9fc539479e76249aae620073db2a9f3724c25a4d92f48c  $archive" | sha256sum -c -
bsdtar -xf "$archive" -C "$work" x64/opengl32.dll x64/libgallium_wgl.dll
cp "$work"/x64/*.dll "$out/"
printf '%s\r\n' '@echo off' 'setlocal' 'set "GALLIUM_DRIVER=llvmpipe"' \
  'set "LIBGL_ALWAYS_SOFTWARE=true"' \
  'start "" "%~dp0MeshViewer.exe" "%~dp0trefoil.obj"' > "$out/Run-OpenGL.cmd"
cp -R "$out" "$vm/shared/"
