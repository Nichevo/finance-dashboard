//! What couldn't be saved when the tool closed. It stays on this PC, so that it is there even when the folder of the
//! master file isn't, and the tool offers it the next time that it opens.
use std::{
    fs, io,
    path::{Path, PathBuf},
};

use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};

use crate::files::{reason, swap_in};

const STEM: &str = "Unsaved ";

#[derive(Debug, Deserialize, PartialEq, Serialize)]
pub struct Unsaved {
    /// The name of its file, which is filled in when it is read.
    #[serde(default)]
    pub name: String,
    /// The folder of the master file that it belongs to.
    pub folder: String,
    /// When it was kept, in milliseconds.
    pub at: i64,
    pub text: String,
}

/// Each one has a file of its own, so that one that still waits for a choice is never replaced.
pub fn keep(place: &Path, what: &Unsaved, now: NaiveDateTime) -> Result<String, String> {
    let name = format!("{STEM}{}.json", now.format("%Y-%m-%d %H.%M.%S%.3f"));
    serde_json::to_vec(what)
        .map_err(io::Error::from)
        .and_then(|bytes| {
            fs::create_dir_all(place)?;
            swap_in(place, &name, &bytes, 5)
        })
        .map_err(|e| format!("Your last changes couldn’t be kept: {}", reason(&e)))?;
    Ok(name)
}

fn all(place: &Path) -> Vec<(String, PathBuf)> {
    let mut found: Vec<_> = fs::read_dir(place)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| Some((e.file_name().into_string().ok()?, e.path())))
        .filter(|(name, _)| name.starts_with(STEM) && name.ends_with(".json"))
        .collect();
    found.sort();
    found
}

/// The newest one of this folder that can be read.
pub fn newest(place: &Path, folder: &str) -> Option<Unsaved> {
    all(place).into_iter().rev().find_map(|(name, path)| {
        let one: Unsaved = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
        (one.folder == folder).then_some(Unsaved { name, ..one })
    })
}

pub fn remove(place: &Path, name: &str) -> Result<(), String> {
    match all(place).into_iter().find(|(there, _)| there == name) {
        None => Ok(()),
        Some((_, path)) => {
            fs::remove_file(path).map_err(|e| format!("{name} couldn’t be removed: {}", reason(&e)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn one(folder: &str, text: &str) -> Unsaved {
        Unsaved {
            name: String::new(),
            folder: folder.into(),
            at: 1_800_000_000_000,
            text: text.into(),
        }
    }

    fn time(s: &str) -> NaiveDateTime {
        s.parse().unwrap()
    }

    #[test]
    fn keeps_each_one_until_it_is_removed() {
        let dir = tempdir().unwrap();
        let place = dir.path().join("not made yet");
        assert_eq!(newest(&place, "/money"), None);
        let first = keep(&place, &one("/money", "a"), time("2026-12-28T10:00:00")).unwrap();
        let second = keep(&place, &one("/money", "b"), time("2026-12-28T10:00:00.5")).unwrap();
        assert_eq!(newest(&place, "/money").unwrap().text, "b");
        remove(&place, &second).unwrap();
        let left = newest(&place, "/money").unwrap();
        assert_eq!((left.text.as_str(), &left.name), ("a", &first));
        remove(&place, &first).unwrap();
        remove(&place, &first).unwrap();
        assert_eq!(newest(&place, "/money"), None);
    }

    #[test]
    fn only_offers_what_belongs_to_the_folder_and_can_be_read() {
        let dir = tempdir().unwrap();
        keep(dir.path(), &one("/money", "a"), time("2026-12-28T10:00:00")).unwrap();
        keep(dir.path(), &one("/other", "b"), time("2026-12-28T11:00:00")).unwrap();
        fs::write(dir.path().join("Unsaved 2026-12-28 12.00.00.000.json"), "{").unwrap();
        assert_eq!(newest(dir.path(), "/money").unwrap().text, "a");
    }

    #[test]
    fn never_removes_another_file() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("notes.txt"), "").unwrap();
        remove(dir.path(), "notes.txt").unwrap();
        remove(dir.path(), "../notes.txt").unwrap();
        assert!(dir.path().join("notes.txt").exists());
    }
}
