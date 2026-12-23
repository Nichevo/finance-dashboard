//! Finding statement files and spreadsheets, and reading them, which never changes one. And the one way to save.
use std::{
    collections::VecDeque,
    fs::{self, DirEntry, Metadata},
    io,
    path::{Path, PathBuf},
    thread::sleep,
    time::{Duration, Instant, UNIX_EPOCH},
};

use serde::Serialize;

/// Anything bigger than this isn't a statement or a copy of the sheet.
const TOO_BIG: u64 = 100 * 1024 * 1024;
/// Statements may be sorted into folders by bank and year.
const STATEMENT_LEVELS: usize = 2;
/// How far down the search for statement folders goes.
const SEARCH_LEVELS: usize = 6;
const MOST_FOLDERS: usize = 8;
const MOST_SPREADSHEETS: usize = 20;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    /// When it was last changed, in milliseconds since 1970.
    pub modified: u64,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct FoundFolder {
    pub path: String,
    pub files: usize,
    pub newest: u64,
}

/// An error in words that help.
pub fn reason(e: &io::Error) -> String {
    // Windows has two of these: for a file that another program holds, and for one it has locked a part of.
    if cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33)) {
        return "it is open in another program.".into();
    }
    match e.kind() {
        io::ErrorKind::NotFound => "it isn’t there any more.".into(),
        io::ErrorKind::PermissionDenied => {
            "Windows doesn’t allow it. It may be open in another program.".into()
        }
        io::ErrorKind::StorageFull => "the disk is full.".into(),
        _ => format!("{e}."),
    }
}

/// Writes next to the file first and then renames, so that there is always one whole file. Dropbox and virus
/// scanners hold a file for a moment after it changes, so the rename is tried this many times, 0.1 s apart.
pub fn swap_in(folder: &Path, name: &str, bytes: &[u8], tries: u32) -> io::Result<()> {
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    // Dropbox leaves files with names like this one alone.
    let half = folder.join(format!("~{stem}.tmp"));
    let mut left = tries;
    let done = io::Write::write_all(&mut fs::File::create(&half)?, bytes)
        .and_then(|()| fs::File::options().write(true).open(&half)?.sync_all())
        .and_then(|()| {
            loop {
                left = left.saturating_sub(1);
                match fs::rename(&half, folder.join(name)) {
                    Err(_) if left > 0 => sleep(Duration::from_millis(100)),
                    result => return result,
                }
            }
        });
    if done.is_err() {
        let _ = fs::remove_file(&half);
    }
    done
}

fn modified(m: &Metadata) -> u64 {
    m.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

pub fn info(path: &Path) -> io::Result<FileInfo> {
    Ok(FileInfo {
        path: path.to_string_lossy().into_owned(),
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        modified: modified(&fs::metadata(path)?),
    })
}

fn is_one_of(name: &str, kinds: &[&str]) -> bool {
    // Office and LibreOffice keep small files with these names next to a file that is open.
    let name = name.to_lowercase();
    !name.starts_with("~$") && !name.starts_with('.') && kinds.iter().any(|k| name.ends_with(k))
}

/// The names that the bank's and Wise's downloads have.
fn is_statement_name(name: &str) -> bool {
    let name = name.to_lowercase();
    if name.ends_with(".zip") {
        return name.starts_with("statement_");
    }
    let Some(name) = name.strip_suffix(".csv") else {
        return false;
    };
    name.starts_with("statement_")
        || name.starts_with("transaction-history")
        || name
            .strip_prefix("export")
            .is_some_and(|n| n.len() >= 14 && n[..14].bytes().all(|b| b.is_ascii_digit()))
}

/// Folders that nobody keeps statements in, and that can be very big.
fn is_worth_a_look(name: &str) -> bool {
    !name.starts_with(['.', '$'])
        && !matches!(
            name,
            "node_modules" | "target" | "AppData" | "Windows" | "backups"
        )
}

/// What is in a folder: its files, and the folders that are worth a look.
fn list(folder: &Path) -> io::Result<(Vec<DirEntry>, Vec<PathBuf>)> {
    let mut files = Vec::new();
    let mut folders = Vec::new();
    for e in fs::read_dir(folder)?.flatten() {
        match e.file_type() {
            Ok(t) if t.is_dir() && is_worth_a_look(&e.file_name().to_string_lossy()) => {
                folders.push(e.path())
            }
            Ok(t) if t.is_file() => files.push(e),
            _ => {}
        }
    }
    Ok((files, folders))
}

/// The folders with files that look like statements, the one used last first. It stops looking at `until`.
pub fn find_statement_folders(under: &Path, until: Instant) -> Vec<FoundFolder> {
    let mut found = Vec::new();
    let mut queue = VecDeque::from([(under.to_path_buf(), 0)]);
    while let Some((folder, level)) = queue.pop_front() {
        if Instant::now() > until {
            break;
        }
        let Ok((files, folders)) = list(&folder) else {
            continue;
        };
        let ours: Vec<u64> = files
            .iter()
            .filter(|e| is_statement_name(&e.file_name().to_string_lossy()))
            .filter_map(|e| e.metadata().ok())
            .map(|m| modified(&m))
            .collect();
        if let Some(&newest) = ours.iter().max() {
            found.push(FoundFolder {
                path: folder.to_string_lossy().into_owned(),
                files: ours.len(),
                newest,
            });
        }
        if level < SEARCH_LEVELS {
            queue.extend(folders.into_iter().map(|f| (f, level + 1)));
        }
    }
    found.sort_by_key(|f| std::cmp::Reverse(f.newest));
    found.truncate(MOST_FOLDERS);
    found
}

/// Every file in this folder that could be a statement, oldest first.
pub fn statement_files(folder: &Path) -> Result<Vec<FileInfo>, String> {
    if !folder.is_dir() {
        return Err(format!(
            "The folder {} isn’t there right now.",
            folder.display()
        ));
    }
    let mut found = Vec::new();
    let mut folders = vec![folder.to_path_buf()];
    for _ in 0..=STATEMENT_LEVELS {
        for f in std::mem::take(&mut folders) {
            let (files, inside) = list(&f).map_err(|e| {
                format!(
                    "The folder {} couldn’t be opened: {}",
                    f.display(),
                    reason(&e)
                )
            })?;
            found.extend(
                files
                    .iter()
                    .filter(|e| is_one_of(&e.file_name().to_string_lossy(), &[".csv", ".zip"]))
                    .filter_map(|e| info(&e.path()).ok()),
            );
            folders.extend(inside);
        }
    }
    found.sort_by(|a, b| (a.modified, &a.name).cmp(&(b.modified, &b.name)));
    Ok(found)
}

/// The spreadsheets in these folders, newest first.
pub fn spreadsheets(folders: &[PathBuf]) -> Vec<FileInfo> {
    let mut found: Vec<FileInfo> = folders
        .iter()
        .filter_map(|f| list(f).ok())
        .flat_map(|(files, _)| files)
        .filter(|e| is_one_of(&e.file_name().to_string_lossy(), &[".xlsx"]))
        .filter_map(|e| info(&e.path()).ok())
        .collect();
    found.sort_by_key(|f| std::cmp::Reverse(f.modified));
    found.dedup_by(|a, b| a.path == b.path);
    found.truncate(MOST_SPREADSHEETS);
    found
}

pub fn read(path: &Path) -> Result<Vec<u8>, String> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let trouble = |e: io::Error| format!("{name} couldn’t be read: {}", reason(&e));
    if fs::metadata(path).map_err(trouble)?.len() > TOO_BIG {
        return Err(format!(
            "{name} is too big to be a statement or a copy of your sheet."
        ));
    }
    fs::read(path).map_err(trouble)
}

/// Where the Dropbox folder is. Dropbox says so in a small file of its own, `info.json`.
pub fn dropbox_folder(info_json: &str) -> Option<PathBuf> {
    let info: serde_json::Value = serde_json::from_str(info_json).ok()?;
    ["personal", "business"]
        .iter()
        .find_map(|account| info[account]["path"].as_str())
        .map(PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};
    use tempfile::tempdir;

    /// Makes a file that was last changed so many days ago.
    fn put(folder: &Path, name: &str, days_ago: u64) {
        let path = folder.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let f = fs::File::create(path).unwrap();
        f.set_modified(SystemTime::now() - Duration::from_secs(days_ago * 86_400))
            .unwrap();
    }

    fn soon() -> Instant {
        Instant::now() + Duration::from_secs(5)
    }

    fn names(files: &[FileInfo]) -> Vec<&str> {
        files.iter().map(|f| f.name.as_str()).collect()
    }

    #[test]
    fn knows_the_names_of_downloads() {
        for yes in [
            "Export20261202091244.csv",
            "export20261202091244 (1).csv",
            "statement_2026-11-01_2026-11-30_csv.zip",
            "statement_1_NZD_x.csv",
            "transaction-history.csv",
        ] {
            assert!(is_statement_name(yes), "{yes}");
        }
        for no in [
            "Export.csv",
            "Export2026.csv",
            "exportación.csv",
            "holiday.zip",
            "statement_1.pdf",
            "budget.csv",
            ".csv",
        ] {
            assert!(!is_statement_name(no), "{no}");
        }
    }

    #[test]
    fn finds_the_folders_with_statements() {
        let dir = tempdir().unwrap();
        put(dir.path(), "Money/Bank/Export20261101091244.csv", 40);
        put(dir.path(), "Money/Bank/Export20261202091244.csv", 9);
        put(
            dir.path(),
            "Money/Wise/statement_2026-11-01_2026-11-30_csv.zip",
            3,
        );
        put(dir.path(), "Photos/holiday.zip", 1);
        put(dir.path(), ".cache/Export20261202091244.csv", 1);
        put(dir.path(), "Code/node_modules/Export20261202091244.csv", 1);
        let found = find_statement_folders(dir.path(), soon());
        assert_eq!(found.iter().map(|f| f.files).collect::<Vec<_>>(), [1, 2]);
        assert!(found[0].path.ends_with("Wise") && found[1].path.ends_with("Bank"));
        assert!(found[0].newest > found[1].newest && found[1].newest > 0);
        // Out of time, it gives what it has.
        assert!(
            find_statement_folders(dir.path(), Instant::now() - Duration::from_secs(1)).is_empty()
        );
    }

    #[test]
    fn lists_what_could_be_a_statement_oldest_first() {
        let dir = tempdir().unwrap();
        put(dir.path(), "b.CSV", 2);
        put(dir.path(), "2026/a.zip", 5);
        put(dir.path(), "2026/Dec/c.csv", 1);
        put(dir.path(), "2026/Dec/late/d.csv", 1);
        put(dir.path(), "notes.txt", 1);
        put(dir.path(), "~$b.csv", 1);
        assert_eq!(
            names(&statement_files(dir.path()).unwrap()),
            ["a.zip", "b.CSV", "c.csv"]
        );
        assert!(
            statement_files(&dir.path().join("gone"))
                .unwrap_err()
                .contains("isn’t there right now")
        );
    }

    #[test]
    fn lists_spreadsheets_newest_first_and_once() {
        let dir = tempdir().unwrap();
        put(dir.path(), "Finance.xlsx", 3);
        put(dir.path(), "Finance (1).xlsx", 1);
        put(dir.path(), "~$Finance.xlsx", 0);
        put(dir.path(), "inside/other.xlsx", 0);
        let folder = dir.path().to_path_buf();
        assert_eq!(
            names(&spreadsheets(&[
                folder.clone(),
                dir.path().join("gone"),
                folder
            ])),
            ["Finance (1).xlsx", "Finance.xlsx"]
        );
    }

    #[test]
    fn says_which_file_is_gone() {
        let dir = tempdir().unwrap();
        put(dir.path(), "a.csv", 1);
        assert_eq!(read(&dir.path().join("a.csv")), Ok(vec![]));
        assert_eq!(
            read(&dir.path().join("b.csv")),
            Err("b.csv couldn’t be read: it isn’t there any more.".into())
        );
    }

    #[test]
    fn reads_where_dropbox_is() {
        let info = r#"{"personal": {"path": "D:\\Dropbox", "host": 1, "is_team": false}}"#;
        assert_eq!(dropbox_folder(info), Some(PathBuf::from("D:\\Dropbox")));
        assert_eq!(
            dropbox_folder(r#"{"business": {"path": "/work"}}"#),
            Some(PathBuf::from("/work"))
        );
        assert_eq!(dropbox_folder("{}"), None);
        assert_eq!(dropbox_folder("not json"), None);
    }
}
