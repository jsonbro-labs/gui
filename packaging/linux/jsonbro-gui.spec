# JSONBro for every RPM distribution with glibc 2.34+ (Fedora,
# RHEL / Rocky / Alma 9 and 10, openSUSE): the self-contained app directory
# (packaging/linux/appdir.sh) under /opt, with a command and a menu entry.
# Built by packaging/linux/package.sh, which defines app_dir and pkg_version.
#
# The directory carries WebKitGTK 4.1, libsoup 3, GTK and glib, so automatic
# dependencies are off: it requires only what an AppImage leaves to the system,
# by library name because package names differ between distributions.

%global debug_package %{nil}
# Bundled libraries stay as built: no stripping, build-id links or rpath checks.
%global __os_install_post %{nil}
%global __arch_install_post %{nil}
%global _build_id_links none
# xz -9 packs the bundled libraries about 15% smaller than the default zstd -19.
# rpm has read xz payloads since 4.7 (RHEL 9 has 4.16).
%define _binary_payload w9.xzdio

Name:           jsonbro-gui
Version:        %{pkg_version}
Release:        1
Summary:        Format, picture and compare JSON
License:        MIT
URL:            https://github.com/jsonbro-labs/gui
ExclusiveArch:  x86_64 aarch64
AutoReqProv:    no

Requires:       libc.so.6(GLIBC_2.34)(64bit)
Requires:       libgtk-3.so.0()(64bit)
Requires:       libGL.so.1()(64bit)
Requires:       libEGL.so.1()(64bit)
Requires:       libgbm.so.1()(64bit)
# Mesa's drivers: Fedora's and RHEL's name, then openSUSE's.
Requires:       (mesa-dri-drivers or Mesa-dri)
Recommends:     xdg-utils

%description
JSONBro formats JSON and repairs it where it is broken, shows it as a tree or a
graph, and compares two documents to apply chosen changes. Documents never
leave the computer. It brings its own WebKitGTK, so it also runs on
distributions that do not ship WebKitGTK 4.1.

%prep

%build

%install
mkdir -p %{buildroot}/opt %{buildroot}%{_bindir} \
    %{buildroot}%{_datadir}/applications \
    %{buildroot}%{_datadir}/icons/hicolor/128x128/apps
cp -a %{app_dir} %{buildroot}/opt/jsonbro-gui
test -x %{buildroot}/opt/jsonbro-gui/AppRun

cat > %{buildroot}%{_bindir}/jsonbro-gui <<'EOF'
#!/bin/sh
exec /opt/jsonbro-gui/AppRun "$@"
EOF
chmod 755 %{buildroot}%{_bindir}/jsonbro-gui

cp -L %{buildroot}/opt/jsonbro-gui/.DirIcon \
    %{buildroot}%{_datadir}/icons/hicolor/128x128/apps/jsonbro-gui.png

cat > %{buildroot}%{_datadir}/applications/jsonbro-gui.desktop <<'EOF'
[Desktop Entry]
Type=Application
Name=JSONBro
GenericName=JSON Viewer
Comment=Format, picture and compare JSON
Exec=jsonbro-gui %F
Icon=jsonbro-gui
Terminal=false
Categories=Development;
MimeType=application/json;application/x-ndjson;
EOF

%files
# Directories 0755 whatever the app directory says: the app runs as every user.
# Files keep their modes; the libraries' symlinks are always 0777.
%defattr(-,root,root,0755)
/opt/jsonbro-gui
%{_bindir}/jsonbro-gui
%{_datadir}/applications/jsonbro-gui.desktop
%{_datadir}/icons/hicolor/128x128/apps/jsonbro-gui.png
