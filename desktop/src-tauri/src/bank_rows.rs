//! Bank rows from Akahu. This tool doesn't get them itself: `bank-rows`, a small program of its own beside this one, does
//! (`desktop/bank-rows`). It is only started once you use Akahu, and this only passes on what the screens and it say.
use std::{
    io::{self, Read, Write},
    path::Path,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use crate::files::reason;

/// What the screens may ask of it.
const COMMANDS: [&str; 5] = ["state", "keys", "choose", "get", "forget"];
/// The file that it has once it was used. Without that, there is nothing to ask.
const USED: &str = "akahu.json";
const LONGEST: Duration = Duration::from_secs(180);

pub const PROGRAM: &str = if cfg!(windows) {
    "bank-rows.exe"
} else {
    "bank-rows"
};

/// The pages of Akahu that the screens can have opened in the browser.
pub fn page(which: &str) -> Option<&'static str> {
    match which {
        "akahu" => Some("https://my.akahu.nz/developers"),
        _ => None,
    }
}

/// What the program answers, as JSON, or nothing when it was never used on this PC.
pub fn ask(
    program: &Path,
    settings: &Path,
    rows: &Path,
    command: &str,
    input: Option<&str>,
) -> Result<Option<String>, String> {
    if !COMMANDS.contains(&command) {
        return Err(format!("{command} can’t be asked for."));
    }
    if command == "state" && !settings.join(USED).exists() {
        return Ok(None);
    }
    run(
        Command::new(program).arg(settings).arg(rows).arg(command),
        input.unwrap_or_default(),
        LONGEST,
    )
    .map(Some)
}

fn run(command: &mut Command, input: &str, longest: Duration) -> Result<String, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        /// Without it, a black window shows up for a moment.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => "The part of the tool that gets bank rows isn’t there. Installing this version again puts it back.".into(),
            _ => format!("The part of the tool that gets bank rows didn’t start: {}", reason(&e)),
        })?;
    if let Some(mut to) = child.stdin.take() {
        // One that has no use for it may have closed this already.
        let _ = to.write_all(input.as_bytes());
    }
    let out = child.stdout.take().map(|from| thread::spawn(|| all(from)));
    let err = child.stderr.take().map(|from| thread::spawn(|| all(from)));
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if start.elapsed() < longest => thread::sleep(Duration::from_millis(30)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Getting the bank rows took too long, so it was stopped. What there was is still there.".into());
            }
        }
    };
    let said =
        |t: Option<thread::JoinHandle<String>>| t.and_then(|t| t.join().ok()).unwrap_or_default();
    let (out, err) = (said(out), said(err));
    match (status.success(), err.trim()) {
        (true, _) => Ok(out),
        (false, "") => Err("Getting the bank rows broke off.".into()),
        (false, why) => Err(why.into()),
    }
}

fn all(from: impl Read) -> String {
    let mut bytes = vec![];
    let _ = from.take(50_000_000).read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn starts_nothing_until_it_is_used() {
        let dir = tempdir().unwrap();
        let ask = |command: &str| {
            ask(
                Path::new("/not/there"),
                dir.path(),
                dir.path(),
                command,
                None,
            )
        };
        assert_eq!(ask("state"), Ok(None));
        assert!(ask("get").unwrap_err().contains("isn’t there"));
        assert!(ask("--help").unwrap_err().contains("can’t be asked"));
        fs::write(dir.path().join(USED), "{}").unwrap();
        assert!(ask("state").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn passes_on_what_it_says() {
        let sh = |script: &str, longest| {
            run(
                Command::new("sh").arg("-c").arg(script),
                "typed",
                Duration::from_millis(longest),
            )
        };
        assert_eq!(sh("cat; echo ' in'", 5000).unwrap().trim(), "typed in");
        assert_eq!(
            sh("echo half; echo why >&2; exit 1", 5000),
            Err("why".into())
        );
        assert_eq!(
            sh("exit 3", 5000),
            Err("Getting the bank rows broke off.".into())
        );
        // More than fits in a pipe at once.
        assert_eq!(sh("head -c 300000 /dev/zero", 5000).unwrap().len(), 300_000);
        assert!(sh("exec sleep 5", 100).unwrap_err().contains("too long"));
    }
}
