//! The copy for the finance app on a phone. What the app reads in the workbooks is kept next to the master file. The copy
//! itself goes to the folder that the app has in Dropbox, and only when it is locked.
use std::{
    fs, io,
    path::{Path, PathBuf},
};

use crate::files::{reason, swap_in};

pub const PART: &str = "Finance app data.json";
const LOCKED: &str = "Finance for the app.locked";
/// Every locked copy starts with this. See `src/data/locked.ts` of the app.
const MARK: &[u8] = b"FINLOCK1";
/// What is typed on a phone comes in a file that starts with this name. See `src/data/entries.ts` of the app.
const PHONE: &str = "From a phone ";
/// Far more than anybody types.
const PHONE_MOST: u64 = 1_000_000;
/// What the app itself keeps in its folder.
const APPS_OWN: &str = "sync.json";

/// The folder that the app has in this Dropbox: the one with the file that it syncs.
pub fn folder(dropbox: &Path) -> Option<PathBuf> {
    fs::read_dir(dropbox.join("Apps"))
        .ok()?
        .flatten()
        .map(|e| e.path())
        .find(|dir| {
            fs::read(dir.join(APPS_OWN))
                .ok()
                .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
                .is_some_and(|file| file["stores"].is_object())
        })
}

pub fn read_part(folder: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(folder.join(PART)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        other => other
            .map(Some)
            .map_err(|e| format!("{PART} couldn’t be read: {}", reason(&e))),
    }
}

pub fn write_part(folder: &Path, text: &str) -> Result<(), String> {
    swap_in(folder, PART, text.as_bytes(), 20)
        .map_err(|e| format!("{PART} couldn’t be saved: {}", reason(&e)))
}

/// Doesn't wait long for another program that has the file open, because this also happens while the window closes.
pub fn write_locked(folder: &Path, bytes: &[u8]) -> Result<(), String> {
    if !bytes.starts_with(MARK) {
        return Err("The copy for the app isn’t locked, so it wasn’t saved.".into());
    }
    if !folder.is_dir() {
        return Err(format!(
            "The folder {} isn’t there right now.",
            folder.display()
        ));
    }
    swap_in(folder, LOCKED, bytes, 5)
        .map_err(|e| format!("{LOCKED} couldn’t be saved: {}", reason(&e)))
}

/// The locked files from every phone.
pub fn from_phones(folder: &Path) -> Result<Vec<Vec<u8>>, String> {
    let files = fs::read_dir(folder).map_err(|e| {
        format!(
            "What you typed on your phone couldn’t be read in {}: {}",
            folder.display(),
            reason(&e)
        )
    })?;
    let mut found = vec![];
    for file in files.flatten() {
        let name = file.file_name().to_string_lossy().into_owned();
        let is_one = name.starts_with(PHONE) && name.ends_with(".locked");
        if !is_one
            || !file
                .metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= PHONE_MOST)
        {
            continue;
        }
        let bytes = fs::read(file.path())
            .map_err(|e| format!("{name} couldn’t be read: {}", reason(&e)))?;
        if bytes.starts_with(MARK) {
            found.push(bytes);
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn finds_the_folder_of_the_app() {
        let dropbox = tempdir().unwrap();
        assert_eq!(folder(dropbox.path()), None);
        let put = |app: &str, name: &str, text: &str| {
            let dir = dropbox.path().join("Apps").join(app);
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join(name), text).unwrap();
            dir
        };
        put("Notes", "sync.json", "[1, 2]");
        put("Photos", "stores.json", "{\"stores\": {}}");
        put("Broken", "sync.json", "{\"stores\":");
        assert_eq!(folder(dropbox.path()), None);
        let ours = put("Money", "sync.json", "{\"version\": 1, \"stores\": {}}");
        assert_eq!(folder(dropbox.path()), Some(ours));
    }

    #[test]
    fn keeps_what_the_app_reads_next_to_the_master_file() {
        let dir = tempdir().unwrap();
        assert_eq!(read_part(dir.path()), Ok(None));
        write_part(dir.path(), "{}").unwrap();
        write_part(dir.path(), "{\"a\": 1}").unwrap();
        assert_eq!(read_part(dir.path()), Ok(Some("{\"a\": 1}".into())));
    }

    #[test]
    fn only_puts_locked_copies_in_the_folder() {
        let dir = tempdir().unwrap();
        let why = write_locked(dir.path(), b"{\"rows\": []}").unwrap_err();
        assert!(why.contains("isn’t locked"));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
        write_locked(dir.path(), b"FINLOCK1 and more").unwrap();
        assert_eq!(
            fs::read(dir.path().join(LOCKED)).unwrap(),
            b"FINLOCK1 and more"
        );
        let why = write_locked(&dir.path().join("off"), b"FINLOCK1").unwrap_err();
        assert!(why.contains("isn’t there right now"));
    }

    #[test]
    fn reads_only_the_locked_files_of_phones() {
        let dir = tempdir().unwrap();
        assert_eq!(from_phones(dir.path()), Ok(vec![]));
        let put = |name: &str, bytes: &[u8]| fs::write(dir.path().join(name), bytes).unwrap();
        put(LOCKED, b"FINLOCK1 of the tool");
        put("From a phone abc.locked", b"FINLOCK1 typed");
        put("From a phone abc.txt", b"FINLOCK1 other");
        put("From a phone def.locked", b"open");
        put("From a phone big.locked", &vec![b'x'; 1_000_001]);
        assert_eq!(
            from_phones(dir.path()),
            Ok(vec![b"FINLOCK1 typed".to_vec()])
        );
        assert!(from_phones(&dir.path().join("off")).is_err());
    }
}
