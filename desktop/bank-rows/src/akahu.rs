//! What is asked of Akahu: which accounts there are, and the rows of the ones that were chosen. Both only read.
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ureq::Agent;

use crate::kept::Keys;

/// Rows come a hundred at a time. Far more than three months of any account.
const MOST_PAGES: usize = 60;
const LONGEST: u64 = 20_000_000;

pub struct Site {
    api: String,
    is_stand_in: bool,
}

/// An account that Akahu can see.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Account {
    pub id: String,
    /// The bank, and what the account is called there.
    pub bank: String,
    pub name: String,
    /// Its number, or what the bank shows of a card's number.
    pub number: String,
    pub currency: String,
    /// What is in it. Less than 0 is owed.
    pub balance: Option<f64>,
    /// When Akahu last asked the bank for the balance and for the rows, as Akahu writes it.
    pub balance_at: Option<String>,
    pub rows_at: Option<String>,
    /// False when the bank doesn't let Akahu in any more.
    pub works: bool,
    /// True when you gave access at the bank itself, false when Akahu signs in as you. Missing when Akahu doesn't say.
    pub official: Option<bool>,
}

/// A row, as Akahu has it. Money that goes out is less than 0, also on a card.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Row {
    pub id: String,
    pub account: String,
    pub date: String,
    pub amount: f64,
    pub what: String,
    /// The shop, when Akahu recognised it.
    pub shop: String,
    /// What was written with a payment: particulars, code and reference.
    pub note: String,
}

fn text(v: &Value) -> String {
    let s = v.as_str().unwrap_or_default();
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn maybe(v: &Value) -> Option<String> {
    v.as_str().map(str::to_string)
}

/// Akahu's ids go into addresses, so nothing else may be in them.
pub fn is_id(s: &str) -> bool {
    s.len() < 100
        && s.starts_with("acc_")
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn read_account(a: &Value) -> Option<Account> {
    let id = a["_id"].as_str().filter(|id| is_id(id))?;
    Some(Account {
        id: id.into(),
        bank: text(&a["connection"]["name"]),
        name: text(&a["name"]),
        number: text(&a["formatted_account"]),
        currency: maybe(&a["balance"]["currency"]).unwrap_or_else(|| "NZD".into()),
        balance: a["balance"]["current"].as_f64(),
        balance_at: maybe(&a["refreshed"]["balance"]),
        rows_at: maybe(&a["refreshed"]["transactions"]),
        works: a["status"].as_str() != Some("INACTIVE"),
        official: a["connection"]["connection_type"]
            .as_str()
            .map(|t| t == "official"),
    })
}

fn read_row(r: &Value, account: &str) -> Option<Row> {
    let written = ["particulars", "code", "reference"].map(|k| text(&r["meta"][k]));
    let mut note: Vec<String> = vec![];
    for w in written {
        if !w.is_empty() && !note.contains(&w) {
            note.push(w);
        }
    }
    Some(Row {
        id: r["_id"].as_str()?.into(),
        account: account.into(),
        date: r["date"].as_str()?.into(),
        amount: r["amount"].as_f64()?,
        what: text(&r["description"]),
        shop: text(&r["merchant"]["name"]),
        note: note.join(" "),
    })
}

/// Why Akahu didn't answer, in words that help.
fn refused(status: u16) -> String {
    match status {
        400 | 401 | 403 => "Akahu doesn’t take these two tokens. Copy them again from your page at Akahu.".into(),
        404 => "Akahu doesn’t know this account any more. Look at your accounts at Akahu, and choose again here.".into(),
        429 => "Akahu was asked too often. Try again in an hour.".into(),
        _ => format!("Akahu answered with error {status}. Try again later."),
    }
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
            api: here.unwrap_or_else(|| "https://api.akahu.io".into()),
        }
    }

    #[cfg(test)]
    pub fn address(&self) -> &str {
        &self.api
    }

    fn agent(&self) -> Agent {
        let config = Agent::config_builder()
            .http_status_as_error(false)
            // The tokens never go along to another address.
            .max_redirects(0)
            .timeout_connect(Some(Duration::from_secs(15)))
            .timeout_global(Some(Duration::from_secs(45)))
            .user_agent("finance-tool");
        if self.is_stand_in {
            config.proxy(None).build().into()
        } else {
            config.https_only(true).build().into()
        }
    }

    fn ask(
        &self,
        agent: &Agent,
        keys: &Keys,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<Value, String> {
        let mut ask = agent
            .get(format!("{}/v1/{path}", self.api))
            .header("Accept", "application/json")
            .header("X-Akahu-Id", &keys.app)
            .header("Authorization", format!("Bearer {}", keys.user));
        for (name, value) in query {
            ask = ask.query(name, value);
        }
        let mut answer = ask
            .call()
            .map_err(|e| format!("Akahu couldn’t be reached: {e}"))?;
        let status = answer.status().as_u16();
        if status != 200 {
            return Err(refused(status));
        }
        let text = answer
            .body_mut()
            .with_config()
            .limit(LONGEST)
            .read_to_string()
            .map_err(|e| format!("Akahu’s answer broke off: {e}"))?;
        serde_json::from_str(&text).map_err(|_| "Akahu’s answer couldn’t be read.".into())
    }

    pub fn accounts(&self, keys: &Keys) -> Result<Vec<Account>, String> {
        let answer = self.ask(&self.agent(), keys, "accounts", &[])?;
        let items = answer["items"]
            .as_array()
            .ok_or("Akahu’s list of accounts couldn’t be read.")?;
        Ok(items.iter().filter_map(read_account).collect())
    }

    /// The rows of an account after this time, which is written the way that Akahu does it.
    pub fn rows(&self, keys: &Keys, account: &str, after: &str) -> Result<Vec<Row>, String> {
        if !is_id(account) {
            return Err("That isn’t an account at Akahu.".into());
        }
        let agent = self.agent();
        let path = format!("accounts/{account}/transactions");
        let mut out = vec![];
        let mut next: Option<String> = None;
        for _ in 0..MOST_PAGES {
            let mut query = vec![("start", after)];
            if let Some(cursor) = &next {
                query.push(("cursor", cursor));
            }
            let answer = self.ask(&agent, keys, &path, &query)?;
            let items = answer["items"]
                .as_array()
                .ok_or("Akahu’s rows couldn’t be read.")?;
            out.extend(items.iter().filter_map(|r| read_row(r, account)));
            next = maybe(&answer["cursor"]["next"]);
            if next.is_none() {
                return Ok(out);
            }
        }
        // Half of the rows would look like all of them.
        Err(
            "Akahu has far more rows than three months should have, so none of them were taken."
                .into(),
        )
    }
}
