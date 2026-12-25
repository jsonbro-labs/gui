#!/usr/bin/env bash
# Run by linux-packages.sh as root in a fresh container, with the repository at /repo and
# the packages at /dist. Installs this distribution's package, which must bring every
# library it needs, then install.sh's copy for one user, uses both as that user (root could
# read any directory, whatever its mode) and removes both.
set -euo pipefail

arch=$(uname -m)
# shellcheck disable=SC1091 # of the container
. /etc/os-release
echo "== $PRETTY_NAME, $arch"

# curl comes with the RPM distributions' images (RHEL's conflicts with curl).
case " $ID ${ID_LIKE:-} " in
*" rhel "* | *" fedora "*)
    install() { dnf install -y -q --setopt=install_weak_deps=False "$@"; }
    remove() { dnf remove -y -q "$@"; }
    kind=rpm
    tools=(shadow-utils util-linux /usr/bin/xvfb-run xorg-x11-xauth iproute procps-ng findutils dejavu-sans-fonts)
    ;;
*suse*)
    install() { zypper -n -q install --no-recommends --allow-unsigned-rpm "$@"; }
    remove() { zypper -n -q remove "$@"; }
    kind=rpm
    tools=(shadow util-linux xvfb-run xauth iproute2 procps findutils dejavu-fonts)
    ;;
*" debian "*)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    install() { apt-get install -y -qq --no-install-recommends "$@"; }
    remove() { apt-get remove -y -qq "$@"; }
    kind=deb
    tools=(curl ca-certificates xvfb xauth iproute2 procps fonts-dejavu-core)
    ;;
*) echo "::error::no steps for $ID" >&2; exit 1 ;;
esac

step() { printf '\n== %s\n' "$*"; }
as_user() { runuser -u tester -- "$@"; }
# The one file in /dist that matches.
package() {
    local found
    mapfile -t found < <(compgen -G "/dist/$1")
    [ "${#found[@]}" = 1 ] && [ -f "${found[0]}" ] || { echo "::error::expected one $1 in /dist" >&2; exit 1; }
    echo "${found[0]}"
}
case $kind in
rpm) file=$(package "jsonbro-gui-[0-9]*.$arch.rpm") ;;
deb) file=$(package "jsonbro-gui_*_$(dpkg --print-architecture).deb") ;;
esac

step "Install $(basename "$file") and what it requires"
install "$file"
install "${tools[@]}"
useradd -m tester

step "The package's command works, and the menu has it"
[ ! -d /opt/jsonbro-gui ] || /repo/packaging/verify/check-symbols.sh /opt/jsonbro-gui
as_user /repo/packaging/verify/desktop-linux.sh /usr/bin/jsonbro-gui
grep -hE '^(Name|Exec|MimeType)=' "$(grep -l jsonbro-gui /usr/share/applications/*.desktop)"
grep -q '^MimeType=.*application/json' "$(grep -l jsonbro-gui /usr/share/applications/*.desktop)"

step "install.sh's copy works"
mkdir -p /srv/release
cp /dist/* /srv/release/
(cd /srv/release && sha256sum -- * >/tmp/sums && mv /tmp/sums SHA256SUMS)
chmod -R a+rX /srv/release
as_user env JSONBRO_DOWNLOAD_URL=file:///srv/release sh /repo/install.sh
/repo/packaging/verify/check-symbols.sh /home/tester/.local/share/jsonbro-gui
as_user grep '^Exec=' /home/tester/.local/share/applications/jsonbro-gui.desktop
as_user /repo/packaging/verify/desktop-linux.sh /home/tester/.local/bin/jsonbro-gui
as_user sh /repo/install.sh --uninstall
[ ! -e /home/tester/.local/bin/jsonbro-gui ] && [ ! -e /home/tester/.local/share/jsonbro-gui ]

step "The package removes cleanly"
remove jsonbro-gui
[ ! -e /usr/bin/jsonbro-gui ] && [ ! -e /opt/jsonbro-gui ]
echo "== everything passed on $PRETTY_NAME"
