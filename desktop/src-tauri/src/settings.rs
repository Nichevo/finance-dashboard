//! This PC's own settings: where the master file is, and which folders to look in. They stay on this PC.
use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};

use crate::files::reason;

/// Where the copy for the app goes, and the key that locks it.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct AppFolder {
    pub folder: String,
    pub key: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Settings {
    pub folder: String,
    pub statements: Vec<String>,
    /// Where the spare backups go, and when the last one was made, in milliseconds.
    pub spare: Option<String>,
    pub spared: Option<i64>,
    pub app: Option<AppFolder>,
    /// How many bank rows the master file had when this PC last saved it.
    pub rows: Option<u64>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Stored {
    folder: Option<String>,
    statements: Vec<String>,
    spare: Option<String>,
    spared: Option<i64>,
    app: Option<AppFolder>,
    rows: Option<u64>,
    /// Where a copy of the sheet was last chosen.
    sheets: Option<PathBuf>,
}

pub struct SettingsFile(PathBuf);

impl SettingsFile {
    pub fn in_folder(folder: &Path) -> Self {
        Self(folder.join("settings.json"))
    }

    /// A file that can't be read counts as none. Then the tool asks again, which loses nothing.
    fn stored(&self) -> Stored {
        fs::read(&self.0)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    fn store(&self, s: &Stored) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(s).map_err(|e| e.to_string())?;
        fs::create_dir_all(self.0.parent().unwrap_or(Path::new(".")))
            .and_then(|()| fs::write(&self.0, bytes))
            .map_err(|e| format!("Your choices couldn’t be saved: {}", reason(&e)))
    }

    /// Nothing until a folder for the master file was chosen.
    pub fn settings(&self) -> Option<Settings> {
        let s = self.stored();
        Some(Settings {
            folder: s.folder?,
            statements: s.statements,
            spare: s.spare,
            spared: s.spared,
            app: s.app,
            rows: s.rows,
        })
    }

    pub fn save(&self, s: Settings) -> Result<(), String> {
        self.store(&Stored {
            folder: Some(s.folder),
            statements: s.statements,
            spare: s.spare,
            spared: s.spared,
            app: s.app,
            rows: s.rows,
            ..self.stored()
        })
    }

    pub fn sheets(&self) -> Option<PathBuf> {
        self.stored().sheets
    }

    pub fn remember_sheets(&self, folder: &Path) -> Result<(), String> {
        self.store(&Stored {
            sheets: Some(folder.into()),
            ..self.stored()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn remembers_the_folders() {
        let dir = tempdir().unwrap();
        let file = SettingsFile::in_folder(&dir.path().join("not made yet"));
        assert_eq!(file.settings(), None);
        // Choosing a spreadsheet comes before the folder, and isn't enough to start with.
        file.remember_sheets(Path::new("/downloads")).unwrap();
        assert_eq!(file.settings(), None);
        let mine = Settings {
            folder: "/dropbox/money".into(),
            statements: vec!["/dropbox/bank".into()],
            spare: Some("//nas/money".into()),
            spared: Some(1_800_000_000_000),
            app: Some(AppFolder {
                folder: "/dropbox/apps/money".into(),
                key: "0000-ZZZZ".into(),
            }),
            rows: Some(8412),
        };
        file.save(mine.clone()).unwrap();
        assert_eq!(file.settings(), Some(mine));
        assert_eq!(file.sheets(), Some("/downloads".into()));
    }

    #[test]
    fn opens_the_choices_of_an_older_version() {
        let dir = tempdir().unwrap();
        fs::write(
            dir.path().join("settings.json"),
            "{\"folder\":\"/a\",\"statements\":[\"/b\"]}",
        )
        .unwrap();
        let settings = SettingsFile::in_folder(dir.path()).settings().unwrap();
        assert_eq!((settings.spare, settings.spared), (None, None));
        assert_eq!(settings.app, None);
    }

    #[test]
    fn asks_again_when_the_file_is_damaged() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("settings.json"), "{\"folder\":").unwrap();
        assert_eq!(SettingsFile::in_folder(dir.path()).settings(), None);
    }
}
