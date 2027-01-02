#!/bin/sh
# Install a published Mesh Viewer release for the current user.
set -eu

fail() { printf 'Mesh Viewer: %s\n' "$*" >&2; exit 1; }
download() { curl -q --proto '=https' -fsSL --retry 2 "$@"; }
refresh() {
  if command -v update-desktop-database >/dev/null; then
    update-desktop-database "$data/applications" || :
  fi
}

# Leave the final call until the whole script has arrived when piped into sh.
main() {
  version=latest
  prefix=
  uninstall=no
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --version|--dir)
        [ -n "${2:-}" ] || fail "$1 requires a value"
        if [ "$1" = --version ]; then version=$2; else prefix=$2; fi
        shift 2 ;;
      --uninstall) uninstall=yes; shift ;;
      -h|--help) echo 'Usage: sh install.sh [--version VERSION] [--dir ABSOLUTE_PREFIX] [--uninstall]'; return ;;
      *) fail "Unknown option: $1" ;;
    esac
  done

  id=com.anuradhawick.meshviewer
  case "$(uname -s):$(uname -m)" in
    Darwin:arm64)
      top=MeshViewer.app
      parent=${prefix:-"$HOME/Applications"}
      ;;
    Linux:x86_64|Linux:amd64)
      top=MeshViewer
      if [ -n "$prefix" ]; then
        data=$prefix/share
        bin=$prefix/bin
      else
        prefix=$HOME/.local
        data=${XDG_DATA_HOME:-"$prefix/share"}
        bin=${XDG_BIN_HOME:-"$prefix/bin"}
      fi
      parent=$prefix/opt
      link=$bin/MeshViewer
      desktop=$data/applications/$id.desktop
      icon=$data/icons/hicolor/256x256/apps/$id.png
      ;;
    *) fail 'Supported platforms are Apple silicon macOS and x86_64 Linux.' ;;
  esac
  case "$parent" in /*) ;; *) fail 'Use an absolute installation path.' ;; esac
  app=$parent/$top
  # Never replace or uninstall an unrelated directory at the destination.
  [ ! -L "$app" ] || fail "Refusing to follow symlink: $app"
  if [ -e "$app" ]; then
    if [ "$top" = MeshViewer ]; then
      [ -f "$app/.meshviewer-installer" ] || fail "Unmanaged installation at $app. Remove it with its original installer first."
    else
      [ -x "$app/Contents/MacOS/MeshViewer" ] &&
        [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" = "$id" ] ||
        fail "Unrecognized app at $app"
    fi
  fi

  if [ "$uninstall" = yes ]; then
    if [ "$top" = MeshViewer ]; then
      if [ "$(readlink "$link" || :)" = "$app/MeshViewer" ]; then rm "$link"; fi
      if [ -f "$desktop" ] && grep -Fxq "X-MeshViewer-Install=$app" "$desktop"; then
        rm -f "$desktop" "$icon"
        refresh
      fi
    fi
    rm -rf "$app"
    echo 'Mesh Viewer removed. Preferences kept.'
    return
  fi

  repo=https://github.com/anuradhawick/meshviewer/releases
  if [ "$version" = latest ]; then
    url=$(download -o /dev/null -w '%{url_effective}' "$repo/latest")
    version=${url##*/}
  fi
  version=${version#v}
  case "$version" in *[!0-9.]*|'') fail 'Expected a stable release version.' ;; esac
  echo "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || fail 'Expected a version such as 0.1.5.'
  asset=MeshViewer.tar.gz
  if [ "$top" = MeshViewer.app ]; then asset=MeshViewer-$version-macos-arm64.zip; fi
  base=$repo/download/v$version
  mkdir -p "$parent"
  stage=$(mktemp -d "$parent/.meshviewer.XXXXXXXX")
  trap 'if [ ! -e "$stage/previous" ]; then rm -rf "$stage"; else echo "Previous installation retained at $stage/previous" >&2; fi' EXIT
  echo "Downloading Mesh Viewer $version..."
  download "$base/SHA256SUMS" -o "$stage/checksums"
  expected=$(awk -v file="$asset" '{sub(/^\*/, "", $2); sub(/^\.\//, "", $2); if ($2 == file) print $1}' "$stage/checksums")
  [ "${#expected}" = 64 ] || fail "Missing or duplicate checksum for $asset"
  download "$base/$asset" -o "$stage/$asset"
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum < "$stage/$asset")
  else
    actual=$(shasum -a 256 < "$stage/$asset")
  fi
  [ "${actual%% *}" = "$expected" ] || fail 'SHA-256 verification failed.'

  # macOS ships bsdtar, which also reads ZIP files.
  tar -tf "$stage/$asset" > "$stage/paths"
  tar -tvf "$stage/$asset" > "$stage/types"
  awk -v root="$top/" 'index($0, root)!=1 || /(^|\/)\.\.(\/|$)/ {exit 1}' "$stage/paths" || fail 'Unexpected archive path.'
  awk '!/^[-d]/ {exit 1}' "$stage/types" || fail 'Unexpected archive entry.'
  tar -xf "$stage/$asset" -C "$stage"
  payload=$stage/$top
  if [ "$top" = MeshViewer.app ]; then
    [ -x "$payload/Contents/MacOS/MeshViewer" ] && [ -s "$payload/Contents/Resources/nsh/bundle.nshc" ] ||
      fail 'Incomplete application bundle.'
    codesign --verify --deep --strict "$payload"
  else
    [ -x "$payload/MeshViewer" ] || fail 'Missing executable.'
    for file in nsh/app.json nsh/bundle.nshc "$id.desktop" "$id.png"; do
      [ -s "$payload/$file" ] || fail "Missing $file"
    done
    mkdir -p "$bin" "$data/applications" "$(dirname "$icon")"
    if [ -e "$link" ] || [ -L "$link" ]; then
      [ "$(readlink "$link" || :)" = "$app/MeshViewer" ] || fail "Another program owns $link"
    fi
    for file in "$desktop" "$icon"; do
      [ ! -L "$file" ] && [ ! -d "$file" ] || fail "Unexpected destination: $file"
    done
    if [ -e "$desktop" ] || [ -e "$icon" ]; then
      grep -Fxq "X-MeshViewer-Install=$app" "$desktop" || fail "Another installation owns $desktop"
    fi
    case "$app" in *['"\$%']*|*'`'*|*'
'*) fail 'Unsupported character in launcher path.' ;; esac
    grep -v '^Exec=' "$payload/$id.desktop" > "$stage/launcher"
    printf 'Exec="%s/MeshViewer" %%U\nX-MeshViewer-Install=%s\n' "$app" "$app" >> "$stage/launcher"
    touch "$payload/.meshviewer-installer"
  fi

  if [ -e "$app" ]; then mv "$app" "$stage/previous"; fi
  if ! mv "$payload" "$app"; then
    if [ -e "$stage/previous" ]; then mv "$stage/previous" "$app"; fi
    fail 'Could not replace the application.'
  fi
  rm -rf "$stage/previous"
  if [ "$top" = MeshViewer ]; then
    ln -sfn "$app/MeshViewer" "$link"
    install -m 644 "$app/$id.png" "$icon"
    install -m 644 "$stage/launcher" "$desktop"
    refresh
    echo 'Requires GTK 4.14 or newer. Launch Mesh Viewer from your applications menu.'
  fi
  echo "Installed $app"
}

main "$@"
