//! JSONBro as a desktop app: the server runs in this process, and a native window shows its
//! UI. The page has no access to Tauri. What it needs from the desktop goes through `Shell`.
//!
//! `jsonbro-gui [FILE [OTHER]]` opens one file, or compares two.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use jsonbro_gui::{Access, Running, Shell};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, DragDropEvent, Manager, RunEvent, WebviewUrl, WebviewWindow};
use tauri::{WebviewWindowBuilder, WindowEvent, webview::PageLoadEvent};
use tauri_plugin_dialog::{
    DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult,
};

/// The server, and before it runs the files the system asked for.
enum Stage {
    Starting(Vec<PathBuf>),
    Ready(Running),
}
type State = Mutex<Stage>;

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        // WebKitGTK's DMABUF renderer aborts the app when it does not get along with the
        // graphics drivers. This UI does fine without. Set the variable to 0 to opt out.
        // SAFETY: no other thread exists yet.
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }
    let paths = std::env::args_os().skip(1);
    // Old versions of macOS pass `-psn_…` to apps started from the Finder.
    let paths = paths.filter(|path| !path.to_string_lossy().starts_with("-psn"));
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(State::new(Stage::Starting(
            paths.map(PathBuf::from).collect(),
        )))
        .setup(|app| {
            let handle = app.handle().clone();
            // Dialogs block, so they must not run on the main thread.
            std::thread::spawn(move || launch(&handle));
            Ok(())
        });
    #[cfg(target_os = "macos")]
    let builder =
        builder
            .menu(menu::build)
            .on_menu_event(|handle, event| match event.id().as_ref() {
                "quit" => close(handle),
                action => evaluate(handle, &format!("window.jsonbro?.run({action:?})")),
            });
    let app = builder.build(tauri::generate_context!());
    app.expect("cannot start JSONBro")
        .run(|handle, event| match event {
            RunEvent::WindowEvent {
                event: WindowEvent::CloseRequested { api, .. },
                ..
            } => {
                api.prevent_close();
                close(handle);
            }
            RunEvent::WindowEvent {
                event: WindowEvent::DragDrop(event),
                ..
            } => drag(handle, &event),
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                let paths = urls.iter().filter_map(|url| url.to_file_path().ok());
                open(handle, paths.collect());
            }
            _ => {}
        });
}

/// Start the server and open the window.
fn launch(handle: &AppHandle) {
    let state = handle.state::<State>();
    let paths = match &mut *state.lock().unwrap_or_else(PoisonError::into_inner) {
        Stage::Starting(paths) => std::mem::take(paths),
        Stage::Ready(_) => return,
    };
    let shell = Desktop {
        handle: handle.clone(),
        clipboard: Mutex::new(None),
    };
    let started = jsonbro_gui::start(&paths, Access::default(), Some(Box::new(shell)));
    let opened = tauri::async_runtime::block_on(started)
        .map_err(|error| format!("Its server does not start: {error}"))
        .and_then(|running| {
            let url = running.url.parse().map_err(|error| format!("{error}"))?;
            let mut stage = state.lock().unwrap_or_else(PoisonError::into_inner);
            if let Stage::Starting(late) = &*stage {
                running.open(late);
            }
            *stage = Stage::Ready(running);
            drop(stage);
            show(handle, url).map_err(|error| format!("Its window does not open: {error}"))
        });
    if let Err(error) = opened {
        let dialog = handle.dialog().message(error).title("JSONBro cannot start");
        dialog.kind(MessageDialogKind::Error).blocking_show();
        handle.exit(1);
    }
}

fn show(handle: &AppHandle, url: tauri::Url) -> tauri::Result<()> {
    let ours = url.origin();
    WebviewWindowBuilder::new(handle, "main", WebviewUrl::External(url))
        .title("JSONBro")
        .inner_size(1440.0, 900.0)
        .min_inner_size(720.0, 480.0)
        .center()
        // Without a white flash before a dark page.
        .visible(false)
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Finished {
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .on_navigation(move |url| url.origin() == ours)
        .build()
        .map(drop)
}

fn evaluate(handle: &AppHandle, script: &str) {
    if let Some(window) = handle.get_webview_window("main") {
        let _ = window.eval(script);
    }
}

/// Open files from the Finder, now or as soon as there is a window.
#[cfg(target_os = "macos")]
fn open(handle: &AppHandle, paths: Vec<PathBuf>) {
    let state = handle.state::<State>();
    let running = match &mut *state.lock().unwrap_or_else(PoisonError::into_inner) {
        Stage::Starting(before) => return before.extend(paths),
        Stage::Ready(running) => running.clone(),
    };
    let handle = handle.clone();
    // A large document takes a while to read.
    std::thread::spawn(move || {
        running.open(&paths);
        evaluate(&handle, "window.jsonbro?.refresh()");
    });
}

const QUIT: &str = "Quit without saving";

/// Quit, unless that would lose something the user wants to keep.
fn close(handle: &AppHandle) {
    let state = handle.state::<State>();
    let is_unsaved = match &*state.lock().unwrap_or_else(PoisonError::into_inner) {
        Stage::Starting(_) => false,
        Stage::Ready(running) => running.unsaved(),
    };
    if !is_unsaved {
        return quit(handle);
    }
    let mut dialog = handle.dialog().message(
        "You applied changes to the original document. They are lost unless you save it first.",
    );
    // Part of the window. On its own it could be behind another one.
    if let Some(window) = handle.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    let quits = handle.clone();
    dialog
        .title("Quit without saving?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            // First, because Return presses it.
            "Cancel".into(),
            QUIT.into(),
        ))
        .show_with_result(move |answer| {
            // Closing the question is no answer.
            if matches!(answer, MessageDialogResult::Custom(name) if name == QUIT) {
                quit(&quits);
            }
        });
}

fn quit(handle: &AppHandle) {
    let state = handle.state::<State>();
    if let Stage::Ready(running) = &*state.lock().unwrap_or_else(PoisonError::into_inner) {
        running.finish();
    }
    handle.exit(0);
}

/// Tell the page about files held over it, and which ones were dropped where.
fn drag(handle: &AppHandle, event: &DragDropEvent) {
    let scale = handle
        .get_webview_window("main")
        .map(|window| window.scale_factor());
    let scale = scale.and_then(Result::ok).unwrap_or(1.0);
    let (kind, position, paths) = match event {
        DragDropEvent::Enter { position, paths } => ("over", Some(position), Some(paths)),
        DragDropEvent::Over { position } => ("over", Some(position), None),
        DragDropEvent::Drop { position, paths } => ("drop", Some(position), Some(paths)),
        _ => ("leave", None, None),
    };
    let event = serde_json::json!({
        "kind": kind,
        "x": position.map(|position| position.x / scale),
        "y": position.map(|position| position.y / scale),
        "paths": paths,
    });
    evaluate(handle, &format!("window.jsonbro?.drag({event})"));
}

struct Desktop {
    handle: AppHandle,
    /// Kept, because on Linux what was copied goes away with it.
    clipboard: Mutex<Option<arboard::Clipboard>>,
}

impl Desktop {
    fn window(&self) -> Result<WebviewWindow, String> {
        self.handle
            .get_webview_window("main")
            .ok_or("There is no window".into())
    }

    fn clipboard<T>(
        &self,
        task: impl FnOnce(&mut arboard::Clipboard) -> Result<T, arboard::Error>,
    ) -> Result<T, String> {
        let mut kept = self
            .clipboard
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let clipboard = match &mut *kept {
            Some(clipboard) => Ok(clipboard),
            none => arboard::Clipboard::new().map(|clipboard| none.insert(clipboard)),
        };
        let done = clipboard.and_then(task);
        done.map_err(|error| format!("The clipboard does not work: {error}"))
    }
}

impl Shell for Desktop {
    fn open_files(&self, title: &str, several: bool) -> Vec<PathBuf> {
        let mut dialog = self.handle.dialog().file().set_title(title);
        if let Ok(window) = self.window() {
            dialog = dialog.set_parent(&window);
        }
        let picked = match several {
            true => dialog.blocking_pick_files(),
            false => dialog.blocking_pick_file().map(|path| vec![path]),
        };
        let paths = picked.into_iter().flatten();
        paths.filter_map(|path| path.into_path().ok()).collect()
    }

    fn save_file(&self, folder: Option<&Path>, name: &str) -> Option<PathBuf> {
        let mut dialog = self.handle.dialog().file().set_file_name(name);
        if let Some(folder) = folder {
            dialog = dialog.set_directory(folder);
        }
        if let Ok(window) = self.window() {
            dialog = dialog.set_parent(&window);
        }
        dialog.blocking_save_file()?.into_path().ok()
    }

    fn copy(&self, text: String) -> Result<(), String> {
        self.clipboard(|clipboard| clipboard.set_text(text))
    }

    fn paste(&self) -> Result<String, String> {
        self.clipboard(|clipboard| match clipboard.get_text() {
            // A picture, or nothing at all.
            Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
            text => text,
        })
    }

    fn zoom(&self, scale: f64) -> Result<(), String> {
        self.window()?
            .set_zoom(scale)
            .map_err(|error| error.to_string())
    }

    fn fullscreen(&self) -> Result<(), String> {
        let window = self.window()?;
        let is_full = window.is_fullscreen();
        let done = is_full.and_then(|is_full| window.set_fullscreen(!is_full));
        done.map_err(|error| error.to_string())
    }
}

/// The menu bar of macOS. Its items run the actions of the UI by name. Elsewhere the UI
/// alone does, because a menu there would take a row of the window.
#[cfg(target_os = "macos")]
mod menu {
    use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
    use tauri::{AppHandle, Wry};

    pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
        let item = |id: &str, name: &str, keys: &str| {
            let keys = Some(keys).filter(|keys| !keys.is_empty());
            MenuItem::with_id(app, id, name, true, keys)
        };
        let line = || PredefinedMenuItem::separator(app);
        let about = AboutMetadata {
            name: Some("JSONBro".into()),
            ..AboutMetadata::default()
        };
        let own = Submenu::with_items(
            app,
            "JSONBro",
            true,
            &[
                &PredefinedMenuItem::about(app, None, Some(about))?,
                &line()?,
                &item("settings", "Settings…", "Cmd+,")?,
                &line()?,
                &PredefinedMenuItem::services(app, None)?,
                &line()?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &line()?,
                // Its own, because the system's would not ask about unsaved changes.
                &item("quit", "Quit JSONBro", "Cmd+Q")?,
            ],
        )?;
        let file = Submenu::with_items(
            app,
            "File",
            true,
            &[
                &item("new", "New", "Cmd+N")?,
                &item("open", "Open…", "Cmd+O")?,
                &item("paste", "Open Clipboard", "Cmd+Shift+V")?,
                &line()?,
                &item("save", "Save As…", "Cmd+S")?,
                &line()?,
                &PredefinedMenuItem::close_window(app, None)?,
            ],
        )?;
        let edit = Submenu::with_items(
            app,
            "Edit",
            true,
            &[
                &PredefinedMenuItem::undo(app, None)?,
                &PredefinedMenuItem::redo(app, None)?,
                &line()?,
                &PredefinedMenuItem::cut(app, None)?,
                &PredefinedMenuItem::copy(app, None)?,
                &PredefinedMenuItem::paste(app, None)?,
                &PredefinedMenuItem::select_all(app, None)?,
                &line()?,
                &item("find", "Find…", "Cmd+F")?,
            ],
        )?;
        let view = Submenu::with_items(
            app,
            "View",
            true,
            &[
                &item("format", "Format", "Cmd+1")?,
                &item("visual", "Visual", "Cmd+2")?,
                &item("diff", "Diff", "Cmd+3")?,
                &line()?,
                &item("sidebar", "Toggle History", "Cmd+B")?,
                &item("palette", "Commands…", "Cmd+K")?,
                &line()?,
                &item("zoomIn", "Zoom In", "Cmd+=")?,
                &item("zoomOut", "Zoom Out", "Cmd+-")?,
                &item("zoomReset", "Actual Size", "Cmd+0")?,
                &line()?,
                &PredefinedMenuItem::fullscreen(app, None)?,
            ],
        )?;
        let window = Submenu::with_items(
            app,
            "Window",
            true,
            &[
                &PredefinedMenuItem::minimize(app, None)?,
                &PredefinedMenuItem::maximize(app, None)?,
            ],
        )?;
        let help = Submenu::with_items(
            app,
            "Help",
            true,
            &[&item("shortcuts", "Keyboard Shortcuts", "")?],
        )?;
        Menu::with_items(app, &[&own, &file, &edit, &view, &window, &help])
    }
}
