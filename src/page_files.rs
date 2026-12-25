//! What `files.rs` is to a program, for JSONBro inside a web page. There are no files here,
//! only the settings and the history. The page hands them over at the start and takes them
//! back when they changed (`page.rs`), and the browser keeps them.

use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

#[derive(Default)]
struct Kept {
    text: String,
    /// Whether the page has yet to take it.
    is_new: bool,
}

static KEPT: Mutex<BTreeMap<PathBuf, Kept>> = Mutex::new(BTreeMap::new());

fn kept() -> MutexGuard<'static, BTreeMap<PathBuf, Kept>> {
    KEPT.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Put here what the browser has.
pub fn load(path: PathBuf, text: String) {
    let is_new = false;
    kept().insert(path, Kept { text, is_new });
}

/// The text of a file if it changed since it was loaded, or taken before.
pub fn take_new(path: &Path) -> Option<String> {
    let mut kept = kept();
    let kept = kept.get_mut(path).filter(|kept| kept.is_new)?;
    kept.is_new = false;
    Some(kept.text.clone())
}

pub fn read(path: &Path) -> io::Result<Vec<u8>> {
    let kept = kept();
    let kept = kept.get(path).ok_or(ErrorKind::NotFound)?;
    Ok(kept.text.clone().into_bytes())
}

pub fn keep(path: &Path, text: &str, _private: bool) -> io::Result<()> {
    let (text, is_new) = (text.to_owned(), true);
    kept().insert(path.to_owned(), Kept { text, is_new });
    Ok(())
}

/// The browser saves documents itself, as downloads.
pub fn write(_: &Path, _: &str) -> io::Result<()> {
    Err(ErrorKind::Unsupported.into())
}

pub fn user_folder(_: &str, _: &str, _: &str) -> Option<PathBuf> {
    Some(PathBuf::new())
}

pub fn short(path: &Path) -> String {
    path.to_string_lossy().into()
}
