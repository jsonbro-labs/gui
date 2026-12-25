//! Writing files so that a failure never leaves half of one.

use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;

pub fn read(path: &Path) -> io::Result<Vec<u8>> {
    fs::read(path)
}

/// Replace a file of this program, in a folder that may have to be made first. One that is
/// `private` is for this user only.
pub fn keep(path: &Path, text: &str, private: bool) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true);
        #[cfg(unix)]
        if private {
            std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
        }
        #[cfg(not(unix))]
        let _ = private;
        builder.create(folder)?;
    }
    // A new file is readable by this user only, as `replace` makes it.
    replace(path, text)
}

/// Write a file, whether or not there is one already.
pub fn write(path: &Path, text: &str) -> io::Result<()> {
    match create(path, text) {
        Err(error) if error.kind() == ErrorKind::AlreadyExists => replace(path, text),
        done => done,
    }
}

/// Write a new file, with the permissions new files get here. Fails if there is one already.
fn create(path: &Path, text: &str) -> io::Result<()> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    let written = file
        .write_all(text.as_bytes())
        .and_then(|()| file.sync_all());
    if written.is_err() {
        // It was made just now, so nothing of the user's is lost.
        let _ = fs::remove_file(path);
    }
    written
}

/// Replace a file's contents in one step, keeping its permissions.
pub fn replace(path: &Path, text: &str) -> io::Result<()> {
    // Write to what a link points at, rather than replacing the link.
    let path = match fs::canonicalize(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => path.to_owned(),
        found => found?,
    };
    let folder = path.parent().unwrap_or(Path::new("."));
    let mut file = NamedTempFile::new_in(folder)?;
    file.write_all(text.as_bytes())?;
    if let Ok(existing) = fs::metadata(&path) {
        if existing.permissions().readonly() {
            return Err(io::Error::new(
                ErrorKind::PermissionDenied,
                "it is read-only",
            ));
        }
        file.as_file().set_permissions(existing.permissions())?;
    }
    file.as_file().sync_all()?;
    file.persist(&path)?;
    Ok(())
}

/// A folder for the files of programs: from a variable, or in the user's home.
pub fn user_folder(windows: &str, standard: &str, in_home: &str) -> Option<PathBuf> {
    let from = |name| std::env::var_os(name).map(PathBuf::from);
    if cfg!(windows) {
        return from(windows);
    }
    // A relative one is to be ignored, says the standard.
    from(standard)
        .filter(|path| path.is_absolute())
        .or_else(|| Some(std::env::home_dir()?.join(in_home)))
}

/// A path as short as it can be written, for display.
pub fn short(path: &Path) -> String {
    let home = std::env::home_dir().filter(|home| !home.as_os_str().is_empty());
    match home.and_then(|home| path.strip_prefix(home).ok().map(Path::to_owned)) {
        Some(inside) => format!("~/{}", inside.to_string_lossy()),
        None => path.to_string_lossy().into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writing_replaces_in_one_step_and_leaves_nothing_behind() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("a.json");
        write(&path, "1").unwrap();
        write(&path, "2").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "2");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn replacing_keeps_links_and_permissions_and_respects_read_only() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let folder = tempfile::tempdir().unwrap();
        let (path, link) = (folder.path().join("a.json"), folder.path().join("link"));
        fs::write(&path, "1").unwrap();
        symlink(&path, &link).unwrap();
        let mode = |mode| fs::set_permissions(&path, fs::Permissions::from_mode(mode)).unwrap();
        mode(0o640);
        replace(&link, "2").unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
        assert_eq!(fs::read_to_string(&path).unwrap(), "2");
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o640
        );
        mode(0o440);
        assert!(replace(&path, "3").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "2");
    }
}
