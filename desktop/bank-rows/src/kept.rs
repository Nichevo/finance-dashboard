//! What is kept on this PC: the tokens (locked), what you chose, and the rows that came last. All of it stays on this PC.
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
};

use chrono::{DateTime, SecondsFormat, TimeDelta, Utc};
use serde::{Deserialize, Serialize, de::DeserializeOwned};

use crate::{
    akahu::{Account, Row, Site, is_id},
    lock,
};

const SETTINGS: &str = "akahu.json";
const ROWS: &str = "akahu rows.json";
/// How far back rows are asked for. Statements come every month, so that is plenty.
const DAYS: i64 = 92;

/// The two tokens of your own app at Akahu.
#[derive(Deserialize)]
pub struct Keys {
    pub app: String,
    pub user: String,
}

/// Which of the tool's tables an account belongs to.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Table {
    Card,
    Account,
    Wise,
}

/// What you chose. Nothing is used until you say so.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Choices {
    /// The accounts that are used, by Akahu's id. Rows of the others are never asked for.
    pub accounts: BTreeMap<String, Table>,
    /// Get them each day when the tool opens, instead of only when you ask.
    pub daily: bool,
    /// Show the rows on Statements, and go by the balance on Bills.
    pub rows: bool,
    pub balance: bool,
}

impl Default for Choices {
    fn default() -> Self {
        Self {
            accounts: BTreeMap::new(),
            daily: false,
            rows: true,
            balance: true,
        }
    }
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Settings {
    /// Both locked.
    app: Option<String>,
    user: Option<String>,
    choices: Choices,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Got {
    accounts: Vec<Account>,
    rows: Vec<Row>,
    /// When, in milliseconds. Missing while only the accounts are known.
    at: Option<i64>,
}

/// What the tool hears. The tokens themselves stay here.
#[derive(Serialize)]
pub struct View {
    key: bool,
    choices: Choices,
    #[serde(flatten)]
    got: Got,
}

pub struct Keeper {
    settings: PathBuf,
    rows: PathBuf,
    site: Site,
}

fn read<T: Default + DeserializeOwned>(path: &Path) -> T {
    fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

/// Writes beside the file first, so that there is never half of one.
fn write(folder: &Path, name: &str, what: &impl Serialize) -> Result<(), String> {
    let part = folder.join(format!("{name}.part"));
    let bytes = serde_json::to_vec_pretty(what).map_err(|e| e.to_string())?;
    fs::create_dir_all(folder)
        .and_then(|()| fs::write(&part, bytes))
        .and_then(|()| fs::rename(&part, folder.join(name)))
        .map_err(|e| format!("What came from Akahu couldn’t be saved on this PC: {e}"))
}

fn remove(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => {
            Err(format!("{} couldn’t be removed: {e}", path.display()))
        }
        _ => Ok(()),
    }
}

/// Whether it can be a token, such as "user_token_abc". That also keeps anything odd out of the headers.
fn is_token(s: &str, start: &str) -> bool {
    s.len() < 300
        && s.starts_with(start)
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
}

impl Keeper {
    pub fn new(settings: PathBuf, rows: PathBuf, site: Site) -> Self {
        Self {
            settings,
            rows,
            site,
        }
    }

    fn settings(&self) -> Settings {
        read(&self.settings.join(SETTINGS))
    }

    fn got(&self) -> Got {
        read(&self.rows.join(ROWS))
    }

    fn keys(&self) -> Option<Keys> {
        let s = self.settings();
        Some(Keys {
            app: lock::open(&s.app?)?,
            user: lock::open(&s.user?)?,
        })
    }

    pub fn view(&self) -> View {
        View {
            key: self.keys().is_some(),
            choices: self.settings().choices,
            got: self.got(),
        }
    }

    /// Keeps the tokens once Akahu has taken them. Only the list of accounts is asked for.
    pub fn use_keys(&self, keys: &Keys, now: DateTime<Utc>) -> Result<View, String> {
        // They are next to each other on Akahu's page, so they are easily swapped.
        let (app, user) = (keys.app.trim(), keys.user.trim());
        let (app, user) = if app.starts_with("user_token_") {
            (user, app)
        } else {
            (app, user)
        };
        if !is_token(app, "app_token_") || !is_token(user, "user_token_") {
            return Err("Those aren’t the two tokens. The App ID Token starts with app_token_, and the User Access Token with user_token_.".into());
        }
        let keys = Keys {
            app: app.into(),
            user: user.into(),
        };
        let accounts = self.site.accounts(&keys)?;
        let choices = self.settings().choices;
        write(
            &self.settings,
            SETTINGS,
            &Settings {
                app: Some(lock::lock(&keys.app)?),
                user: Some(lock::lock(&keys.user)?),
                choices,
            },
        )?;
        self.keep(accounts, None, now)?;
        Ok(self.view())
    }

    /// Rows of accounts that aren't used are taken away at once.
    pub fn choose(&self, choices: Choices) -> Result<View, String> {
        if choices.accounts.keys().any(|id| !is_id(id)) {
            return Err("That isn’t an account at Akahu.".into());
        }
        write(
            &self.settings,
            SETTINGS,
            &Settings {
                choices,
                ..self.settings()
            },
        )?;
        let got = self.got();
        let used = self.used(&got.rows);
        if used.len() < got.rows.len() {
            write(&self.rows, ROWS, &Got { rows: used, ..got })?;
        }
        Ok(self.view())
    }

    fn used(&self, rows: &[Row]) -> Vec<Row> {
        let used = self.settings().choices.accounts;
        let mut out = rows.to_vec();
        out.retain(|r| used.contains_key(&r.account));
        out
    }

    fn keep(
        &self,
        accounts: Vec<Account>,
        rows: Option<Vec<Row>>,
        now: DateTime<Utc>,
    ) -> Result<(), String> {
        let had = self.got();
        let got = Got {
            accounts,
            at: if rows.is_some() {
                Some(now.timestamp_millis())
            } else {
                had.at
            },
            rows: self.used(&rows.unwrap_or(had.rows)),
        };
        write(&self.rows, ROWS, &got)
    }

    /// Gets the balances, and the rows of the accounts that are used. When one of them fails, what there was stays.
    pub fn get(&self, now: DateTime<Utc>) -> Result<View, String> {
        let keys = self
            .keys()
            .ok_or("The tokens for Akahu aren’t on this PC, or this Windows account can’t open them. Paste them again.")?;
        let accounts = self.site.accounts(&keys)?;
        let after = (now - TimeDelta::days(DAYS)).to_rfc3339_opts(SecondsFormat::Millis, true);
        let mut rows = vec![];
        for id in self.settings().choices.accounts.keys() {
            // One that you took away at Akahu.
            if accounts.iter().any(|a| a.id == *id) {
                rows.extend(self.site.rows(&keys, id, &after)?);
            }
        }
        self.keep(accounts, Some(rows), now)?;
        Ok(self.view())
    }

    /// Takes the tokens, the choices and the rows off this PC.
    pub fn forget(&self) -> Result<View, String> {
        remove(&self.settings.join(SETTINGS))?;
        remove(&self.rows.join(ROWS))?;
        Ok(self.view())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        sync::{Arc, Mutex},
    };
    use tempfile::{TempDir, tempdir};

    type Asked = Arc<Mutex<Vec<String>>>;

    /// A stand-in for Akahu, with an account and a card. The account has two pages of rows.
    fn fake() -> (String, Asked) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let site = format!("http://{}", l.local_addr().unwrap());
        let asked = Asked::default();
        let told = asked.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let mut s = s.unwrap();
                let mut lines = BufReader::new(s.try_clone().unwrap())
                    .lines()
                    .map(Result::unwrap);
                let first = lines.next().unwrap();
                let heads: Vec<String> = lines
                    .take_while(|l| !l.is_empty())
                    .map(|l| l.to_lowercase())
                    .collect();
                let has = |h: &str| heads.iter().any(|l| l == h);
                told.lock().unwrap().push(first.clone());
                let is_right = has("x-akahu-id: app_token_madeup")
                    && has("authorization: bearer user_token_madeup");
                let row = |id: &str, amount: f64| json!({ "_id": id, "_account": "acc_1", "date": "2031-01-04T11:00:00.000Z", "amount": amount, "description": "TOWN   COUNCIL", "meta": { "particulars": "Rates", "code": "Rates", "reference": "12" } });
                let (status, body) = if !is_right {
                    ("401 Unauthorized", json!({ "success": false }))
                } else if first.starts_with("GET /v1/accounts ") {
                    let a = json!({ "_id": "acc_1", "name": "Everyday", "status": "ACTIVE", "formatted_account": "00-0000-0000091-00", "connection": { "name": "Sample Bank", "connection_type": "official" }, "balance": { "current": 812.5, "currency": "NZD" }, "refreshed": { "balance": "2031-01-05T01:00:00.000Z", "transactions": "2031-01-05T01:00:00.000Z" } });
                    let b = json!({ "_id": "acc_2", "name": "Card", "status": "INACTIVE", "connection": { "name": "Sample Bank" }, "balance": { "current": -40, "currency": "NZD" } });
                    (
                        "200 OK",
                        json!({ "success": true, "items": [a, b, { "_id": "../x" }] }),
                    )
                } else if first.starts_with("GET /v1/accounts/acc_1/transactions?start=") {
                    if first.contains("cursor=a%2Bb") {
                        (
                            "200 OK",
                            json!({ "items": [row("trans_2", 6200.0)], "cursor": { "next": null } }),
                        )
                    } else {
                        (
                            "200 OK",
                            json!({ "items": [row("trans_1", -310.0), { "_id": "trans_x" }], "cursor": { "next": "a+b" } }),
                        )
                    }
                } else {
                    ("500 Oh no", json!({}))
                };
                let body = body.to_string();
                let _ = write!(
                    s,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        (site, asked)
    }

    fn keeper(dir: &TempDir, site: &str) -> Keeper {
        Keeper::new(
            dir.path().join("settings"),
            dir.path().join("rows"),
            Site::new(Some(site)),
        )
    }

    fn keys(app: &str, user: &str) -> Keys {
        Keys {
            app: app.into(),
            user: user.into(),
        }
    }

    fn uses(some: &[(&str, Table)]) -> Choices {
        Choices {
            accounts: some.iter().map(|(id, t)| ((*id).into(), *t)).collect(),
            ..Choices::default()
        }
    }

    fn now() -> DateTime<Utc> {
        "2031-01-05T02:00:00Z".parse().unwrap()
    }

    fn seen(v: &View) -> Value {
        serde_json::to_value(v).unwrap()
    }

    #[test]
    fn keeps_tokens_only_when_akahu_takes_them() {
        let (dir, (site, asked)) = (tempdir().unwrap(), fake());
        let k = keeper(&dir, &site);
        assert!(
            k.use_keys(&keys("app_token_MADEUP", "nonsense"), now())
                .is_err()
        );
        assert!(
            k.use_keys(&keys("app_token_MADEUP", "user_token_a\r\nX: y"), now())
                .is_err()
        );
        assert!(asked.lock().unwrap().is_empty());
        let why = k
            .use_keys(&keys("app_token_MADEUP", "user_token_WRONG"), now())
            .err()
            .unwrap();
        assert!(why.starts_with("Akahu doesn’t take"));
        assert_eq!(seen(&k.view())["key"], false);

        // Swapped, and with a space that came along.
        let v = seen(
            &k.use_keys(&keys(" user_token_MADEUP", "app_token_MADEUP "), now())
                .unwrap(),
        );
        assert_eq!(
            (&v["key"], &v["at"], v["rows"].as_array().unwrap().len()),
            (&json!(true), &json!(null), 0)
        );
        assert_eq!(
            v["choices"],
            json!({ "accounts": {}, "daily": false, "rows": true, "balance": true })
        );
        assert_eq!(v["accounts"][0]["official"], true);
        assert_eq!(
            (&v["accounts"][1]["works"], &v["accounts"][1]["balance"]),
            (&json!(false), &json!(-40.0))
        );
        assert_eq!(v["accounts"].as_array().unwrap().len(), 2);
        assert!(!v.to_string().contains("MADEUP"));
        let file = fs::read_to_string(dir.path().join("settings").join(SETTINGS)).unwrap();
        assert!(!file.contains("MADEUP"));
    }

    #[test]
    fn asks_for_rows_of_the_chosen_accounts_only() {
        let (dir, (site, asked)) = (tempdir().unwrap(), fake());
        let k = keeper(&dir, &site);
        assert!(k.get(now()).err().unwrap().contains("Paste them again"));
        k.use_keys(&keys("app_token_MADEUP", "user_token_MADEUP"), now())
            .unwrap();
        let v = seen(&k.get(now()).unwrap());
        assert_eq!(v["rows"], json!([]));
        assert!(
            asked
                .lock()
                .unwrap()
                .iter()
                .all(|a| !a.contains("transactions"))
        );

        k.choose(uses(&[("acc_1", Table::Account)])).unwrap();
        let v = seen(&k.get(now()).unwrap());
        assert_eq!(v["at"], now().timestamp_millis());
        assert_eq!(
            v["rows"][0],
            json!({ "id": "trans_1", "account": "acc_1", "date": "2031-01-04T11:00:00.000Z", "amount": -310.0, "what": "TOWN COUNCIL", "shop": "", "note": "Rates 12" })
        );
        assert_eq!(v["rows"][1]["id"], "trans_2");
        assert!(
            asked
                .lock()
                .unwrap()
                .iter()
                .any(|a| a.contains("start=2030-10-05T02"))
        );
        assert!(asked.lock().unwrap().iter().all(|a| a.starts_with("GET ")));

        // It is there again when the tool opens, and gone once the account isn't used.
        assert_eq!(seen(&keeper(&dir, &site).view()), v);
        assert_eq!(seen(&k.choose(uses(&[])).unwrap())["rows"], json!([]));
        assert!(k.choose(uses(&[("../x", Table::Card)])).is_err());
    }

    #[test]
    fn keeps_what_there_was_when_akahu_fails() {
        let (dir, (site, _)) = (tempdir().unwrap(), fake());
        let k = keeper(&dir, &site);
        k.use_keys(&keys("app_token_MADEUP", "user_token_MADEUP"), now())
            .unwrap();
        k.choose(uses(&[("acc_1", Table::Account)])).unwrap();
        let had = seen(&k.get(now()).unwrap());
        // The stand-in has no rows for the second one.
        k.choose(uses(&[("acc_1", Table::Account), ("acc_2", Table::Card)]))
            .unwrap();
        assert!(k.get(now()).err().unwrap().contains("error 500"));
        assert_eq!(seen(&k.view())["rows"], had["rows"]);
        // One that isn't at Akahu any more is passed over.
        k.choose(uses(&[("acc_1", Table::Account), ("acc_9", Table::Card)]))
            .unwrap();
        assert_eq!(seen(&k.get(now()).unwrap())["rows"], had["rows"]);
        let off = seen(&k.forget().unwrap());
        assert_eq!(
            (&off["key"], &off["accounts"], &off["at"]),
            (&json!(false), &json!([]), &json!(null))
        );
        assert_eq!(
            fs::read_dir(dir.path().join("settings")).unwrap().count(),
            0
        );
        k.forget().unwrap();
    }

    #[test]
    fn goes_to_akahu_and_nowhere_else() {
        let (dir, k) = (tempdir().unwrap(), |s: &str| Site::new(Some(s)));
        for s in [
            "https://example.com",
            "http://127.0.0.1:80@example.com",
            "http://127.0.0.1:x",
        ] {
            assert!(!format!("{:?}", keeper(&dir, s).site.address()).contains("example"));
        }
        assert_eq!(k("http://127.0.0.1:81/").address(), "http://127.0.0.1:81");
        assert_eq!(Site::new(None).address(), "https://api.akahu.io");
    }
}
