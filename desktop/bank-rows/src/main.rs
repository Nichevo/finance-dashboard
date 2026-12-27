//! Gets bank rows from Akahu, for the Finance Tool. It is a program of its own, so that the tool itself never goes online
//! for them, and carries on when this one doesn't work.
//!
//!   bank-rows <folder for settings> <folder for rows> <command>
//!
//! What a command needs comes in as JSON. What there is afterwards goes out as JSON, and when something went wrong, why goes
//! to the error output. It only ever asks Akahu for accounts and their rows: there is nothing in here that could pay
//! or change something.
mod akahu;
mod kept;
mod lock;

use std::{io::Read, path::PathBuf, process::ExitCode};

use akahu::Site;
use chrono::Utc;
use kept::{Choices, Keeper, Keys};

fn run() -> Result<String, String> {
    let mut args = std::env::args_os().skip(1);
    let (Some(settings), Some(rows), Some(command)) = (args.next(), args.next(), args.next())
    else {
        return Err("This program belongs to the Finance Tool, which starts it by itself.".into());
    };
    // The tests put a stand-in for Akahu there.
    let site = Site::new(std::env::var("FINANCE_TOOL_AKAHU").ok().as_deref());
    let keeper = Keeper::new(PathBuf::from(settings), PathBuf::from(rows), site);
    let now = Utc::now();
    let view = match command.to_str().unwrap_or_default() {
        "state" => keeper.view(),
        "keys" => keeper.use_keys(&input::<Keys>()?, now)?,
        "choose" => keeper.choose(input::<Choices>()?)?,
        "get" => keeper.get(now)?,
        "forget" => keeper.forget()?,
        other => return Err(format!("There is no command {other}.")),
    };
    serde_json::to_string(&view).map_err(|e| e.to_string())
}

fn input<T: serde::de::DeserializeOwned>() -> Result<T, String> {
    let mut text = String::new();
    std::io::stdin()
        .take(1_000_000)
        .read_to_string(&mut text)
        .map_err(|e| e.to_string())?;
    // What is in it can be a key, so the reason isn't repeated.
    serde_json::from_str(&text).map_err(|_| "What the tool asked for couldn’t be read.".into())
}

fn main() -> ExitCode {
    match run() {
        Ok(text) => {
            println!("{text}");
            ExitCode::SUCCESS
        }
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}
