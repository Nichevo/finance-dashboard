//! New versions of the tool: which there are, fetching the installer, and starting it. This is the only part of the tool
//! that goes online, and only to GitHub: for the list of versions, and for the installer of the newest one. Nothing about you
//! or your figures is sent. The versions are private, so GitHub asks for a key, which can read them and do nothing else.
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ureq::{Agent, Body, http::Response};

use crate::files::{reason, swap_in};

const REPO: &str = "Nichevo/finance-dashboard";
const KEPT: &str = "updates.json";
/// An installer is a few MB. Anything near this is something else.
const TOO_BIG: u64 = 300_000_000;
/// The list of versions is far smaller than this.
const LONGEST_LIST: u64 = 10_000_000;

/// The two pages that the screens can have opened in the browser, and no others.
pub fn page(which: &str) -> Option<String> {
    match which {
        "key" => Some("https://github.com/settings/personal-access-tokens/new?name=Finance+Tool+updates&description=Reads+new+versions+of+the+Finance+Tool&expires_in=none&contents=read".into()),
        "versions" => Some(format!("https://github.com/{REPO}/releases")),
        _ => None,
    }
}

/// Where the versions are listed.
#[derive(Clone, Debug, PartialEq)]
pub struct Site {
    api: String,
    is_stand_in: bool,
}

impl Site {
    /// `other` is for tests: a stand-in on this PC. An address anywhere else is ignored.
    pub fn new(other: Option<&str>) -> Self {
        let here = other
            .map(|o| o.trim_end_matches('/'))
            .filter(|o| {
                o.strip_prefix("http://127.0.0.1:")
                    .is_some_and(|port| port.parse::<u16>().is_ok())
            })
            .map(str::to_string);
        Self {
            is_stand_in: here.is_some(),
            api: here.unwrap_or_else(|| "https://api.github.com".into()),
        }
    }

    fn list(&self) -> String {
        format!("{}/repos/{REPO}/releases?per_page=50", self.api)
    }

    /// What the address of every installer starts with.
    fn files(&self) -> String {
        format!("{}/repos/{REPO}/releases/assets/", self.api)
    }

    fn agent(&self, longest: Duration) -> Agent {
        let config = Agent::config_builder()
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(15)))
            .timeout_global(Some(longest))
            .user_agent("finance-tool");
        // GitHub passes a download on to another address, which must not get the key. That is how `ureq` does it by itself.
        if self.is_stand_in {
            config.proxy(None).build().into()
        } else {
            config.https_only(true).build().into()
        }
    }

    fn ask(
        &self,
        url: &str,
        accept: &str,
        key: Option<&str>,
        longest: Duration,
    ) -> Result<Response<Body>, String> {
        let mut ask = self.agent(longest).get(url).header("Accept", accept);
        if let Some(key) = key {
            ask = ask.header("Authorization", format!("Bearer {key}"));
        }
        let answer = ask
            .call()
            .map_err(|e| format!("GitHub couldn’t be reached: {e}"))?;
        match answer.status().as_u16() {
            200 => Ok(answer),
            status => Err(refused(status, key.is_some())),
        }
    }
}

/// Why GitHub didn't answer, in words that help. What to do about a key starts with "The key".
fn refused(status: u16, has_key: bool) -> String {
    match status {
        401 => "The key isn’t right, or it has run out. Make another one.".into(),
        403 | 404 if has_key => "The key can’t read the versions of this tool. Make another one, for the repository finance-dashboard, that may read its contents.".into(),
        404 => "The key is missing. GitHub only shows the versions to someone who has one.".into(),
        403 | 429 => "GitHub was asked too often. Try again in an hour.".into(),
        _ => format!("GitHub answered with error {status}. Try again later."),
    }
}

/// A version that was published.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Release {
    pub version: String,
    /// What is new in it, in a line.
    pub what: String,
    /// When it was published, as GitHub writes it.
    pub at: String,
    pub bytes: u64,
    url: String,
    /// The SHA-256 of the installer, as GitHub worked it out.
    sha256: String,
}

/// "0.26.0", with or without a v in front, as numbers to compare.
fn number(version: &str) -> Option<[u32; 3]> {
    let mut parts = version
        .trim()
        .trim_start_matches('v')
        .split('.')
        .map(|p| p.parse::<u32>().ok());
    let n = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(n)
}

/// The versions after this one, newest first.
fn newer(all: &[Release], than: &str) -> Vec<Release> {
    let Some(than) = number(than) else {
        return vec![];
    };
    let mut out: Vec<_> = all
        .iter()
        .filter_map(|r| Some((number(&r.version)?, r)))
        .filter(|(n, _)| *n > than)
        .collect();
    out.sort_by_key(|(n, _)| std::cmp::Reverse(*n));
    out.into_iter().map(|(_, r)| r.clone()).collect()
}

/// GitHub's list. Drafts, trial versions and those without an installer that can be checked are left out.
fn read_list(json: &str, files: &str) -> Result<Vec<Release>, String> {
    let all: Vec<serde_json::Value> = serde_json::from_str(json)
        .map_err(|_| "GitHub’s list of versions couldn’t be read.".to_string())?;
    let read = |r: &serde_json::Value| -> Option<Release> {
        if r["draft"].as_bool()? || r["prerelease"].as_bool()? {
            return None;
        }
        let version = r["tag_name"].as_str()?.trim_start_matches('v').to_string();
        number(&version)?;
        let setup = r["assets"].as_array()?.iter().find(|a| {
            a["name"]
                .as_str()
                .is_some_and(|n| n.ends_with("-setup.exe"))
        })?;
        let sha256 = setup["digest"]
            .as_str()?
            .strip_prefix("sha256:")?
            .to_lowercase();
        let url = setup["url"].as_str()?.to_string();
        let is_one = url
            .strip_prefix(files)
            .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()));
        if sha256.len() != 64 || !is_one {
            return None;
        }
        let what = r["body"].as_str().unwrap_or_default();
        let what = what.lines().map(str::trim).find(|l| !l.is_empty());
        Some(Release {
            version,
            what: what.unwrap_or_default().chars().take(200).collect(),
            at: r["published_at"].as_str()?.to_string(),
            bytes: setup["size"].as_u64()?,
            url,
            sha256,
        })
    };
    Ok(all.iter().filter_map(read).collect())
}

/// What is kept about updates on this PC, apart from the other settings.
#[derive(Debug, Deserialize, Serialize)]
#[serde(default)]
struct Kept {
    auto: bool,
    key: Option<String>,
    /// The version that ran last, the one before it, and when this one first ran, in milliseconds.
    now: String,
    before: Option<String>,
    since: i64,
    /// When GitHub last answered, in milliseconds, and what it said.
    checked: Option<i64>,
    list: Vec<Release>,
}

impl Default for Kept {
    fn default() -> Self {
        Self {
            auto: true,
            key: None,
            now: String::new(),
            before: None,
            since: 0,
            checked: None,
            list: vec![],
        }
    }
}

/// What the screens hear. The key itself stays here.
#[derive(Debug, Serialize)]
pub struct View {
    now: String,
    before: Option<String>,
    since: i64,
    /// The versions after this one, newest first.
    ready: Vec<Release>,
    /// What the last update brought, newest first.
    got: Vec<Release>,
    checked: Option<i64>,
    auto: bool,
    key: bool,
    /// Installing from inside the tool works on Windows.
    can: bool,
}

pub struct Updates {
    /// Where `updates.json` is, and where an installer goes until it has done its work.
    settings: PathBuf,
    installers: PathBuf,
    site: Site,
}

impl Updates {
    pub fn new(settings: PathBuf, local_data: &Path, site: Site) -> Self {
        Self {
            settings,
            installers: local_data.join("updates"),
            site,
        }
    }

    fn kept(&self) -> Kept {
        fs::read(self.settings.join(KEPT))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    fn keep(&self, kept: &Kept) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(kept).map_err(|e| e.to_string())?;
        fs::create_dir_all(&self.settings)
            .and_then(|()| swap_in(&self.settings, KEPT, &bytes, 5))
            .map_err(|e| {
                format!(
                    "What is known about updates couldn’t be saved: {}",
                    reason(&e)
                )
            })
    }

    /// Notes which version is running. Called once, at the start.
    pub fn started(&self, version: &str, at: i64) {
        let kept = self.kept();
        if kept.now == version {
            return;
        }
        let before = Some(kept.now).filter(|v| !v.is_empty());
        // The tool works without this note.
        let _ = self.keep(&Kept {
            now: version.into(),
            before,
            since: at,
            ..kept
        });
        // What was fetched to get here has done its work.
        let _ = fs::remove_dir_all(&self.installers);
    }

    pub fn view(&self) -> View {
        let kept = self.kept();
        let ready = newer(&kept.list, &kept.now);
        let mut got = kept
            .before
            .as_ref()
            .map(|b| newer(&kept.list, b))
            .unwrap_or_default();
        got.retain(|r| !ready.contains(r));
        View {
            ready,
            got,
            now: kept.now,
            before: kept.before,
            since: kept.since,
            checked: kept.checked,
            auto: kept.auto,
            key: kept.key.is_some(),
            can: cfg!(windows),
        }
    }

    pub fn set_auto(&self, auto: bool) -> Result<View, String> {
        self.keep(&Kept {
            auto,
            ..self.kept()
        })?;
        Ok(self.view())
    }

    fn versions(&self, key: Option<&str>) -> Result<Vec<Release>, String> {
        let mut answer = self.site.ask(
            &self.site.list(),
            "application/vnd.github+json",
            key,
            Duration::from_secs(30),
        )?;
        let text = answer
            .body_mut()
            .with_config()
            .limit(LONGEST_LIST)
            .read_to_string()
            .map_err(|e| format!("GitHub’s answer broke off: {e}"))?;
        read_list(&text, &self.site.files())
    }

    /// Asks GitHub which versions there are.
    pub fn look(&self, at: i64) -> Result<View, String> {
        let list = self.versions(self.kept().key.as_deref())?;
        self.keep(&Kept {
            list,
            checked: Some(at),
            // Read again, because the answer can take a while.
            ..self.kept()
        })?;
        Ok(self.view())
    }

    /// Keeps a key once GitHub has taken it. An empty one takes the key away.
    pub fn set_key(&self, key: &str, at: i64) -> Result<View, String> {
        let key = key.trim();
        if key.is_empty() {
            self.keep(&Kept {
                key: None,
                ..self.kept()
            })?;
            return Ok(self.view());
        }
        if !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
            return Err("That isn’t a key. It starts with github_pat_ and has only letters, digits and lines like _ in it.".into());
        }
        let list = self.versions(Some(key))?;
        self.keep(&Kept {
            key: Some(key.into()),
            list,
            checked: Some(at),
            ..self.kept()
        })?;
        Ok(self.view())
    }

    /// Fetches the installer of the newest version. It is only kept when it is, byte for byte, the file whose SHA-256
    /// GitHub gives for it. `told` hears how far it is, from 0 to 1.
    pub fn fetch(&self, at: i64, told: &dyn Fn(f64)) -> Result<PathBuf, String> {
        // Asked again, so that it is the newest, and its SHA-256 comes straight from GitHub.
        let Some(r) = self.look(at)?.ready.into_iter().next() else {
            return Err("This is the newest version.".into());
        };
        let couldnt =
            |e: std::io::Error| format!("The new version couldn’t be saved: {}", reason(&e));
        // Halves of earlier tries.
        let _ = fs::remove_dir_all(&self.installers);
        fs::create_dir_all(&self.installers).map_err(couldnt)?;
        let name = format!("finance-tool-{}-setup.exe", r.version);
        let part = self.installers.join(format!("{name}.part"));
        let fetched = self.download(&r, &part, told);
        if let Err(e) = fetched {
            let _ = fs::remove_file(&part);
            return Err(e);
        }
        let to = self.installers.join(name);
        fs::rename(&part, &to).map_err(couldnt)?;
        Ok(to)
    }

    fn download(&self, r: &Release, to: &Path, told: &dyn Fn(f64)) -> Result<(), String> {
        let couldnt =
            |e: std::io::Error| format!("The new version couldn’t be saved: {}", reason(&e));
        let key = self.kept().key;
        let mut answer = self.site.ask(
            &r.url,
            "application/octet-stream",
            key.as_deref(),
            Duration::from_secs(1800),
        )?;
        let mut from = answer.body_mut().as_reader().take(TOO_BIG);
        let mut file = fs::File::create(to).map_err(couldnt)?;
        let (mut sum, mut bytes) = (Sha256::new(), 0u64);
        let mut piece = vec![0; 64 * 1024];
        loop {
            let n = from
                .read(&mut piece)
                .map_err(|e| format!("The download broke off: {e}"))?;
            if n == 0 {
                break;
            }
            sum.update(&piece[..n]);
            file.write_all(&piece[..n]).map_err(couldnt)?;
            bytes += n as u64;
            told((bytes as f64 / r.bytes.max(1) as f64).min(1.0));
        }
        file.sync_all().map_err(couldnt)?;
        let is: String = sum.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if is != r.sha256 {
            return Err(
                "What was downloaded isn’t the file that was published, so it was deleted.".into(),
            );
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::{
        io::{BufRead, BufReader},
        net::TcpListener,
        sync::{Arc, Mutex, atomic::AtomicU64, atomic::Ordering},
    };
    use tempfile::{TempDir, tempdir};

    const KEY: &str = "github_pat_EXAMPLE";

    type Asked = Arc<Mutex<Vec<(String, Option<String>)>>>;

    /// A stand-in for GitHub. It passes the download on to a second address, as GitHub does.
    struct Fake {
        site: String,
        /// What it was asked for: the path, and the key.
        asked: Asked,
        file: Arc<Mutex<Vec<u8>>>,
    }

    fn release(site: &str, version: &str, more: Value) -> Value {
        let sum: String = Sha256::digest(b"an installer")
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let mut r = json!({
            "tag_name": format!("v{version}"), "draft": false, "prerelease": false, "published_at": "2031-02-05T03:12:00Z",
            "body": "\n  Widgets by size \nand more",
            "assets": [
                { "name": "notes.txt", "url": "https://example.com/1", "size": 1, "digest": null },
                { "name": format!("Finance.Tool_{version}_x64-setup.exe"), "url": format!("{site}/repos/{REPO}/releases/assets/7"), "size": 12, "digest": format!("sha256:{sum}") }
            ]
        });
        for (k, v) in more.as_object().unwrap() {
            r[k] = v.clone();
        }
        r
    }

    fn fake() -> Fake {
        let [front, back] = [(); 2].map(|()| TcpListener::bind("127.0.0.1:0").unwrap());
        let [site, other] = [&front, &back].map(|l| format!("http://{}", l.local_addr().unwrap()));
        let asked = Arc::new(Mutex::new(vec![]));
        let file = Arc::new(Mutex::new(b"an installer".to_vec()));
        for (l, is_front) in [(front, true), (back, false)] {
            let (asked, file, site, other) =
                (asked.clone(), file.clone(), site.clone(), other.clone());
            std::thread::spawn(move || {
                for s in l.incoming() {
                    let mut s = s.unwrap();
                    let mut lines = BufReader::new(s.try_clone().unwrap()).lines();
                    let first = lines.next().unwrap().unwrap();
                    let path = first.split(' ').nth(1).unwrap().to_string();
                    let key = lines
                        .map(Result::unwrap)
                        .take_while(|l| !l.is_empty())
                        .find_map(|l| {
                            let (name, value) = l.split_once(": ")?;
                            name.eq_ignore_ascii_case("authorization")
                                .then(|| value.to_string())
                        });
                    asked.lock().unwrap().push((path.clone(), key.clone()));
                    let (status, more, body) = if !is_front {
                        ("200 OK", String::new(), file.lock().unwrap().clone())
                    } else if key.is_none() {
                        ("404 Not Found", String::new(), b"{}".to_vec())
                    } else if key != Some(format!("Bearer {KEY}")) {
                        ("401 Unauthorized", String::new(), b"{}".to_vec())
                    } else if path.contains("/assets/") {
                        ("302 Found", format!("Location: {other}/x\r\n"), vec![])
                    } else {
                        let all = json!([
                            release(&site, "0.2.9", json!({})),
                            release(&site, "0.2.100", json!({})),
                            release(&site, "0.2.20", json!({}))
                        ]);
                        ("200 OK", String::new(), all.to_string().into_bytes())
                    };
                    let head = format!(
                        "HTTP/1.1 {status}\r\n{more}Content-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = s
                        .write_all(head.as_bytes())
                        .and_then(|()| s.write_all(&body));
                }
            });
        }
        Fake { site, asked, file }
    }

    fn updates(dir: &TempDir, site: &str) -> Updates {
        Updates::new(
            dir.path().join("settings"),
            dir.path(),
            Site::new(Some(site)),
        )
    }

    fn versions(all: &[Release]) -> Vec<&str> {
        all.iter().map(|r| r.version.as_str()).collect()
    }

    #[test]
    fn only_versions_that_can_be_checked() {
        let site = "https://example.com";
        let files = format!("{site}/repos/{REPO}/releases/assets/");
        let asset = |name: &str, url: &str, digest: Value| json!({ "assets": [{ "name": name, "url": url, "size": 5, "digest": digest }] });
        let (good, sum) = (
            format!("{files}7"),
            json!(format!("sha256:{}", "Ab".repeat(32))),
        );
        let all = json!([
            release(site, "0.2.7", json!({})),
            release(site, "0.2.8", json!({ "draft": true })),
            release(site, "0.2.9", json!({ "prerelease": true })),
            release(site, "0.3", json!({})),
            release(site, "0.2.10", asset("a.zip", &good, sum.clone())),
            release(site, "0.2.11", asset("a-setup.exe", &good, Value::Null)),
            release(
                site,
                "0.2.12",
                asset("a-setup.exe", "https://example.org/7", sum.clone())
            ),
            release(
                site,
                "0.2.13",
                asset("a-setup.exe", &format!("{files}../../x"), sum.clone())
            ),
            release(site, "0.2.14", asset("a-setup.exe", &good, sum)),
        ]);
        let got = read_list(&all.to_string(), &files).unwrap();
        assert_eq!(versions(&got), ["0.2.7", "0.2.14"]);
        assert_eq!(got[0].what, "Widgets by size");
        assert_eq!(got[1].sha256, "ab".repeat(32));
        assert!(read_list(r#"{"message":"no"}"#, &files).is_err());
        assert_eq!(read_list("[]", &files), Ok(vec![]));
    }

    #[test]
    fn only_this_pc_can_stand_in_for_github() {
        assert_eq!(
            Site::new(Some("http://127.0.0.1:8123/")).api,
            "http://127.0.0.1:8123"
        );
        for other in [
            "http://127.0.0.1:80@example.com",
            "http://127.0.0.1.example.com:80",
            "https://example.com",
            "http://127.0.0.1:",
        ] {
            assert_eq!(Site::new(Some(other)), Site::new(None), "{other}");
        }
    }

    #[test]
    fn asks_with_a_key_and_keeps_only_one_that_works() {
        let (dir, github) = (tempdir().unwrap(), fake());
        let u = updates(&dir, &github.site);
        u.started("0.2.9", 5);
        assert!(u.look(6).unwrap_err().starts_with("The key is missing"));
        assert!(
            u.set_key("github_pat_OLD", 6)
                .unwrap_err()
                .starts_with("The key isn’t right")
        );
        assert!(u.set_key("no key\r\n at all", 6).is_err());
        assert!(!u.view().key);
        let v = u.set_key(&format!(" {KEY}\n"), 7).unwrap();
        assert_eq!((v.key, v.checked), (true, Some(7)));
        assert_eq!(versions(&v.ready), ["0.2.100", "0.2.20"]);
        assert!(!serde_json::to_string(&v).unwrap().contains(KEY));
        assert_eq!(u.look(8).unwrap().checked, Some(8));
        assert!(u.view().auto && !u.set_auto(false).unwrap().auto);
        assert!(!u.set_key("", 9).unwrap().key);
    }

    #[test]
    fn a_new_version_is_noticed_once() {
        let (dir, github) = (tempdir().unwrap(), fake());
        let u = updates(&dir, &github.site);
        u.started("0.2.9", 5);
        assert_eq!(u.view().before, None);
        u.set_key(KEY, 6).unwrap();
        fs::create_dir_all(&u.installers).unwrap();
        u.started("0.2.100", 7);
        u.started("0.2.100", 8);
        let v = u.view();
        assert_eq!((v.before.as_deref(), v.since), (Some("0.2.9"), 7));
        assert_eq!(versions(&v.got), ["0.2.100", "0.2.20"]);
        assert!(v.ready.is_empty() && v.key && !u.installers.exists());
    }

    #[test]
    fn fetches_the_newest_and_keeps_only_what_was_published() {
        let (dir, github) = (tempdir().unwrap(), fake());
        let u = updates(&dir, &github.site);
        u.started("0.2.20", 5);
        u.set_key(KEY, 6).unwrap();
        let share = AtomicU64::new(0);
        let told = |x: f64| share.store((x * 100.0) as u64, Ordering::SeqCst);
        let file = u.fetch(7, &told).unwrap();
        assert_eq!(file.file_name().unwrap(), "finance-tool-0.2.100-setup.exe");
        assert_eq!(fs::read(&file).unwrap(), b"an installer");
        assert_eq!(share.load(Ordering::SeqCst), 100);
        // Where GitHub passes it on to, the key doesn't go along.
        assert_eq!(
            github.asked.lock().unwrap().last(),
            Some(&("/x".to_string(), None))
        );
        *github.file.lock().unwrap() = b"an 1nstaller".to_vec();
        assert!(
            u.fetch(8, &told)
                .unwrap_err()
                .contains("isn’t the file that was published")
        );
        assert!(fs::read_dir(&u.installers).unwrap().next().is_none());
        u.started("0.2.100", 9);
        assert_eq!(
            u.fetch(9, &told).unwrap_err(),
            "This is the newest version."
        );
    }

    #[test]
    fn opens_two_pages_and_no_others() {
        assert!(page("key").unwrap().ends_with("contents=read"));
        assert!(page("versions").unwrap().ends_with("/releases"));
        assert_eq!(page("https://example.com"), None);
    }
}
