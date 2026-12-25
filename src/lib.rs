//! JSONBro in a window: the engine behind a local web UI.
//!
//! Documents stay in this process. The UI, in the desktop window or in a browser, asks for
//! the rows it shows and sends commands. `start` is what both programs share: `jsonbro-gui`
//! shows the UI in a native window, and `jsonbro-web` leaves it to a browser.
//!
//! The third way has no program: as WebAssembly the engine runs in the page itself, which
//! any web server can then serve. `page` takes the place of `server` there.

mod api;
mod clock;
mod diff;
mod document;
#[cfg(not(target_family = "wasm"))]
mod files;
/// A page has no files.
#[cfg(target_family = "wasm")]
#[path = "page_files.rs"]
mod files;
mod history;
mod outline;
#[cfg(target_family = "wasm")]
mod page;
#[cfg(not(target_family = "wasm"))]
mod program;
#[cfg(not(target_family = "wasm"))]
mod server;
mod settings;
mod source;
mod text;
mod wire;
mod workspace;

#[cfg(not(target_family = "wasm"))]
pub use program::{Access, Running, start};
use std::path::{Path, PathBuf};

/// What only the desktop around the UI can do. Called off the main thread.
pub trait Shell: Send + Sync {
    fn open_files(&self, title: &str, several: bool) -> Vec<PathBuf>;
    fn save_file(&self, folder: Option<&Path>, name: &str) -> Option<PathBuf>;
    fn copy(&self, text: String) -> Result<(), String>;
    fn paste(&self) -> Result<String, String>;
    fn zoom(&self, scale: f64) -> Result<(), String>;
    /// Go to full screen, or back.
    fn fullscreen(&self) -> Result<(), String>;
}
