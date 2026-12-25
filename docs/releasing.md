# Releasing

A tag `vX.Y.Z` releases JSONBro for macOS, Linux, Windows and Docker. The workflow is [`release.yml`](../.github/workflows/release.yml).

## What a release contains

`<arch>` is `x86_64` or `aarch64`, and `amd64` or `arm64` for a `.deb`.

| File | For |
| --- | --- |
| `jsonbro-gui-X.Y.Z-macos-universal.dmg` | macOS 11+, Apple silicon and Intel |
| `jsonbro-gui-X.Y.Z-linux-<arch>.AppImage` | any Linux with glibc 2.34+ |
| `jsonbro-gui-X.Y.Z-1.<arch>.rpm` | Fedora, RHEL / Rocky / Alma 9+, openSUSE: the same app under `/opt/jsonbro-gui` |
| `jsonbro-gui_X.Y.Z_<arch>.deb` | Debian 12+ and Ubuntu 22.04+, with the system's WebKitGTK 4.1 |
| `jsonbro-gui-X.Y.Z-windows-x86_64-setup.exe` | Windows 10 and 11 |
| `SHA256SUMS` | all of them. `install.sh` checks against it |
| `ghcr.io/jsonbro-labs/jsonbro:X.Y.Z` and `:latest` | Docker, on amd64 and arm64 |

[`install.sh`](../install.sh) installs the `.dmg` on macOS and the unpacked AppImage on Linux.

### One app for every Linux

Tauri needs WebKitGTK 4.1, which RHEL 9 and its rebuilds do not have. So the `.rpm` and the AppImage bring their own. Both hold what Tauri packs into its AppImage on Ubuntu 22.04, the oldest system with WebKitGTK 4.1. [`appdir.sh`](../packaging/linux/appdir.sh) makes that run from glibc 2.34 up:

- One copy of each library is kept, with links for its other names.
- Ubuntu's libstdc++ and FreeType come along, and are used only where the system's are too old. Elsewhere the system's have to win, or its graphics drivers do not load.
- The one function that asks for a newer glibc, `hypot`, is pointed at the older version of the same function, which every glibc has.
- The build fails if anything still needs more than glibc 2.34.

This is how [RobotRun](https://github.com/LucianCrainic/robotrun) is packaged, and the scripts come from there.

### The Docker image

It holds one program, `jsonbro-web`, on a base without a shell, and runs as a normal user. Two things differ from the app:

- **There is no key in the address,** so `http://localhost:7878` always works. The files the program can read are the container's own.
- **The port may be any,** as the one outside is not known inside. The name still has to be `localhost` or `127.0.0.1`, and commands are only taken from JSONBro's own page, so other websites cannot use it.

The checks are against websites, not against people: whoever reaches the port with another program than a browser can use it. That is why the README publishes the port at `127.0.0.1` only.

### The website

<https://jsonbro-labs.github.io/gui/> is not part of a release. [`page.yml`](../.github/workflows/page.yml) publishes it whenever `main` moves, which is step 3 below. It is the UI with the engine as WebAssembly, and nothing but files.

GitHub Pages has to be turned on once, in the repository's settings under Pages, with "GitHub Actions" as the source. The address then belongs to this repository, and hides a page `/gui/` of the organization's website.

## What is tested

Nothing is published unless all of this passes, on every architecture:

| | |
| --- | --- |
| Linux | The packages are installed in containers of Rocky Linux 9, Fedora, openSUSE Tumbleweed and Debian 12, started on a virtual display until the window has loaded, and removed. The same with `install.sh`. |
| macOS | `install.sh` installs the app, its signature and both architectures are checked, and it is started. |
| Windows | The installer runs, the app is started, and the uninstaller removes it. |
| Docker | The image runs as in the README. Who gets an answer, that the history outlives the container, and that it stops when asked. |

## Cutting a release

1. Set the version in `Cargo.toml` and `package.json`, and run `cargo check` so `Cargo.lock` follows. `scripts/release.sh check` says whether they agree.
2. Push that to `develop`, and also to a branch `release/X.Y.Z`. The branch runs everything but the publishing. The packages can be downloaded from the run.
3. When CI and that run have passed, move `main` to the same commit. `install.sh` is fetched from there.
4. Tag it: `git tag vX.Y.Z && git push origin vX.Y.Z`.

A version with a `-`, such as `0.2.0-rc.1`, becomes a pre-release. Neither `install.sh` nor `:latest` picks it up.

After the **first** release, check that the image can be pulled without signing in. If not, open `jsonbro` in the organization's [packages](https://github.com/orgs/jsonbro-labs/packages) and set its visibility to public.

## Signing for macOS

Without these secrets the app is signed ad hoc, and macOS asks before it opens a downloaded copy. With them it is signed and notarized:

| Secret | |
| --- | --- |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` | the Developer ID certificate, a `.p12` in base64, and its password |
| `APPLE_SIGNING_IDENTITY` | its name |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | for notarizing, with an app-specific password |
