JSONBro in a window of its own, or in your browser from a container: format JSON and repair it, picture it, compare it.

## Install

On macOS and Linux this installs the app for you, without sudo:

```sh
curl -fsSL https://raw.githubusercontent.com/jsonbro-labs/gui/v@VERSION@/install.sh | sh -s -- --version @VERSION@
```

Or take a package:

| System | File | Install |
| --- | --- | --- |
| macOS 11+, Apple silicon and Intel | `jsonbro-gui-@VERSION@-macos-universal.dmg` | Open it and drag JSONBro to Applications |
| Windows 10 and 11 | `jsonbro-gui-@VERSION@-windows-x86_64-setup.exe` | Run it |
| Fedora, RHEL, Rocky and Alma 9+, openSUSE | `jsonbro-gui-@VERSION@-1.<arch>.rpm` | `sudo dnf install ./jsonbro-gui-*.rpm` |
| Debian 12+, Ubuntu 22.04+ | `jsonbro-gui_@VERSION@_<arch>.deb` | `sudo apt install ./jsonbro-gui_*.deb` |
| Any other Linux with glibc 2.34+ | `jsonbro-gui-@VERSION@-linux-<arch>.AppImage` | `chmod +x` it and run it |

`<arch>` is `x86_64` or `aarch64`, and `amd64` or `arm64` for the `.deb`. `SHA256SUMS` has the checksums.

The app is not signed by a known developer, so the system asks the first time. On macOS allow it in **System Settings → Privacy & Security → Open Anyway**, on Windows with **More info → Run anyway**. With the command above macOS does not ask.

## Docker

```sh
docker run -d --name jsonbro --restart unless-stopped -p 127.0.0.1:7878:7878 -v jsonbro:/data ghcr.io/jsonbro-labs/jsonbro:@VERSION@
```

Then open <http://localhost:7878>.
