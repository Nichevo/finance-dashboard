//! A spare backup in another place, such as a NAS: the master file as it was at the end of each day, the newest
//! spreadsheet copy of each workbook, and what the app reads.
use std::{fs, path::Path, time::SystemTime};

use chrono::{DateTime, Local, NaiveDate};
use serde::Serialize;

use crate::{
    copies,
    files::{reason, swap_in},
    for_app, master,
};

#[derive(Debug, PartialEq, Serialize)]
pub struct Kept {
    /// The day of the newest one, which is when the master file last changed.
    pub day: String,
    /// How many days there are now.
    pub days: usize,
}

/// Neither folder may be inside the other one. Something that happens to one of them could then happen to both.
fn check(folder: &Path, spare: &Path) -> Result<(), String> {
    if !spare.is_dir() {
        return Err(format!(
            "The folder {} isn’t there right now.",
            spare.display()
        ));
    }
    let whole = |p: &Path| fs::canonicalize(p).unwrap_or_else(|_| p.into());
    let (folder, spare) = (whole(folder), whole(spare));
    if spare.starts_with(&folder) || folder.starts_with(&spare) {
        return Err("Choose a folder in another place than your master file.".into());
    }
    Ok(())
}

/// Copies a file and reads it back, because a network can lose something on the way. Leaves it alone when it is the same.
fn copy(spare: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let is_same = || fs::read(spare.join(name)).is_ok_and(|there| there == bytes);
    if is_same() {
        return Ok(());
    }
    swap_in(spare, name, bytes, 5)
        .map_err(|e| format!("{name} couldn’t be saved there: {}", reason(&e)))?;
    if is_same() {
        Ok(())
    } else {
        Err(format!("{name} didn’t arrive there in one piece."))
    }
}

fn day(at: SystemTime) -> NaiveDate {
    DateTime::<Local>::from(at).date_naive()
}

pub fn keep(folder: &Path, spare: &Path) -> Result<Kept, String> {
    check(folder, spare)?;
    let (bytes, changed) = master::whole(folder)?;
    let day = day(changed);
    copy(spare, &master::daily(day), &bytes)?;
    master::prune(spare);
    for (name, sheet) in copies::newest(folder)
        .map_err(|e| format!("The spreadsheet copy couldn’t be read: {}", reason(&e)))?
    {
        copy(spare, &name, &sheet)?;
    }
    if let Some(part) = for_app::read_part(folder)? {
        copy(spare, for_app::PART, part.as_bytes())?;
    }
    Ok(Kept {
        day: day.to_string(),
        days: master::days(spare).map_err(|e| reason(&e))?.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    use tempfile::{TempDir, tempdir};

    const MASTER: &str = "Finance master.json";

    /// A folder with a master file that changed on this day, and an empty one for the spare backup.
    fn places(day: &str, text: &str) -> (TempDir, TempDir) {
        let (money, spare) = (tempdir().unwrap(), tempdir().unwrap());
        change(money.path(), day, text);
        (money, spare)
    }

    fn change(folder: &Path, day: &str, text: &str) {
        fs::write(folder.join(MASTER), text).unwrap();
        let noon = format!("{day}T12:00:00").parse::<chrono::NaiveDateTime>();
        let at = noon.unwrap().and_local_timezone(Local).unwrap();
        fs::File::options()
            .write(true)
            .open(folder.join(MASTER))
            .and_then(|f| f.set_modified(at.into()))
            .unwrap();
    }

    fn names(folder: &Path) -> Vec<String> {
        let mut all: Vec<_> = fs::read_dir(folder)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().into_string().unwrap())
            .collect();
        all.sort();
        all
    }

    fn date(s: &str) -> NaiveDate {
        s.parse().unwrap()
    }

    #[test]
    fn keeps_the_last_version_of_each_day() {
        let (money, spare) = places("2027-01-20", "[1]");
        let (money, spare) = (money.path(), spare.path());
        let kept = |day: &str, days| {
            Ok(Kept {
                day: day.into(),
                days,
            })
        };
        assert_eq!(keep(money, spare), kept("2027-01-20", 1));
        change(money, "2027-01-20", "[1, 2]");
        assert_eq!(keep(money, spare), kept("2027-01-20", 1));
        change(money, "2027-01-21", "[1, 2, 3]");
        assert_eq!(keep(money, spare), kept("2027-01-21", 2));
        // Whenever it is made, it goes by the day that the file changed.
        assert_eq!(keep(money, spare), kept("2027-01-21", 2));
        assert_eq!(
            names(spare),
            [
                "Finance master 2027-01-20.json",
                "Finance master 2027-01-21.json"
            ]
        );
        assert_eq!(
            fs::read_to_string(spare.join("Finance master 2027-01-20.json")).unwrap(),
            "[1, 2]"
        );
    }

    #[test]
    fn takes_the_newest_spreadsheet_copy_and_the_app_data_along() {
        let (money, spare) = places("2027-01-20", "[]");
        let (money, spare) = (money.path(), spare.path());
        for (name, age) in [
            ("Finance spreadsheet.xlsx", 60),
            ("Finance spreadsheet 2.xlsx", 5),
            ("Finance spreadsheet mine.xlsx", 0),
            ("Finance spreadsheet (Shares).xlsx", 20),
            ("Finance spreadsheet (Shares) 2.xlsx", 90),
        ] {
            fs::write(money.join(name), name).unwrap();
            fs::File::options()
                .write(true)
                .open(money.join(name))
                .and_then(|f| f.set_modified(SystemTime::now() - Duration::from_secs(age)))
                .unwrap();
        }
        for_app::write_part(money, "{\"from\": {}}").unwrap();
        keep(money, spare).unwrap();
        let kept = |name: &str| fs::read_to_string(spare.join(name)).unwrap();
        assert_eq!(
            kept("Finance spreadsheet.xlsx"),
            "Finance spreadsheet 2.xlsx"
        );
        assert_eq!(
            kept("Finance spreadsheet (Shares).xlsx"),
            "Finance spreadsheet (Shares).xlsx"
        );
        let copies = names(spare)
            .into_iter()
            .filter(|n| n.contains("spreadsheet"));
        assert_eq!(copies.count(), 2);
        assert_eq!(for_app::read_part(spare), Ok(Some("{\"from\": {}}".into())));
    }

    #[test]
    fn clears_out_old_ones_and_nothing_else() {
        let (money, spare) = places("2027-01-20", "[]");
        let (money, spare) = (money.path(), spare.path());
        for n in 0..40 {
            let day = date("2026-12-01") + chrono::Days::new(n);
            fs::write(spare.join(master::daily(day)), "{}").unwrap();
        }
        fs::write(spare.join("Holiday photos.zip"), "").unwrap();
        // The newest 30, and the first of December.
        assert_eq!(keep(money, spare).unwrap().days, 31);
        assert!(spare.join("Finance master 2026-12-01.json").exists());
        assert!(!spare.join("Finance master 2026-12-02.json").exists());
        assert!(spare.join("Holiday photos.zip").exists());
    }

    #[test]
    fn a_damaged_master_file_never_takes_the_place_of_a_good_one() {
        let (money, spare) = places("2027-01-20", "{\"rows\": []}");
        let (money, spare) = (money.path(), spare.path());
        keep(money, spare).unwrap();
        for bad in ["", "{\"rows\": [", "\0\0\0\0"] {
            change(money, "2027-01-20", bad);
            assert!(keep(money, spare).unwrap_err().contains("damaged"), "{bad}");
        }
        assert_eq!(
            fs::read_to_string(spare.join("Finance master 2027-01-20.json")).unwrap(),
            "{\"rows\": []}"
        );
    }

    #[test]
    fn says_why_it_can_not() {
        let (money, spare) = places("2027-01-20", "[]");
        let why = |spare: &Path| keep(money.path(), spare).unwrap_err();
        assert!(why(&spare.path().join("off")).contains("isn’t there right now"));
        // Not next to the original, where the same thing would happen to both.
        let inside = money.path().join("backups");
        fs::create_dir(&inside).unwrap();
        for bad in [money.path(), &inside, money.path().parent().unwrap()] {
            assert!(why(bad).contains("in another place"), "{}", bad.display());
        }
        fs::remove_file(money.path().join(MASTER)).unwrap();
        assert!(why(spare.path()).contains("no master file"));
    }
}
