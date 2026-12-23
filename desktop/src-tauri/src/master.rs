//! The master file: one JSON file, usually in Dropbox, with its backups in a folder next to it.
//!
//! A save never leaves half a file behind, and never replaces a version the tool hasn't seen. The screens hold
//! the stamp of the version they opened, and a save only goes ahead while that version is still the one there.
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    thread::sleep,
    time::Duration,
};

use chrono::{NaiveDate, NaiveDateTime};
use serde::Serialize;

use crate::files::reason;

const FILE: &str = "Finance master.json";
const STEM: &str = "Finance master";
const BACKUPS: &str = "backups";
/// Dropbox leaves files with names like this one alone.
const HALF_WRITTEN: &str = "~Finance master.tmp";
/// This many daily backups are kept, and after that the first one of each month.
const DAILY: usize = 30;

/// What a save answers when the file isn't the version that was opened. `tauri.ts` looks for this text.
pub const CHANGED: &str = "changed-elsewhere";

#[derive(Debug, PartialEq, Serialize)]
pub struct SavedBook {
    pub text: String,
    pub stamp: String,
}

/// Different whenever the file is. FNV-1a, with the length in front.
fn stamp_of(bytes: &[u8]) -> String {
    let hash = bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ u64::from(*b)).wrapping_mul(0x0100_0000_01b3)
    });
    format!("{}-{hash:016x}", bytes.len())
}

/// What is in the file now, or nothing when the folder doesn't have one yet.
fn current(folder: &Path) -> Result<Option<Vec<u8>>, String> {
    if !folder.is_dir() {
        return Err(format!(
            "The folder {} isn’t there right now.",
            folder.display()
        ));
    }
    match fs::read(folder.join(FILE)) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{FILE} couldn’t be read: {}", reason(&e))),
    }
}

pub fn read(folder: &Path) -> Result<Option<SavedBook>, String> {
    let Some(bytes) = current(folder)? else {
        return Ok(None);
    };
    let stamp = stamp_of(&bytes);
    let text = String::from_utf8(bytes).map_err(|_| {
        format!("{FILE} is damaged. The backups folder next to it has earlier versions.")
    })?;
    Ok(Some(SavedBook { text, stamp }))
}

pub fn stamp(folder: &Path) -> Result<Option<String>, String> {
    Ok(current(folder)?.map(|bytes| stamp_of(&bytes)))
}

/// Saves the file and answers its new stamp. `was` is the stamp of the version this one replaces: empty when
/// there was no file, or nothing to replace whatever is there.
pub fn write(
    folder: &Path,
    text: &str,
    was: Option<&str>,
    now: NaiveDateTime,
) -> Result<String, String> {
    let there = current(folder)?;
    let its_stamp = there.as_deref().map(stamp_of).unwrap_or_default();
    if was.is_some_and(|was| was != its_stamp) {
        return Err(CHANGED.into());
    }
    let stamp = stamp_of(text.as_bytes());
    if stamp == its_stamp {
        return Ok(stamp);
    }
    if let Some(bytes) = there {
        if was.is_none() {
            back_up(folder, &format!("{STEM} {} replaced.json", at(now)), &bytes)?;
        }
        let daily = format!("{STEM} {}.json", now.date());
        if !folder.join(BACKUPS).join(&daily).exists() {
            back_up(folder, &daily, &bytes)?;
            prune(&folder.join(BACKUPS));
        }
    }
    swap_in(folder, text.as_bytes())
        .map_err(|e| format!("{FILE} couldn’t be saved: {}", reason(&e)))?;
    Ok(stamp)
}

/// Keeps a version that was given up, next to the backups.
pub fn set_aside(folder: &Path, text: &str, now: NaiveDateTime) -> Result<(), String> {
    back_up(
        folder,
        &format!("{STEM} {} not used.json", at(now)),
        text.as_bytes(),
    )
}

fn at(now: NaiveDateTime) -> String {
    now.format("%Y-%m-%d %H.%M.%S").to_string()
}

fn back_up(folder: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let backups = folder.join(BACKUPS);
    fs::create_dir_all(&backups)
        .and_then(|()| fs::write(backups.join(name), bytes))
        .map_err(|e| {
            format!(
                "The backup couldn’t be made, so nothing was saved: {}",
                reason(&e)
            )
        })
}

/// Writes next to the file first and then renames, so that there is always one whole file. Dropbox and virus
/// scanners hold a file for a moment after it changes, so the rename is tried for two seconds.
fn swap_in(folder: &Path, bytes: &[u8]) -> io::Result<()> {
    let half = folder.join(HALF_WRITTEN);
    let mut tries = 0;
    let done = io::Write::write_all(&mut fs::File::create(&half)?, bytes)
        .and_then(|()| fs::File::options().write(true).open(&half)?.sync_all())
        .and_then(|()| {
            loop {
                match fs::rename(&half, folder.join(FILE)) {
                    Err(_) if tries < 20 => {
                        tries += 1;
                        sleep(Duration::from_millis(100));
                    }
                    result => return result,
                }
            }
        });
    if done.is_err() {
        let _ = fs::remove_file(&half);
    }
    done
}

/// The day a daily backup is from. Any other file in the folder isn't one, and is left alone.
fn day_of(path: &Path) -> Option<NaiveDate> {
    let day = path
        .file_name()?
        .to_str()?
        .strip_prefix(STEM)?
        .strip_prefix(' ')?
        .strip_suffix(".json")?;
    // The date has to be written in full, because the parser also takes 2026-1-2.
    (day.len() == 10).then(|| day.parse().ok()).flatten()
}

/// Removes daily backups that are old, apart from the first one of each month.
fn prune(backups: &Path) {
    let Ok(entries) = fs::read_dir(backups) else {
        return;
    };
    let mut daily: Vec<(NaiveDate, PathBuf)> = entries
        .flatten()
        .filter_map(|e| Some((day_of(&e.path())?, e.path())))
        .collect();
    daily.sort();
    let mut months = HashSet::new();
    let old = daily.len().saturating_sub(DAILY);
    for (n, (day, path)) in daily.iter().enumerate() {
        let first = months.insert(day.format("%Y-%m").to_string());
        if n < old && !first {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn time(s: &str) -> NaiveDateTime {
        s.parse().unwrap()
    }

    fn names(folder: &Path) -> Vec<String> {
        let mut all: Vec<_> = fs::read_dir(folder)
            .map(|d| {
                d.flatten()
                    .map(|e| e.file_name().into_string().unwrap())
                    .collect()
            })
            .unwrap_or_default();
        all.sort();
        all
    }

    #[test]
    fn a_new_folder_has_no_master_file_and_a_missing_one_is_an_error() {
        let dir = tempdir().unwrap();
        assert_eq!(read(dir.path()), Ok(None));
        assert_eq!(stamp(dir.path()), Ok(None));
        assert!(
            read(&dir.path().join("gone"))
                .unwrap_err()
                .contains("isn’t there right now")
        );
    }

    #[test]
    fn saves_and_opens_again() {
        let dir = tempdir().unwrap();
        let first = write(dir.path(), "one", Some(""), time("2026-12-01T09:00:00")).unwrap();
        assert_eq!(
            read(dir.path()),
            Ok(Some(SavedBook {
                text: "one".into(),
                stamp: first.clone()
            }))
        );
        let second = write(dir.path(), "two", Some(&first), time("2026-12-01T09:01:00")).unwrap();
        assert_ne!(first, second);
        assert_eq!(stamp(dir.path()), Ok(Some(second)));
        assert_eq!(names(dir.path()), ["Finance master.json", "backups"]);
    }

    #[test]
    fn never_replaces_a_version_it_has_not_seen() {
        let dir = tempdir().unwrap();
        let now = time("2026-12-01T09:00:00");
        let mine = write(dir.path(), "mine", Some(""), now).unwrap();
        fs::write(dir.path().join(FILE), "theirs").unwrap();
        assert_eq!(
            write(dir.path(), "mine again", Some(&mine), now),
            Err(CHANGED.into())
        );
        assert_eq!(
            write(dir.path(), "a new one", Some(""), now),
            Err(CHANGED.into())
        );
        assert_eq!(names(dir.path()), ["Finance master.json"]);
        assert_eq!(read(dir.path()).unwrap().unwrap().text, "theirs");
        // Unless you say so. Then the other version is kept.
        write(dir.path(), "mine again", None, now).unwrap();
        assert_eq!(read(dir.path()).unwrap().unwrap().text, "mine again");
        let kept = dir
            .path()
            .join(BACKUPS)
            .join("Finance master 2026-12-01 09.00.00 replaced.json");
        assert_eq!(fs::read_to_string(kept).unwrap(), "theirs");
    }

    #[test]
    fn keeps_the_version_that_each_day_started_with() {
        let dir = tempdir().unwrap();
        let mut last = write(dir.path(), "a", Some(""), time("2026-12-01T09:00:00")).unwrap();
        for (text, when) in [
            ("b", "2026-12-02T08:00:00"),
            ("c", "2026-12-02T20:00:00"),
            ("d", "2026-12-05T07:00:00"),
        ] {
            last = write(dir.path(), text, Some(&last), time(when)).unwrap();
        }
        let backups = dir.path().join(BACKUPS);
        assert_eq!(
            names(&backups),
            [
                "Finance master 2026-12-02.json",
                "Finance master 2026-12-05.json"
            ]
        );
        assert_eq!(
            fs::read_to_string(backups.join("Finance master 2026-12-02.json")).unwrap(),
            "a"
        );
        assert_eq!(
            fs::read_to_string(backups.join("Finance master 2026-12-05.json")).unwrap(),
            "c"
        );
    }

    #[test]
    fn saving_the_same_thing_again_changes_nothing() {
        let dir = tempdir().unwrap();
        let first = write(dir.path(), "same", Some(""), time("2026-12-01T09:00:00")).unwrap();
        assert_eq!(
            write(
                dir.path(),
                "same",
                Some(&first),
                time("2026-12-02T09:00:00")
            ),
            Ok(first)
        );
        assert_eq!(names(dir.path()), ["Finance master.json"]);
    }

    #[test]
    fn clears_out_old_daily_backups_only() {
        let dir = tempdir().unwrap();
        let first: NaiveDate = "2026-09-10".parse().unwrap();
        for day in first.iter_days().take(60) {
            fs::write(dir.path().join(format!("{STEM} {day}.json")), "").unwrap();
        }
        for other in [
            "Finance master 2026-09-11 10.00.00 replaced.json",
            "Finance master 2026-9-12.json",
            "notes.txt",
        ] {
            fs::write(dir.path().join(other), "").unwrap();
        }
        prune(dir.path());
        let left = names(dir.path());
        // The newest 30, the first of September and October, and the three that aren't daily backups.
        assert_eq!(left.len(), 30 + 2 + 3);
        assert!(left.contains(&"Finance master 2026-09-10.json".into()));
        assert!(left.contains(&"Finance master 2026-10-01.json".into()));
        assert!(!left.contains(&"Finance master 2026-10-02.json".into()));
        assert!(left.contains(&"Finance master 2026-11-08.json".into()));
    }

    #[test]
    fn keeps_a_version_that_was_given_up() {
        let dir = tempdir().unwrap();
        set_aside(dir.path(), "not this one", time("2026-12-01T09:05:07")).unwrap();
        let kept = dir
            .path()
            .join(BACKUPS)
            .join("Finance master 2026-12-01 09.05.07 not used.json");
        assert_eq!(fs::read_to_string(kept).unwrap(), "not this one");
    }

    #[test]
    fn says_so_when_the_file_is_not_text() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(FILE), [0xff, 0xfe, 0x00]).unwrap();
        assert!(read(dir.path()).unwrap_err().contains("backups folder"));
    }
}
