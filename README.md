<!-- Its source is images/banner.svg. images/build.py makes every picture on this page. -->
<p align="center">
  <img src="images/banner.png" alt="JSONBro for the desktop. Format it. Picture it. Compare it. A window with a broken line of JSON, repaired and drawn as a graph." width="100%">
</p>

<h1 align="center">JSONBro for the desktop</h1>

<p align="center">
  <strong>Format it. Picture it. Compare it.</strong><br>
  A workbench for JSON, in a window of its own.
</p>

<p align="center">
  <a href="https://github.com/jsonbro-labs/gui/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/jsonbro-labs/gui/ci.yml?style=for-the-badge&amp;logo=githubactions&amp;logoColor=white&amp;label=Tests&amp;labelColor=0A192F" alt="Test status"></a>
  <img src="https://img.shields.io/badge/Rust-%E2%89%A51.93-1667F2?style=for-the-badge&amp;logo=rust&amp;logoColor=white&amp;labelColor=0A192F" alt="Requires Rust 1.93 or newer">
  <a href="https://tauri.app"><img src="https://img.shields.io/badge/Tauri-2-1667F2?style=for-the-badge&amp;logo=tauri&amp;logoColor=white&amp;labelColor=0A192F" alt="Built with Tauri 2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-1667F2?style=for-the-badge&amp;labelColor=0A192F" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://jsonbro-labs.github.io/gui/"><strong>Use it in the browser →</strong></a>
  &nbsp;·&nbsp;
  <a href="#getting-started"><strong>Install it →</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/jsonbro-labs/tui"><strong>Get it for the terminal →</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/jsonbro-labs/vscode"><strong>Get it for VS Code →</strong></a>
</p>

---

## Why JSONBro

Someone sends you an API response in a chat. It's one line, 400 KB long, and one of the quotes is wrong. The tools you have tell you it's invalid and stop there.

JSONBro **repairs it, shows you what it repaired, and gets out of the way.**

- **It fixes JSON, it doesn't grade it.** Single quotes, trailing commas, `True`/`None`, unquoted keys, a string that never ends. Repairs are underlined in the input and listed below it, and choosing one takes you there. A few small ones, such as dropped trailing commas, are not in the list, and the bar at the bottom names the first of those instead.
- **It doesn't fall over on big files.** A 12 MB document shows in 0.7 seconds on an M4 Mac, and scrolls smoothly.
- **It doesn't touch your numbers.** `9007199254740993123` and `1e400` keep their digits instead of being rounded.
- **It leaves your files alone.** None of them changes unless you save over it.

---

## Three ways to look at a document

Switch between them at the top, or with <kbd>⌘1</kbd>, <kbd>⌘2</kbd> and <kbd>⌘3</kbd>. On Windows and Linux, <kbd>⌘</kbd> is <kbd>Ctrl</kbd> everywhere on this page.

### Format

<p align="center">
  <img src="images/format.png" alt="A broken document beside its formatted text, with the list of repairs below" width="100%">
</p>

Open, paste, drop or type on the left, read on the right. It is formatted as you type, and what you select on one side is selected on the other. Folding, line numbers, and a search that can look in **names only**, **values only**, or both, with regular expressions if you want.

### Visual

The same document drawn instead of written, as an indented **tree** or as a **graph** of cards. Fold and unfold in either, walk it with the arrow keys, and copy any node's path, value or whole subtree. A pane at the side shows all of the selected value, and JSON inside of a string opens as a document of its own.

<p align="center">
  <img src="images/visual.png" alt="A document as a tree, beside its text and the details of the selected value" width="100%">
  <br><sub><em>Tree, beside the text it stands for and the selected value</em></sub>
</p>

<p align="center">
  <img src="images/graph.png" alt="The same document as a graph of cards and links" width="100%">
  <br><sub><em>The same document as a graph, with some of it folded</em></sub>
</p>

### Diff

<p align="center">
  <img src="images/diff.png" alt="Two documents side by side, with the list of changes between them" width="100%">
</p>

A real structural comparison, not a line diff: reordered keys are not changes, and array elements are matched by content rather than by position. Select a change to see where it is **in both documents**. Apply the ones you want to the original, reject the others, then save the result.

---

## It remembers

<p align="center">
  <img src="images/history.png" alt="The history at the side of the window, with one document pinned" width="100%">
</p>

- **The history is at the side**: recent files, documents and comparisons. Pin what you want to keep, rename it, or choose several and remove them together. <kbd>⌘B</kbd> hides it.
- **<kbd>⌘K</kbd> finds everything.** Type the name of a command, or of a file you had open before.
- **History has a budget.** The same document is kept once, and there is a limit on everything it holds.
- **It's shared with the [terminal version](https://github.com/jsonbro-labs/tui).** What you opened in one is there in the other.

---

## Getting started

To try it without installing anything, open **<https://jsonbro-labs.github.io/gui/>**. [More on that](#in-the-browser) below.

On **macOS and Linux**, this installs the app for you, without `sudo`:

```sh
curl -fsSL https://raw.githubusercontent.com/jsonbro-labs/gui/main/install.sh | sh
```

Or take a package from the [latest release](https://github.com/jsonbro-labs/gui/releases/latest):

| System | Package |
|---|---|
| macOS 11 or newer, Apple silicon and Intel | `.dmg` |
| Windows 10 and 11 | `-setup.exe` |
| Fedora, openSUSE, and RHEL, Rocky and Alma 9 or newer | `.rpm` |
| Debian 12, Ubuntu 22.04 and newer | `.deb` |
| Any other Linux with glibc 2.34 or newer | `.AppImage` |

The app is not signed by a developer that Apple or Microsoft knows, so a package you downloaded in a browser is stopped the first time. On macOS allow it in **System Settings → Privacy & Security → Open Anyway**, on Windows with **More info → Run anyway**. The command above avoids this on macOS.

Open files from the window, drop them on it, or name them in a terminal:

```sh
jsonbro-gui response.json            # format, search, repair
jsonbro-gui before.json after.json   # compare
```

### In the browser

**<https://jsonbro-labs.github.io/gui/>** is the same JSONBro as a website. There is no server behind it: the engine runs in the page, so your documents stay on your computer.

- **Files** are opened through the browser, and saving downloads them. A website cannot list the files you had open, but the documents themselves are in the history.
- **Settings and history** are kept by the browser, apart from those of the app. They go when you delete the data of the website.
- **After a reload** nothing is open. The document you had is the first one in the history, unless you turned the history off. Of one over 128 KB only the start is there, which the settings can change.
- **Host it yourself:** `pnpm build:page` makes the folder `ui/dist-page`, for any web server and any address.

### Docker

If you would rather not install an app, run JSONBro in the background and use it in your browser:

```sh
docker run -d --name jsonbro --restart unless-stopped \
  -p 127.0.0.1:7878:7878 -v jsonbro:/data ghcr.io/jsonbro-labs/jsonbro
```

Then open **<http://localhost:7878>**. Unlike the website, this works offline and keeps what is open when you reload. It has everything the window has. Files are opened from your computer through the browser, and saving downloads them.

- **Another port:** change the first number, as in `-p 127.0.0.1:9000:7878`.
- **Settings and history** are in the volume `jsonbro`, so they outlive the container.
- **Keep the `127.0.0.1`.** There is no password. With it, only your computer reaches JSONBro.
- **To update,** `docker pull ghcr.io/jsonbro-labs/jsonbro`, `docker rm -f jsonbro`, and run it again.

The documents in these pictures are in [`examples`](examples).

### Keyboard

<kbd>F1</kbd> shows all of them, and <kbd>⌘K</kbd> shows the key next to every command.

| | |
|---|---|
| <kbd>⌘1</kbd> <kbd>⌘2</kbd> <kbd>⌘3</kbd> | Format, Visual, Diff |
| <kbd>⌘K</kbd> | Every command by name |
| <kbd>⌘N</kbd> <kbd>⌘O</kbd> <kbd>⌘S</kbd> | New, open, save |
| <kbd>⌘F</kbd> then <kbd>F3</kbd> <kbd>⇧F3</kbd> | Search, next, previous |
| <kbd>⌘G</kbd> | Switch between tree and graph |
| <kbd>⌘B</kbd> <kbd>⌘,</kbd> | History, settings |

<details>
<summary><strong>All keys</strong></summary>

<br>

| Anywhere | |
|---|---|
| <kbd>⌘N</kbd> <kbd>⌘O</kbd> <kbd>⌘S</kbd> | New, open, save |
| <kbd>⌘⇧V</kbd> | Open what is on the clipboard |
| <kbd>⌘1</kbd> <kbd>⌘2</kbd> <kbd>⌘3</kbd> | Format, Visual, Diff |
| <kbd>⌘K</kbd> <kbd>⌘B</kbd> <kbd>⌘,</kbd> | Commands, history, settings |
| <kbd>⌘=</kbd> <kbd>⌘-</kbd> <kbd>⌘0</kbd> | Zoom in, out, back to 100% |
| <kbd>F1</kbd> <kbd>F11</kbd> | All keys, full screen |

| In a document | |
|---|---|
| <kbd>⌘↩</kbd> | Read the edited text |
| <kbd>⌘F</kbd> <kbd>F3</kbd> <kbd>⇧F3</kbd> | Search, next, previous |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move. Also <kbd>PgUp</kbd> <kbd>PgDn</kbd> <kbd>Home</kbd> <kbd>End</kbd> |
| <kbd>←</kbd> <kbd>→</kbd> | Close and step out, open and step in |
| <kbd>Space</kbd> or <kbd>↩</kbd> | Fold or unfold |
| <kbd>⌘⌥E</kbd> <kbd>⌘⌥W</kbd> | Unfold all, fold all |
| <kbd>⌘C</kbd> | Copy the selected name and value |
| <kbd>⌘⇧C</kbd> <kbd>⌘⌥C</kbd> | Copy the path, the value |

| In Visual | |
|---|---|
| <kbd>⌘G</kbd> | Tree or graph |
| <kbd>+</kbd> <kbd>-</kbd> <kbd>0</kbd> | In the graph: larger, smaller, all of it |

| In Diff | |
|---|---|
| <kbd>⌥↓</kbd> <kbd>⌥↑</kbd> | Next change, previous change |
| <kbd>⌥A</kbd> <kbd>⌥R</kbd> <kbd>⌥U</kbd> | Apply, reject, undo. In the list of changes also without <kbd>⌥</kbd> |

</details>

---

## Settings

<p align="center">
  <img src="images/settings.png" alt="The settings, with fonts, sizes and spacing" width="100%">
</p>

Sensible out of the box. <kbd>⌘,</kbd> opens them, and every change applies right away. There is a search, each setting you changed can be put back on its own, and all of them can be exported to another computer.

<details>
<summary><strong>All settings</strong></summary>

<br>

| Setting | Default | What it does |
|---|---|---|
| **Themes** | | |
| Color mode | System | Light, dark, or what your computer uses. |
| Dark theme, light theme | JSONBro | The colors of each mode. |
| **Text & display** | | |
| Text size, document text size | 13 px | For the interface, and for JSON. |
| Interface font, document font | the system's | Any font you have installed. |
| Row spacing | Normal | Compact, normal or relaxed. |
| Zoom | 100% | Everything together, 50 to 300%. |
| Animations | System | On, reduced, or what your computer uses. |
| Hide messages after | 4 s | Errors stay until you close them. |
| **Layout** | | |
| History sidebar, status bar, list of repairs | on | What shows in the window. |
| Start with | Format | Format or Visual. |
| List of changes | In the middle | In the middle, right or bottom. |
| Sizes of the panes | | Drag the line between two panes. A double-click puts it back. |
| **Format** | | |
| Format the input | While typing | While typing, on paste, or when asked. |
| Largest input to edit | 2 MB | Larger documents are shown, but cannot be typed into. |
| Indent | 2 | Spaces for each level, up to 16. |
| Line numbers, indent guides | on | What shows beside the text. |
| Look in | Names and values | Where a search looks at first. |
| **Visual** | | |
| Show documents as | Tree | Tree or graph. |
| Text beside the picture | on | The formatted text, or the input. |
| Selected value | on | A pane with the whole value, its path and its type. |
| **Compare** | | |
| Strict | off | Leave out what is only in the modified document. |
| Color all changes | on | Or only the selected one. |
| Largest document to compare | 25 MB | |
| Work for matching arrays | 1000000 | Beyond this many steps, items are matched by position. |
| **History** | | |
| Keep a history | on | When off, nothing new is written down. |
| Entries of each kind | 50 | Pinned ones are not counted. |
| Text kept of each document | 128 KB | Of a longer one only the start is kept. |
| Size of the whole history | 5 MB | |

They are kept in `~/.config/jsonbro/gui-settings.json`, or under `$XDG_CONFIG_HOME` if you set that, and in `%APPDATA%\jsonbro` on Windows.

</details>

### Themes

<p align="center">
  <img src="images/themes.png" alt="The same document in the themes JSONBro Light, Catppuccin Mocha, Gruvbox Light and Solarized Dark" width="100%">
</p>

JSONBro has its own light and dark theme, and comes with Gruvbox, Catppuccin, Tokyo Night, Solarized, Rosé Pine, Everforest, One, Nord and Dracula.

You can also change any color and keep the result as a theme of your own, or import a color scheme from VS Code, Base16, iTerm2, Alacritty, kitty, Ghostty and others.

### The engine

Reading, repairing, formatting, searching and comparing all happen in the [JSONBro core](https://github.com/jsonbro-labs/core), written in Rust. The [terminal version](https://github.com/jsonbro-labs/tui) and the [VS Code extension](https://github.com/jsonbro-labs/vscode) use the same one. The window is built with [Tauri](https://tauri.app), and what is in it with [React](https://react.dev).

---

## Good to know

- **Nothing leaves your machine.** The window talks to a small server inside the program, which only answers that window. In Docker it only answers its own page at `localhost`. The [website](#in-the-browser) has no server, and the page forbids itself to send anything elsewhere.
- **One document per line works too.** `.ndjson` and `.jsonl` files are shown together as an array, and saved as lines again. For any other text, choose it in the bar at the bottom.
- **What it keeps** is in `~/.local/state/jsonbro/history.json`, or under `$XDG_STATE_HOME`, and in `%LOCALAPPDATA%\jsonbro` on Windows.
- **It has been used by hand on macOS so far.** On Linux and Windows every release is installed and started by a script, but nobody has worked with the window there yet.
- Found a bug or want something? [Open an issue](https://github.com/jsonbro-labs/gui/issues), with a sample if you can, and without any private data.

---

## Working on it

You need [Rust](https://rustup.rs) 1.93 or newer, [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io), and on Linux [what Tauri needs](https://tauri.app/start/prerequisites/#linux).

```sh
git clone https://github.com/jsonbro-labs/gui && cd gui
pnpm install
pnpm build                                # the UI, which is compiled into the program
cargo run -- examples/needs-repair.json   # the app
pnpm tauri build                          # its packages, in target/release/bundle
```

`jsonbro-web` is the same program for a browser, for working on the UI and for its tests:

```sh
cargo run --no-default-features --features web --bin jsonbro-web
```

The page that needs no program is built with `rustup target add wasm32-unknown-unknown` and `pnpm build:page`. `pnpm exec vite preview ui --mode page` serves it.

The Docker image runs `jsonbro-web` too. `docker build -t jsonbro .` makes the image, and `packaging/verify/docker.sh jsonbro` tests it.

Checks:

```sh
cargo test --no-default-features --features web
cargo clippy --all-targets -- -D warnings
cargo build --no-default-features --features web && pnpm test   # the UI, in Chromium
pnpm build:page && pnpm test:page                               # the same without a program
```

Work goes to `develop`, and `main` is what is ready to use. How a version is released is in [docs/releasing.md](docs/releasing.md). After a change to how it looks, `python3 images/build.py` takes the pictures on this page again. What it needs is at the top of [the script](images/build.py).

<details>
<summary><strong>Where things are</strong></summary>

<br>

| Where | What |
|---|---|
| `src/main.rs` | The window, the menu bar and the dialogs |
| `src/server.rs`, `src/api.rs`, `src/wire.rs` | The server, its commands and its answers |
| `src/page.rs`, `src/page_files.rs`, `ui/src/page` | What takes the place of the server in the website |
| `src/workspace.rs` | What is open, and what every command does to it |
| `src/document.rs`, `src/outline.rs` | Reading, and moving, folding and searching in a document |
| `src/diff.rs`, `src/source.rs` | Comparing and applying, and the rows of the input |
| `src/history.rs`, `src/settings.rs`, `src/files.rs` | What is kept, and writing files safely |
| `ui/src/actions.ts` | Every command, with its shortcut |
| `ui/src/views`, `ui/src/shell` | Format, Visual and Diff, and the bars around them |
| `ui/src/settings`, `ui/src/themes` | Settings and themes |
| `packaging`, `Dockerfile` | The packages, and how they are tested |
| `ui/src/ds` | Buttons, menus, dialogs and lists, which know nothing of the app |

</details>

<br>

<p align="center">
  <a href="https://github.com/jsonbro-labs/gui">Source</a> ·
  <a href="https://github.com/jsonbro-labs/core">Core</a> ·
  <a href="https://github.com/jsonbro-labs/gui/issues">Issues</a> ·
  <a href="LICENSE">MIT</a>
</p>
