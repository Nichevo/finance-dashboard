//! Prices of shares and exchange rates. This tool never goes online, so MarketMonitor, a program on the same PC, gets
//! them. The two leave each other a file in one folder: this one says which symbols it needs, and nothing more than that.
use std::{
    fs, io,
    path::{Path, PathBuf},
};

use serde::Serialize;

use crate::files::{reason, swap_in};

const FOLDER: &str = "MarketMonitor prices";
const WANTED: &str = "finance-tool.wanted.json";
const PRICES: &str = "finance-tool.prices.json";
/// Far more than the prices of a few hundred shares for a year.
const MOST_BYTES: u64 = 20_000_000;

/// `%LOCALAPPDATA%\MarketMonitor prices`. It stays on this PC, so it is never in Dropbox.
pub fn folder(local_data: &Path) -> PathBuf {
    local_data.join(FOLDER)
}

/// The file with the prices, or nothing when there is none yet.
pub fn read(folder: &Path) -> Result<Option<String>, String> {
    let path = folder.join(PRICES);
    let text = fs::metadata(&path).and_then(|m| {
        if m.len() > MOST_BYTES {
            return Err(io::Error::other("it is far too big"));
        }
        fs::read_to_string(&path)
    });
    match text {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        other => other
            .map(Some)
            .map_err(|e| format!("The prices couldn’t be read: {}", reason(&e))),
    }
}

#[derive(Serialize)]
struct Wanted<'a> {
    app: &'static str,
    symbols: &'a [String],
}

/// Whether it looks like a symbol, such as "ZZZQ.NZ". Nothing else goes in the file.
fn is_symbol(s: &str) -> bool {
    (1..=20).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b".-=^".contains(&b))
}

/// Says which prices are needed. The file stays as it is when that is the same as before.
pub fn want(folder: &Path, symbols: &[String]) -> Result<(), String> {
    if let Some(bad) = symbols.iter().find(|s| !is_symbol(s)) {
        return Err(format!("{bad} isn’t a symbol."));
    }
    let bytes = serde_json::to_vec_pretty(&Wanted {
        app: "Finance Tool",
        symbols,
    })
    .map_err(|e| e.to_string())?;
    if fs::read(folder.join(WANTED)).is_ok_and(|was| was == bytes) {
        return Ok(());
    }
    fs::create_dir_all(folder)
        .and_then(|()| swap_in(folder, WANTED, &bytes, 5))
        .map_err(|e| {
            format!(
                "The list of prices that are needed couldn’t be saved: {}",
                reason(&e)
            )
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn symbols(some: &[&str]) -> Vec<String> {
        some.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn asks_for_symbols_and_nothing_else() {
        let dir = tempdir().unwrap();
        let folder = folder(dir.path());
        want(&folder, &symbols(&["NZDUSD=X", "ZZZQ.NZ"])).unwrap();
        let text = fs::read_to_string(folder.join(WANTED)).unwrap();
        let file: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(
            file,
            serde_json::json!({ "app": "Finance Tool", "symbols": ["NZDUSD=X", "ZZZQ.NZ"] })
        );
        for bad in ["", "zzzq", "ZZZQ 12.5", "$120", "ABCDEFGHIJKLMNOPQRSTU"] {
            assert!(want(&folder, &symbols(&["ZZZQ.NZ", bad])).is_err(), "{bad}");
        }
        assert_eq!(fs::read_to_string(folder.join(WANTED)).unwrap(), text);
    }

    #[test]
    fn writes_the_list_only_when_it_is_another_one() {
        let dir = tempdir().unwrap();
        want(dir.path(), &symbols(&["ZZZQ"])).unwrap();
        let path = dir.path().join(WANTED);
        let before = fs::metadata(&path).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        want(dir.path(), &symbols(&["ZZZQ"])).unwrap();
        assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), before);
        want(dir.path(), &symbols(&["ZZZQ", "ZZZR"])).unwrap();
        assert_ne!(fs::metadata(&path).unwrap().modified().unwrap(), before);
    }

    #[test]
    fn reads_the_prices_once_there_are_some() {
        let dir = tempdir().unwrap();
        let folder = folder(dir.path());
        assert_eq!(read(&folder), Ok(None));
        fs::create_dir(&folder).unwrap();
        assert_eq!(read(&folder), Ok(None));
        fs::write(folder.join(PRICES), "{}").unwrap();
        assert_eq!(read(&folder), Ok(Some("{}".into())));
        fs::write(folder.join(PRICES), [0xff, 0xfe]).unwrap();
        assert!(
            read(&folder)
                .unwrap_err()
                .starts_with("The prices couldn’t be read")
        );
    }
}
