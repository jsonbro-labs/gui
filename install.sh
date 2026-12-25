#!/bin/sh
# Installs JSONBro for the desktop on macOS and Linux, for the current user (no sudo):
#
#   curl -fsSL https://raw.githubusercontent.com/jsonbro-labs/gui/main/install.sh | sh
#
# It takes the package from the GitHub release and checks its SHA-256. --help lists the
# options. For Windows, take the installer from the release.
set -eu

repo=jsonbro-labs/gui
version=
uninstall=
bin_dir=${JSONBRO_BIN_DIR:-$HOME/.local/bin}

usage() {
    cat <<EOF
Install JSONBro from https://github.com/$repo/releases

Usage: install.sh [--version X.Y.Z] [--bin-dir DIR] [--uninstall]

  --version X.Y.Z  Install this version instead of the latest release
  --bin-dir DIR    Where to put the command, jsonbro-gui (default: ~/.local/bin)
  --uninstall      Remove the app. Settings and history stay

The app goes to ~/Applications/JSONBro.app on macOS, and to ~/.local/share/jsonbro-gui
with a menu entry on Linux (any distribution with glibc 2.34+).

Environment: JSONBRO_BIN_DIR, JSONBRO_APP_DIR, JSONBRO_DOWNLOAD_URL
EOF
}
say() { printf 'jsonbro: %s\n' "$*"; }
die() {
    printf 'jsonbro: error: %s\n' "$*" >&2
    exit 1
}

while [ $# -gt 0 ]; do
    case $1 in
    --uninstall) uninstall=1 ;;
    --version)
        [ $# -ge 2 ] || die "--version needs a value"
        version=${2#v}
        shift
        ;;
    --bin-dir)
        [ $# -ge 2 ] || die "--bin-dir needs a value"
        bin_dir=$2
        shift
        ;;
    -h | --help)
        usage
        exit 0
        ;;
    *) die "unknown option '$1' (see --help)" ;;
    esac
    shift
done

os=$(uname -s)
arch=$(uname -m)
case $arch in
x86_64 | amd64) arch=x86_64 ;;
arm64 | aarch64) arch=aarch64 ;;
*) die "there is no JSONBro for the CPU '$arch'" ;;
esac

data_home=${XDG_DATA_HOME:-$HOME/.local/share}
menu_entry=$data_home/applications/jsonbro-gui.desktop
menu_icon=$data_home/icons/hicolor/128x128/apps/jsonbro-gui.png
# The file to download, as a pattern for the names in a release's SHA256SUMS.
case $os in
Linux)
    pattern="^jsonbro-gui-[0-9].*-linux-${arch}[.]AppImage\$"
    app_dir=${JSONBRO_APP_DIR:-$data_home}/jsonbro-gui
    ;;
Darwin)
    pattern="^jsonbro-gui-[0-9].*-macos-universal[.]dmg\$"
    app_dir=${JSONBRO_APP_DIR:-$HOME/Applications}/JSONBro.app
    ;;
*) die "this is for macOS and Linux. For Windows see https://github.com/$repo/releases" ;;
esac

if [ -n "$uninstall" ]; then
    rm -rf "$app_dir"
    rm -f "$bin_dir/jsonbro-gui"
    [ "$os" != Linux ] || rm -f "$menu_entry" "$menu_icon"
    say "removed $app_dir and $bin_dir/jsonbro-gui. Your settings and history are kept"
    exit 0
fi

for tool in curl awk mktemp; do
    command -v "$tool" >/dev/null 2>&1 || die "'$tool' is required"
done

tmp=$(mktemp -d)
mount=
stage=
cleanup() {
    [ -z "$mount" ] || hdiutil detach -quiet -force "$mount" || true
    rm -rf "$tmp" ${stage:+"$stage"}
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# JSONBRO_DOWNLOAD_URL names a mirror or a local file:// folder instead.
if [ -n "${JSONBRO_DOWNLOAD_URL:-}" ]; then
    base=$JSONBRO_DOWNLOAD_URL
elif [ -n "$version" ]; then
    base=https://github.com/$repo/releases/download/v$version
else
    base=https://github.com/$repo/releases/latest/download
fi
curl -fsSL -o "$tmp/SHA256SUMS" "$base/SHA256SUMS" || die "there is no release at $base"

# Download the release's file for this system to the folder $1, and check it.
fetch() {
    line=$(awk -v pattern="$pattern" '{ sub(/^[*]/, "", $2) } $2 ~ pattern { print $1, $2; exit }' "$tmp/SHA256SUMS")
    [ -n "$line" ] || die "the release has no file for $os on $arch"
    expected=${line%% *}
    asset=${line#* }
    say "downloading $asset"
    curl -fSL --progress-bar -o "$1/$asset" "$base/$asset" || die "cannot download $base/$asset"
    if command -v sha256sum >/dev/null 2>&1; then
        actual=$(sha256sum "$1/$asset" | cut -d ' ' -f 1)
    else
        actual=$(shasum -a 256 "$1/$asset" | cut -d ' ' -f 1)
    fi
    [ "$actual" = "$expected" ] || die "$asset is not what the release says it is (SHA-256 $actual instead of $expected)"
}
# Write the command, which runs $1.
launcher() {
    mkdir -p "$bin_dir"
    printf '#!/bin/sh\nexec "%s" "$@"\n' "$1" >"$bin_dir/jsonbro-gui.new"
    chmod 755 "$bin_dir/jsonbro-gui.new"
    mv -f "$bin_dir/jsonbro-gui.new" "$bin_dir/jsonbro-gui"
}

mkdir -p "$(dirname "$app_dir")"
case $os in
Linux)
    # Unpack the AppImage instead of running it as it is: that needs no FUSE. It unpacks
    # itself, so not in /tmp, which may be mounted noexec.
    stage=$(mktemp -d "$(dirname "$app_dir")/.jsonbro-gui.XXXXXX")
    fetch "$stage"
    chmod 755 "$stage/$asset"
    (cd "$stage" && "./$asset" --appimage-extract >/dev/null) || die "cannot unpack $asset"
    [ -x "$stage/squashfs-root/AppRun" ] || die "$asset has no AppRun"
    rm -rf "$app_dir"
    mv "$stage/squashfs-root" "$app_dir"
    launcher "$app_dir/AppRun"
    mkdir -p "$(dirname "$menu_entry")" "$(dirname "$menu_icon")"
    cp -L "$app_dir/.DirIcon" "$menu_icon" 2>/dev/null || true
    cat >"$menu_entry" <<EOF
[Desktop Entry]
Type=Application
Name=JSONBro
GenericName=JSON Viewer
Comment=Format, picture and compare JSON
Exec="$bin_dir/jsonbro-gui" %F
Icon=jsonbro-gui
Terminal=false
Categories=Development;
MimeType=application/json;application/x-ndjson;
EOF
    command -v update-desktop-database >/dev/null 2>&1 &&
        update-desktop-database "$(dirname "$menu_entry")" >/dev/null 2>&1 || true
    ;;
Darwin)
    fetch "$tmp"
    mkdir "$tmp/dmg"
    hdiutil attach -quiet -nobrowse -readonly -mountpoint "$tmp/dmg" "$tmp/$asset" || die "cannot open $asset"
    mount=$tmp/dmg
    [ -d "$mount/JSONBro.app" ] || die "$asset has no JSONBro.app"
    rm -rf "$app_dir"
    cp -R "$mount/JSONBro.app" "$app_dir"
    launcher "$app_dir/Contents/MacOS/jsonbro-gui"
    ;;
esac
say "installed $app_dir and $bin_dir/jsonbro-gui"
case ":$PATH:" in
*":$bin_dir:"*) ;;
*) say "to start it from a terminal, add $bin_dir to your PATH" ;;
esac
