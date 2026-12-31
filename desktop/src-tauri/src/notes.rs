//! Notes about companies, in a folder next to the master file. Somebody else writes them into files there. The tool only
//! reads those, and puts one file of its own beside them: the list of the companies to write about.
use std::{fs, io, path::Path};

use serde::Serialize;

use crate::files::{reason, swap_in};

const FOLDER: &str = "Company notes";
const LIST: &str = "Companies to follow.json";
/// The files with notes have names that start with this.
const NEW: &str = "New notes ";
/// Far more than the notes of a month.
const MOST: u64 = 5_000_000;

#[derive(Debug, PartialEq, Serialize)]
pub struct NoteFile {
    pub name: String,
    pub text: String,
}

/// Oldest first, by the date in their names.
pub fn read(beside: &Path) -> Result<Vec<NoteFile>, String> {
    let files = match fs::read_dir(beside.join(FOLDER)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
        other => other.map_err(|e| reason(&e))?,
    };
    let mut found = vec![];
    for file in files.flatten() {
        let name = file.file_name().to_string_lossy().into_owned();
        let is_one = name.starts_with(NEW) && name.to_lowercase().ends_with(".json");
        if !is_one
            || !file
                .metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= MOST)
        {
            continue;
        }
        let bytes = fs::read(file.path()).map_err(|e| format!("{name}: {}", reason(&e)))?;
        let text = String::from_utf8_lossy(&bytes).into_owned();
        found.push(NoteFile { name, text });
    }
    found.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(found)
}

/// Leaves the list alone when it says the same already, so that Dropbox has nothing to do.
pub fn write_list(beside: &Path, text: &str) -> Result<(), String> {
    let folder = beside.join(FOLDER);
    if fs::read(folder.join(LIST)).is_ok_and(|was| was == text.as_bytes()) {
        return Ok(());
    }
    // Only this folder is made. One that is gone with everything in it is no place to start again.
    let made = match fs::create_dir(&folder) {
        Err(e) if e.kind() != io::ErrorKind::AlreadyExists => Err(e),
        _ => Ok(()),
    };
    made.and_then(|()| swap_in(&folder, LIST, text.as_bytes(), 5))
        .map_err(|e| format!("{LIST} couldn’t be saved: {}", reason(&e)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn reads_only_the_files_with_new_notes() {
        let dir = tempdir().unwrap();
        assert_eq!(read(dir.path()), Ok(vec![]));
        write_list(dir.path(), "{}").unwrap();
        let put = |name: &str, bytes: &[u8]| {
            fs::write(dir.path().join(FOLDER).join(name), bytes).unwrap();
        };
        put("New notes 2027-02-03.json", b"second");
        put("New notes 2027-01-03.json", b"first");
        put("New notes 2027-01-03.txt", b"other");
        put("Old.json", b"other");
        let found = read(dir.path()).unwrap();
        let all: Vec<_> = found.iter().map(|f| f.text.as_str()).collect();
        assert_eq!(all, ["first", "second"]);
    }

    #[test]
    fn puts_the_list_in_a_folder_of_its_own() {
        let dir = tempdir().unwrap();
        let list = dir.path().join(FOLDER).join(LIST);
        write_list(dir.path(), "one").unwrap();
        write_list(dir.path(), "two").unwrap();
        assert_eq!(fs::read_to_string(list).unwrap(), "two");
        assert!(write_list(&dir.path().join("off"), "three").is_err());
        assert!(!dir.path().join("off").exists());
    }
}
