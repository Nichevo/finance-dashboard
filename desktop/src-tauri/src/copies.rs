//! The spreadsheet copies next to the master file, for when you want everything without the tool.
use std::{collections::BTreeMap, fs, io, path::Path, time::SystemTime};

use crate::files::{reason, swap_in};

const NAME: &str = "Finance spreadsheet";

/// A copy is called "Finance spreadsheet.xlsx", and one of another workbook "Finance spreadsheet (Investments).xlsx".
/// Either can have a number behind it. This gives the name without that number, or nothing for any other file. Nothing
/// else can be read or written as a copy.
fn whole_name(name: &str) -> Option<String> {
    let rest = name.strip_prefix(NAME)?.strip_suffix(".xlsx")?;
    let (title, number) = match rest.strip_prefix(" (") {
        Some(in_brackets) => {
            let (title, number) = in_brackets.split_once(')')?;
            let is_plain = |c: char| c.is_alphanumeric() || " _-".contains(c);
            if title.trim().is_empty() || !title.chars().all(is_plain) {
                return None;
            }
            (format!(" ({title})"), number)
        }
        None => (String::new(), rest),
    };
    let is_number = |n: &str| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit());
    (number.is_empty() || number.strip_prefix(' ').is_some_and(is_number))
        .then(|| format!("{NAME}{title}.xlsx"))
}

/// A list for the insurer is called "For the insurer 2026-12-26.xlsx", or has a number behind that. It isn't a copy of
/// everything, so it isn't among the newest ones.
fn is_for_insurer(name: &str) -> bool {
    let Some(rest) = name
        .strip_prefix("For the insurer ")
        .and_then(|r| r.strip_suffix(".xlsx"))
    else {
        return false;
    };
    let (day, number) = rest.split_once(' ').unwrap_or((rest, "1"));
    let is_day = day.len() == 10
        && day.bytes().enumerate().all(|(i, b)| match i {
            4 | 7 => b == b'-',
            _ => b.is_ascii_digit(),
        });
    is_day && !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit())
}

fn check(name: &str) -> Result<(), String> {
    if whole_name(name).is_some() || is_for_insurer(name) {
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

/// The one of each workbook that was saved last, by its name without a number.
pub fn newest(folder: &Path) -> io::Result<Vec<(String, Vec<u8>)>> {
    let mut last: BTreeMap<String, (Option<SystemTime>, fs::DirEntry)> = BTreeMap::new();
    for file in fs::read_dir(folder)?.flatten() {
        let Some(name) = file.file_name().to_str().and_then(whole_name) else {
            continue;
        };
        let saved = file.metadata().and_then(|m| m.modified()).ok();
        if last.get(&name).is_none_or(|(before, _)| *before < saved) {
            last.insert(name, (saved, file));
        }
    }
    last.into_iter()
        .map(|(name, (_, file))| Ok((name, fs::read(file.path())?)))
        .collect()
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
        for (good, whole) in [
            ("Finance spreadsheet.xlsx", "Finance spreadsheet.xlsx"),
            ("Finance spreadsheet 12.xlsx", "Finance spreadsheet.xlsx"),
            (
                "Finance spreadsheet (Māra - 2_b).xlsx",
                "Finance spreadsheet (Māra - 2_b).xlsx",
            ),
            (
                "Finance spreadsheet (Investments) 3.xlsx",
                "Finance spreadsheet (Investments).xlsx",
            ),
        ] {
            assert_eq!(whole_name(good).as_deref(), Some(whole));
        }
        for bad in [
            "Finance spreadsheet ().xlsx",
            "Finance spreadsheet ( ).xlsx",
            "Finance spreadsheet (a.xlsx",
            "Finance spreadsheet (a)b.xlsx",
            "Finance spreadsheet (a) (b).xlsx",
            "Finance spreadsheet (../a).xlsx",
            "Finance spreadsheet (a:b).xlsx",
            "Finance spreadsheet(a).xlsx",
            "Finance spreadsheet .xlsx",
            "Finance spreadsheet 2a.xlsx",
            "Finance spreadsheet/../x.xlsx",
            "Finance spreadsheet 2.xlsm",
            "Finance master.json",
            "",
        ] {
            assert_eq!(whole_name(bad), None, "{bad}");
            assert!(write(Path::new("."), bad, b"").is_err());
            assert!(read(Path::new("."), bad).is_err());
        }
    }

    #[test]
    fn saves_a_list_for_the_insurer_too() {
        let dir = tempdir().unwrap();
        for good in [
            "For the insurer 2026-12-26.xlsx",
            "For the insurer 2026-12-26 2.xlsx",
        ] {
            write(dir.path(), good, b"list").unwrap();
            assert_eq!(read(dir.path(), good), Ok(b"list".to_vec()));
            assert_eq!(whole_name(good), None);
        }
        assert!(newest(dir.path()).unwrap().is_empty());
        for bad in [
            "For the insurer.xlsx",
            "For the insurer 2026-12-26 .xlsx",
            "For the insurer 2026-12-26 2a.xlsx",
            "For the insurer 2026-1-26.xlsx",
            "For the insurer 2026/12/26.xlsx",
            "For the insurer ../../../x.xlsx",
            "For the insurer 2026-12-26.xlsm",
        ] {
            assert!(write(dir.path(), bad, b"").is_err(), "{bad}");
        }
    }

    #[test]
    fn says_why_when_the_folder_is_gone() {
        let dir = tempdir().unwrap();
        let e = write(&dir.path().join("gone"), "Finance spreadsheet.xlsx", b"x").unwrap_err();
        assert!(e.contains("couldn’t be saved"), "{e}");
    }
}
