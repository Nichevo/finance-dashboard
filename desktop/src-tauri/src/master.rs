//! The master file: one JSON file, usually in Dropbox, with its backups in a folder next to it.
//!
//! A save never leaves half a file behind, and never replaces a version the tool hasn't seen. The screens hold
//! the stamp of the version they opened, and a save only goes ahead while that version is still the one there.
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    time::SystemTime,
};

use chrono::{NaiveDate, NaiveDateTime};
use serde::{Serialize, de::IgnoredAny};

use crate::files::{reason, swap_in};

const FILE: &str = "Finance master.json";
const STEM: &str = "Finance master";
const BACKUPS: &str = "backups";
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

/// The file as it is, and when it last changed. Only when nothing is missing from it.
pub fn whole(folder: &Path) -> Result<(Vec<u8>, SystemTime), String> {
    let bytes = current(folder)?
        .ok_or_else(|| format!("There is no master file in {}.", folder.display()))?;
    serde_json::from_slice::<IgnoredAny>(&bytes).map_err(|_| format!("{FILE} is damaged."))?;
    let changed = fs::metadata(folder.join(FILE))
        .and_then(|m| m.modified())
        .map_err(|e| format!("{FILE} couldn’t be read: {}", reason(&e)))?;
    Ok((bytes, changed))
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
        let daily = daily(now.date());
        if was.is_none() {
            // It may well be damaged, so it doesn't become the backup of the day.
            back_up(folder, &format!("{STEM} {} replaced.json", at(now)), &bytes)?;
        } else if !folder.join(BACKUPS).join(&daily).exists() {
            back_up(folder, &daily, &bytes)?;
            prune(&folder.join(BACKUPS));
        }
    }
    swap_in(folder, FILE, text.as_bytes(), 20)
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

pub fn daily(day: NaiveDate) -> String {
    format!("{STEM} {day}.json")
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

/// The daily backups in a folder, oldest first.
pub fn days(backups: &Path) -> io::Result<Vec<(NaiveDate, PathBuf)>> {
    let mut daily: Vec<_> = fs::read_dir(backups)?
        .flatten()
        .filter_map(|e| Some((day_of(&e.path())?, e.path())))
        .collect();
    daily.sort();
    Ok(daily)
}

/// Removes daily backups that are old, apart from the first one of each month.
pub fn prune(backups: &Path) {
    let daily = days(backups).unwrap_or_default();
    let mut months = HashSet::new();
    let old = daily.len().saturating_sub(DAILY);
    for (n, (day, path)) in daily.iter().enumerate() {
        let first = months.insert(day.format("%Y-%m").to_string());
        if n < old && !first {
            let _ = fs::remove_file(path);
        }
    }
}

/// An earlier version of the master file.
#[derive(Debug, PartialEq, Serialize)]
pub struct Backup {
    pub name: String,
    pub bytes: u64,
}

/// The folder next to the master file that has its backups.
pub fn backups_of(folder: &Path) -> PathBuf {
    folder.join(BACKUPS)
}

/// The earlier versions in a folder with backups, by name.
pub fn backups(place: &Path) -> Result<Vec<Backup>, String> {
    let entries = match fs::read_dir(place) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        other => other.map_err(|e| format!("The backups couldn’t be read: {}", reason(&e)))?,
    };
    let mut found: Vec<_> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let is_one = name
                .strip_prefix(STEM)
                .is_some_and(|rest| rest.starts_with(' ') && rest.ends_with(".json"));
            let about = e.metadata().ok()?;
            (is_one && about.is_file()).then_some(Backup {
                name,
                bytes: about.len(),
            })
        })
        .collect();
    found.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(found)
}

/// One of the versions that `backups` lists, and nothing else.
pub fn read_backup(place: &Path, name: &str) -> Result<String, String> {
    if !backups(place)?.iter().any(|b| b.name == name) {
        return Err(format!("{name} isn’t there any more."));
    }
    fs::read_to_string(place.join(name))
        .map_err(|e| format!("{name} couldn’t be read: {}", reason(&e)))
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

    #[test]
    fn a_damaged_file_that_is_replaced_never_becomes_the_backup_of_the_day() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(FILE), "{\"rows\": [").unwrap();
        write(dir.path(), "good", None, time("2026-12-01T09:00:00")).unwrap();
        assert_eq!(
            names(&dir.path().join(BACKUPS)),
            ["Finance master 2026-12-01 09.00.00 replaced.json"]
        );
    }

    #[test]
    fn lists_and_reads_earlier_versions_and_nothing_else() {
        let dir = tempdir().unwrap();
        let place = backups_of(dir.path());
        assert_eq!(backups(&place), Ok(vec![]));
        fs::create_dir(&place).unwrap();
        for name in [
            "Finance master 2026-12-02.json",
            "Finance master 2026-12-01.json",
            "notes.json",
        ] {
            fs::write(place.join(name), "abc").unwrap();
        }
        fs::write(dir.path().join(FILE), "now").unwrap();
        let found: Vec<_> = backups(&place)
            .unwrap()
            .into_iter()
            .map(|b| (b.name, b.bytes))
            .collect();
        assert_eq!(
            found,
            [
                ("Finance master 2026-12-01.json".into(), 3),
                ("Finance master 2026-12-02.json".into(), 3)
            ]
        );
        assert_eq!(
            read_backup(&place, "Finance master 2026-12-01.json"),
            Ok("abc".into())
        );
        for other in [
            "notes.json",
            "../Finance master.json",
            "Finance master 2026-12-03.json",
        ] {
            assert!(read_backup(&place, other).is_err());
        }
    }
}
