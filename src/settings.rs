//! What the user chose, kept in `gui-settings.json` beside the terminal app's `config.yaml`.
//!
//! The document is the UI's own. The server keeps it, because the desktop app serves on
//! another port each time and `localStorage` belongs to one port, and reads the few values
//! the engine needs from it.

use crate::diff::Comparison;
use crate::document::Reading;
use crate::files;
use crate::history::Limits;
use serde_json::Value;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

/// Custom themes take a few KB each, so this leaves room for hundreds.
const MAX_BYTES: usize = 512 * 1024;

/// Where the settings are kept for this user.
pub fn default_file() -> Option<PathBuf> {
    let folder = files::user_folder("APPDATA", "XDG_CONFIG_HOME", ".config")?;
    Some(folder.join("jsonbro/gui-settings.json"))
}

/// Read the settings. A file that is not there yet is `null`.
pub fn load(file: &Path) -> io::Result<Value> {
    let bytes = match std::fs::read(file) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Value::Null),
        read => read?,
    };
    let value: Value = serde_json::from_slice(&bytes)?;
    match value.is_object() {
        true => Ok(value),
        false => Err(io::Error::new(ErrorKind::InvalidData, "not an object")),
    }
}

pub fn save(file: &Path, settings: &Value) -> io::Result<()> {
    let text = serde_json::to_string_pretty(settings)?;
    if !settings.is_object() || text.len() > MAX_BYTES {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            "too large, or not an object",
        ));
    }
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    files::replace(file, &text)
}

/// The settings the engine needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Engine {
    pub indent: usize,
    /// Leave out of new comparisons what is only in the second document.
    pub strict: bool,
    /// Most work for matching two arrays by content.
    pub align_budget: usize,
    /// Bytes of the largest document to compare.
    pub compare_limit: u64,
    pub keep_history: bool,
    pub history: Limits,
}

impl Default for Engine {
    fn default() -> Self {
        Self::read(&Value::Null)
    }
}

impl Engine {
    /// Read them from the UI's settings. What is missing or out of range is the default.
    pub fn read(settings: &Value) -> Self {
        let number = |key: &str, most: u64, default: u64| {
            let value = settings[key].as_u64().filter(|value| *value <= most);
            value.unwrap_or(default)
        };
        let flag = |key: &str, default| settings[key].as_bool().unwrap_or(default);
        let limits = Limits::default();
        Self {
            indent: number("indent", 16, 2) as usize,
            strict: flag("strict", false),
            align_budget: number("alignBudget", 1_000_000_000, 1_000_000) as usize,
            compare_limit: number("compareLimitMb", 1024, 25) * 1024 * 1024,
            keep_history: flag("keepHistory", true),
            history: Limits {
                entries: number("historyEntries", 1000, limits.entries as u64) as usize,
                entry_size: number("historyEntryKb", 10_240, 128) as usize * 1024,
                total_size: number("historyTotalMb", 100, 5) as usize * 1024 * 1024,
            },
        }
    }

    pub fn reading(&self) -> Reading {
        Reading {
            lines: false,
            indent: self.indent,
        }
    }

    pub fn comparison(&self) -> Comparison {
        Comparison::new(self.strict, self.align_budget, self.reading())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_are_kept_and_start_empty() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("new/gui-settings.json");
        assert_eq!(load(&file).unwrap(), Value::Null);
        let settings = json!({ "indent": 4, "darkTheme": "nord" });
        save(&file, &settings).unwrap();
        assert_eq!(load(&file).unwrap(), settings);
        assert!(save(&file, &json!([1])).is_err());
        assert!(save(&file, &json!({ "x": "a".repeat(MAX_BYTES) })).is_err());
        assert_eq!(load(&file).unwrap(), settings);
    }

    #[test]
    fn values_that_make_no_sense_are_the_defaults() {
        let odd = json!({ "indent": 99, "strict": "yes", "historyEntries": -1, "alignBudget": 7 });
        let expected = Engine {
            align_budget: 7,
            ..Engine::default()
        };
        assert_eq!(Engine::read(&odd), expected);
        assert_eq!(Engine::default().indent, 2);
        assert_eq!(Engine::default().history, Limits::default());
    }
}
