#!/bin/sh
# Install Mesh Viewer for the current user (no root):
#   payload   -> ${XDG_DATA_HOME:-~/.local/share}/opt/mesh-viewer
#   binary    -> ~/.local/bin/meshviewer (symlink)
#   desktop   -> applications/com.anuradhawick.meshviewer.desktop
#   icon      -> icons/hicolor/512x512/apps/com.anuradhawick.meshviewer.png
set -eu

cd "$(dirname "$0")"

app_id=com.anuradhawick.meshviewer
app_name=mesh-viewer

xdg_data=${XDG_DATA_HOME:-$HOME/.local/share}
apps_dir=$xdg_data/applications
theme_dir=$xdg_data/icons/hicolor
icons_dir=$theme_dir/512x512/apps
opt_dir=$xdg_data/opt/$app_name
bin_dir=${XDG_BIN_HOME:-$HOME/.local/bin}

command -v nsh >/dev/null 2>&1 || {
  echo "error: the nsh CLI is not installed." >&2
  echo "install it with: curl -fsSL https://nsh.dev/install.sh | sh" >&2
  exit 1
}

nsh package --target linux --out .nsh/out

payload=.nsh/out/$app_name

# The packaged runner is renamed after the app id's last segment (e.g. `meshviewer`);
# find it so the PATH symlink matches what the .desktop Exec= line runs.
payload_bin=""
for f in "$payload"/*; do
  if [ -f "$f" ] && [ -x "$f" ]; then payload_bin=$(basename "$f"); break; fi
done
[ -n "$payload_bin" ] || { echo "error: no executable found in the package payload" >&2; exit 1; }

# Refresh the payload in place, keeping the old copy as *.old until this run succeeds.
mkdir -p "$apps_dir" "$icons_dir" "$opt_dir" "$bin_dir" "$(dirname "$theme_dir")"
rm -rf "$opt_dir.new"
cp -a "$payload" "$opt_dir.new"
if [ -d "$opt_dir" ]; then
  rm -rf "$opt_dir.old"
  mv "$opt_dir" "$opt_dir.old"
fi
mv "$opt_dir.new" "$opt_dir"

ln -sf "$opt_dir/$payload_bin" "$bin_dir/$payload_bin"

cp "$payload/$app_id.desktop" "$apps_dir/$app_id.desktop"
cp "$payload/$app_id.png" "$icons_dir/$app_id.png"

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$apps_dir" 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -q "$theme_dir" 2>/dev/null || true

echo "Installed $app_name:"
echo "  binary:  $bin_dir/$payload_bin"
echo "  desktop: $apps_dir/$app_id.desktop"
echo "  icon:    $icons_dir/$app_id.png"