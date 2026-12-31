//! The window around the screens. It finds, reads and saves files for them, and shows the dialogs that ask for
//! a file or a folder. Only `updates.rs` goes online, to GitHub, for new versions of the tool. Bank rows from Akahu are
//! got by another program (`bank_rows.rs`).
//!
//! Every command here has its other half in `src/files/tauri.ts`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bank_rows;
mod copies;
mod files;
mod for_app;
mod master;
mod notes;
mod prices;
mod settings;
mod spare;
mod unsaved;
mod updates;

use std::{
    collections::HashSet,
    env,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use chrono::Local;
use files::{FileInfo, FoundFolder};
use master::{Backup, SavedBook};
use settings::{Settings, SettingsFile};
use spare::Kept;
use tauri::{
    AppHandle, Manager, State, WebviewWindow,
    ipc::{Channel, InvokeBody, Request, Response},
};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};
use unsaved::Unsaved;
use updates::{Site, Updates};

/// Looking through a big Dropbox folder stops after this long, with what it has by then.
const SEARCH_TIME: Duration = Duration::from_secs(15);

type Answer<T> = Result<T, String>;

/// The files that the screens may read: the ones that were listed for them, and the ones you chose.
#[derive(Default)]
struct Offered(Mutex<HashSet<String>>);

impl Offered {
    fn add(&self, files: &[FileInfo]) {
        self.0
            .lock()
            .unwrap()
            .extend(files.iter().map(|f| f.path.clone()));
    }
}

fn settings_file(app: &AppHandle) -> Answer<SettingsFile> {
    app.path()
        .app_config_dir()
        .map(|dir| SettingsFile::in_folder(&dir))
        .map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn settings(app: AppHandle) -> Answer<Option<Settings>> {
    Ok(settings_file(&app)?.settings())
}

#[tauri::command(async)]
fn save_settings(app: AppHandle, settings: Settings) -> Answer<()> {
    settings_file(&app)?.save(settings)
}

#[tauri::command(async)]
fn dropbox() -> Option<String> {
    ["APPDATA", "LOCALAPPDATA"]
        .iter()
        .filter_map(|place| {
            std::fs::read_to_string(Path::new(&env::var_os(place)?).join("Dropbox/info.json")).ok()
        })
        .find_map(|info| files::dropbox_folder(&info))
        .filter(|folder| folder.is_dir())
        .map(text)
}

#[tauri::command(async)]
fn find_statements(under: PathBuf) -> Vec<FoundFolder> {
    files::find_statement_folders(&under, Instant::now() + SEARCH_TIME)
}

#[tauri::command(async)]
fn statement_files(folder: PathBuf, offered: State<Offered>) -> Answer<Vec<FileInfo>> {
    let found = files::statement_files(&folder)?;
    offered.add(&found);
    Ok(found)
}

#[tauri::command(async)]
fn downloads(app: AppHandle, offered: State<Offered>) -> Answer<Vec<FileInfo>> {
    let mut folders: Vec<PathBuf> = app.path().download_dir().into_iter().collect();
    folders.extend(settings_file(&app)?.sheets());
    let found = files::spreadsheets(&folders);
    offered.add(&found);
    Ok(found)
}

#[tauri::command(async)]
fn read_file(path: String, offered: State<Offered>) -> Answer<Response> {
    if !offered.0.lock().unwrap().contains(&path) {
        return Err(format!("{path} wasn’t chosen."));
    }
    files::read(Path::new(&path)).map(Response::new)
}

fn text(path: PathBuf) -> String {
    path.to_string_lossy().into_owned()
}

fn chosen(path: Option<FilePath>) -> Option<PathBuf> {
    path?.into_path().ok()
}

/// A dialog in front of the window, which waits for it.
fn dialog(window: &WebviewWindow, title: String) -> FileDialogBuilder<tauri::Wry> {
    window.dialog().file().set_title(title).set_parent(window)
}

#[tauri::command(async)]
fn choose_folder(window: WebviewWindow, title: String, start: Option<PathBuf>) -> Option<String> {
    let mut ask = dialog(&window, title);
    if let Some(start) = start.filter(|s| s.is_dir()) {
        ask = ask.set_directory(start);
    }
    chosen(ask.blocking_pick_folder()).map(text)
}

#[tauri::command(async)]
fn choose_file(
    app: AppHandle,
    window: WebviewWindow,
    title: String,
    kind: &str,
    offered: State<Offered>,
) -> Answer<Option<FileInfo>> {
    let sheet = kind == "spreadsheet";
    let ask = dialog(&window, title);
    let ask = if sheet {
        ask.add_filter("Spreadsheet", &["xlsx"])
    } else {
        ask.add_filter("Bank statement", &["csv", "zip"])
    };
    let Some(path) = chosen(ask.blocking_pick_file()) else {
        return Ok(None);
    };
    let file = files::info(&path)
        .map_err(|e| format!("That file couldn’t be opened: {}", files::reason(&e)))?;
    offered.add(std::slice::from_ref(&file));
    if sheet && let Some(folder) = path.parent() {
        // The browser may save downloads somewhere else, so the tool looks here too from now on.
        settings_file(&app)?.remember_sheets(folder)?;
    }
    Ok(Some(file))
}

#[tauri::command(async)]
fn read_book(folder: PathBuf) -> Answer<Option<SavedBook>> {
    master::read(&folder)
}

#[tauri::command(async)]
fn book_stamp(folder: PathBuf) -> Answer<Option<String>> {
    master::stamp(&folder)
}

#[tauri::command(async)]
fn write_book(folder: PathBuf, text: &str, was: Option<&str>) -> Answer<String> {
    master::write(&folder, text, was, Local::now().naive_local())
}

#[tauri::command(async)]
fn set_aside(folder: PathBuf, text: &str) -> Answer<()> {
    master::set_aside(&folder, text, Local::now().naive_local())
}

fn chosen_settings(app: &AppHandle) -> Answer<Settings> {
    settings_file(app)?
        .settings()
        .ok_or_else(|| "No folder was chosen yet.".into())
}

/// Where the earlier versions are: next to the master file, or among the spare backups.
fn backups_place(app: &AppHandle, spare: bool) -> Answer<PathBuf> {
    let s = chosen_settings(app)?;
    if !spare {
        return Ok(master::backups_of(Path::new(&s.folder)));
    }
    let place = PathBuf::from(
        s.spare
            .ok_or("No folder was chosen for spare backups yet.")?,
    );
    if place.is_dir() {
        Ok(place)
    } else {
        Err(format!(
            "The folder {} isn’t there right now.",
            place.display()
        ))
    }
}

#[tauri::command(async)]
fn backups(app: AppHandle, spare: bool) -> Answer<Vec<Backup>> {
    master::backups(&backups_place(&app, spare)?)
}

#[tauri::command(async)]
fn read_backup(app: AppHandle, name: &str, spare: bool) -> Answer<String> {
    master::read_backup(&backups_place(&app, spare)?, name)
}

fn unsaved_place(app: &AppHandle) -> Answer<PathBuf> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("unsaved"))
        .map_err(|e| e.to_string())
}

/// Keeps what couldn't be saved on this PC, and says under which name.
#[tauri::command(async)]
fn keep_unsaved(app: AppHandle, folder: String, text: String) -> Answer<String> {
    let what = Unsaved {
        name: String::new(),
        folder,
        at: now(),
        text,
    };
    unsaved::keep(&unsaved_place(&app)?, &what, Local::now().naive_local())
}

#[tauri::command(async)]
fn unsaved_left(app: AppHandle, folder: &str) -> Answer<Option<Unsaved>> {
    Ok(unsaved::newest(&unsaved_place(&app)?, folder))
}

#[tauri::command(async)]
fn drop_unsaved(app: AppHandle, name: &str) -> Answer<()> {
    unsaved::remove(&unsaved_place(&app)?, name)
}

/// Can take a while when the other place is off or far away.
#[tauri::command(async)]
fn keep_spare(app: AppHandle) -> Answer<Kept> {
    let s = chosen_settings(&app)?;
    let spare = s.spare.ok_or("No folder was chosen for it yet.")?;
    spare::keep(Path::new(&s.folder), Path::new(&spare))
}

/// The copies are always next to the master file.
fn copies_folder(app: &AppHandle) -> Answer<PathBuf> {
    chosen_settings(app).map(|s| s.folder.into())
}

#[tauri::command(async)]
fn read_spreadsheet(app: AppHandle, name: &str) -> Answer<Response> {
    copies::read(&copies_folder(&app)?, name).map(Response::new)
}

/// The file itself is the whole message, so its name comes in a header.
#[tauri::command(async)]
fn write_spreadsheet(app: AppHandle, request: Request<'_>) -> Answer<()> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The spreadsheet didn’t arrive as a file.".into());
    };
    let name = request.headers().get("name").and_then(|n| n.to_str().ok());
    copies::write(&copies_folder(&app)?, name.unwrap_or_default(), bytes)
}

/// The folder that the finance app has in Dropbox, when the app was connected to it.
#[tauri::command(async)]
fn app_folder() -> Option<String> {
    for_app::folder(Path::new(&dropbox()?)).map(text)
}

#[tauri::command(async)]
fn read_app_part(folder: PathBuf) -> Answer<Option<String>> {
    for_app::read_part(&folder)
}

#[tauri::command(async)]
fn write_app_part(folder: PathBuf, text: &str) -> Answer<()> {
    for_app::write_part(&folder, text)
}

/// The files with new notes about companies, next to the master file.
#[tauri::command(async)]
fn note_files(folder: PathBuf) -> Answer<Vec<notes::NoteFile>> {
    notes::read(&folder)
}

#[tauri::command(async)]
fn write_companies(folder: PathBuf, text: &str) -> Answer<()> {
    notes::write_list(&folder, text)
}

#[tauri::command(async)]
fn write_locked(app: AppHandle, request: Request<'_>) -> Answer<()> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The copy for the app didn’t arrive as a file.".into());
    };
    let to = chosen_settings(&app)?
        .app
        .ok_or("No folder was chosen for the app yet.")?;
    for_app::write_locked(Path::new(&to.folder), bytes)
}

/// What was typed on phones. Only locked files are read, and only in the app's own folder.
#[tauri::command(async)]
fn phone_files(app: AppHandle) -> Answer<Vec<Vec<u8>>> {
    chosen_settings(&app)?
        .app
        .map_or(Ok(vec![]), |to| for_app::from_phones(Path::new(&to.folder)))
}

/// Only three files in one folder of this PC can be used for this, and none of them has an amount in it.
fn prices_folder(app: &AppHandle) -> Answer<PathBuf> {
    app.path()
        .local_data_dir()
        .map(|dir| prices::folder(&dir))
        .map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn read_prices(app: AppHandle) -> Answer<Option<String>> {
    prices::read(&prices_folder(&app)?)
}

#[tauri::command(async)]
fn read_past_prices(app: AppHandle) -> Answer<Option<String>> {
    prices::read_past(&prices_folder(&app)?)
}

#[tauri::command(async)]
fn want_prices(app: AppHandle, wanted: prices::Wanted) -> Answer<()> {
    prices::want(&prices_folder(&app)?, &wanted)
}

/// The installer that was fetched and checked, until it is started.
#[derive(Default)]
struct Fetched {
    busy: AtomicBool,
    file: Mutex<Option<PathBuf>>,
}

fn new_versions(app: &AppHandle) -> Answer<Updates> {
    let place = app.path();
    let settings = place.app_config_dir().map_err(|e| e.to_string())?;
    let local = place.app_local_data_dir().map_err(|e| e.to_string())?;
    // The check on Windows puts a stand-in for GitHub there.
    let site = Site::new(env::var("FINANCE_TOOL_VERSIONS").ok().as_deref());
    Ok(Updates::new(settings, &local, site))
}

fn now() -> i64 {
    Local::now().timestamp_millis()
}

#[tauri::command(async)]
fn updates(app: AppHandle) -> Answer<updates::View> {
    Ok(new_versions(&app)?.view())
}

#[tauri::command(async)]
fn look_for_updates(app: AppHandle) -> Answer<updates::View> {
    new_versions(&app)?.look(now())
}

#[tauri::command(async)]
fn set_update_key(app: AppHandle, key: &str) -> Answer<updates::View> {
    new_versions(&app)?.set_key(key, now())
}

#[tauri::command(async)]
fn set_auto_updates(app: AppHandle, on: bool) -> Answer<updates::View> {
    new_versions(&app)?.set_auto(on)
}

/// Fetches the newest version. Nothing is started yet, because the screens save first.
#[tauri::command(async)]
fn fetch_update(app: AppHandle, told: Channel<f64>, fetched: State<Fetched>) -> Answer<()> {
    if !cfg!(windows) {
        return Err("Installing from here only works on Windows.".into());
    }
    if fetched.busy.swap(true, Ordering::SeqCst) {
        return Err("It is being fetched already.".into());
    }
    let got = new_versions(&app).and_then(|u| {
        u.fetch(now(), &|share| {
            let _ = told.send(share);
        })
    });
    fetched.busy.store(false, Ordering::SeqCst);
    *fetched.file.lock().unwrap() = Some(got?);
    Ok(())
}

/// Starts the installer that was fetched, and closes the tool. The installer waits for that (`installer.nsh`), replaces the
/// tool and opens it again.
#[tauri::command(async)]
fn install_update(app: AppHandle, fetched: State<Fetched>) -> Answer<()> {
    let file = fetched.file.lock().unwrap().take();
    let file = file.ok_or("The new version has to be fetched first.")?;
    // Only shows how far it is, goes over this version, and opens the tool again.
    std::process::Command::new(file)
        .args(["/P", "/R", "/UPDATE"])
        .spawn()
        .map_err(|e| format!("The installer didn’t start: {}", files::reason(&e)))?;
    app.exit(0);
    Ok(())
}

/// Asks the program that gets bank rows from Akahu for something. The answer is JSON, or nothing when it was never used.
#[tauri::command(async)]
fn akahu(app: AppHandle, command: &str, input: Option<&str>) -> Answer<Option<String>> {
    let place = app.path();
    let settings = place.app_config_dir().map_err(|e| e.to_string())?;
    let rows = place.app_local_data_dir().map_err(|e| e.to_string())?;
    let program = env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(bank_rows::PROGRAM);
    bank_rows::ask(&program, &settings, &rows, command, input)
}

/// Opens one of a few pages of GitHub or Akahu in the browser.
#[tauri::command(async)]
fn open_page(which: &str) -> Answer<()> {
    let page = updates::page(which)
        .or_else(|| bank_rows::page(which).map(str::to_string))
        .ok_or("There is no such page.")?;
    let (program, first) = if cfg!(windows) {
        ("rundll32", Some("url.dll,FileProtocolHandler"))
    } else {
        ("xdg-open", None)
    };
    std::process::Command::new(program)
        .args(first)
        .arg(page)
        .spawn()
        .map(drop)
        .map_err(|e| format!("The browser didn’t open: {}", files::reason(&e)))
}

fn main() {
    tauri::Builder::default()
        // A second start brings the window forward, so that two of them never save over each other.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _folder| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(Offered::default())
        .manage(Fetched::default())
        .setup(|app| {
            if let Ok(updates) = new_versions(app.handle()) {
                updates.started(&app.package_info().version.to_string(), now());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            settings,
            save_settings,
            dropbox,
            find_statements,
            statement_files,
            downloads,
            read_file,
            choose_folder,
            choose_file,
            read_book,
            book_stamp,
            write_book,
            set_aside,
            backups,
            read_backup,
            keep_unsaved,
            unsaved_left,
            drop_unsaved,
            keep_spare,
            read_spreadsheet,
            write_spreadsheet,
            app_folder,
            read_app_part,
            write_app_part,
            write_locked,
            phone_files,
            note_files,
            write_companies,
            read_prices,
            read_past_prices,
            want_prices,
            updates,
            look_for_updates,
            set_update_key,
            set_auto_updates,
            fetch_update,
            install_update,
            akahu,
            open_page
        ])
        .run(tauri::generate_context!())
        .expect("the window couldn’t be opened");
}
