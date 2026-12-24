//! The spreadsheet copies next to the master file, for when you want everything without the tool.
use std::{fs, io, path::Path};

use crate::files::{reason, swap_in};

/// "Finance spreadsheet.xlsx", or the same with a number. Nothing else can be read or written as a copy.
fn is_ours(name: &str) -> bool {
    name.strip_prefix("Finance spreadsheet")
        .and_then(|rest| rest.strip_suffix(".xlsx"))
        .is_some_and(|number| {
            number.is_empty()
                || number
                    .strip_prefix(' ')
                    .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        })
}

fn check(name: &str) -> Result<(), String> {
    if is_ours(name) {
        Ok(())
    } else {
        Err(format!("{name} isn’t the name of a spreadsheet copy."))
    }
}

/// The copy with this name. Empty when there is none.
pub fn read(folder: &Path, name: &str) -> Result<Vec<u8>, String> {
    check(name)?;
    match fs::read(folder.join(name)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        other => other.map_err(|e| format!("{name} couldn’t be read: {}", reason(&e))),
    }
}

/// The one that was saved last.
pub fn newest(folder: &Path) -> io::Result<Option<Vec<u8>>> {
    fs::read_dir(folder)?
        .flatten()
        .filter(|e| e.file_name().to_str().is_some_and(is_ours))
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
        .map(|e| fs::read(e.path()))
        .transpose()
}

/// Doesn't wait long for another program that has the file open, because this also happens while the window closes.
pub fn write(folder: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    check(name)?;
    swap_in(folder, name, bytes, 5).map_err(|e| format!("{name} couldn’t be saved: {}", reason(&e)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn saves_a_copy_and_reads_it_again() {
        let dir = tempdir().unwrap();
        let name = "Finance spreadsheet.xlsx";
        assert_eq!(read(dir.path(), name), Ok(vec![]));
        write(dir.path(), name, b"one").unwrap();
        write(dir.path(), name, b"two").unwrap();
        assert_eq!(read(dir.path(), name), Ok(b"two".to_vec()));
        let left: Vec<_> = fs::read_dir(dir.path()).unwrap().flatten().collect();
        assert_eq!(left.len(), 1);
    }

    #[test]
    fn takes_no_other_names() {
        for good in ["Finance spreadsheet.xlsx", "Finance spreadsheet 12.xlsx"] {
            assert!(is_ours(good), "{good}");
        }
        for bad in [
            "Finance spreadsheet .xlsx",
            "Finance spreadsheet 2a.xlsx",
            "Finance spreadsheet/../x.xlsx",
            "Finance spreadsheet 2.xlsm",
            "Finance master.json",
            "",
        ] {
            assert!(!is_ours(bad), "{bad}");
            assert!(write(Path::new("."), bad, b"").is_err());
            assert!(read(Path::new("."), bad).is_err());
        }
    }

    #[test]
    fn says_why_when_the_folder_is_gone() {
        let dir = tempdir().unwrap();
        let e = write(&dir.path().join("gone"), "Finance spreadsheet.xlsx", b"x").unwrap_err();
        assert!(e.contains("couldn’t be saved"), "{e}");
    }
}
