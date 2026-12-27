//! Locks the tokens before they are written down. Windows does that with your own sign-in, so that another account on this
//! PC, or somebody with a copy of the file, can't use them.

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
    if !s.is_ascii() || !s.len().is_multiple_of(2) {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok())
        .collect()
}

pub fn lock(plain: &str) -> Result<String, String> {
    keep(plain.as_bytes(), true)
        .map(|b| hex(&b))
        .ok_or_else(|| "Windows couldn’t lock the tokens, so they weren’t kept.".into())
}

/// Nothing when it was locked by another account, or on another PC.
pub fn open(locked: &str) -> Option<String> {
    String::from_utf8(keep(&from_hex(locked)?, false)?).ok()
}

#[cfg(windows)]
fn keep(bytes: &[u8], is_locking: bool) -> Option<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
        },
    };
    let from = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(bytes.len()).ok()?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut to = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // SAFETY: `from` points at `bytes`, which Windows only reads and which outlives the call. When it says that it worked,
    // `to` has memory of that length, which is copied and then given back once.
    unsafe {
        let flags = CRYPTPROTECT_UI_FORBIDDEN;
        let worked = if is_locking {
            CryptProtectData(&from, null(), null(), null(), null(), flags, &mut to)
        } else {
            CryptUnprotectData(&from, null_mut(), null(), null(), null(), flags, &mut to)
        };
        if worked == 0 || to.pbData.is_null() {
            return None;
        }
        let out = std::slice::from_raw_parts(to.pbData, to.cbData as usize).to_vec();
        LocalFree(to.pbData.cast());
        Some(out)
    }
}

/// The tool is only used on Windows. Elsewhere, for the tests, nothing is locked.
#[cfg(not(windows))]
#[expect(clippy::unnecessary_wraps)]
fn keep(bytes: &[u8], _is_locking: bool) -> Option<Vec<u8>> {
    Some(bytes.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_what_it_locked() {
        let locked = lock("user_token_MADEUP").unwrap();
        assert!(!locked.contains("MADEUP"));
        assert_eq!(open(&locked).as_deref(), Some("user_token_MADEUP"));
        assert_eq!(open("zz"), None);
        assert_eq!(open("é"), None);
    }

    #[cfg(windows)]
    #[test]
    fn windows_really_locks_it() {
        let locked = lock("user_token_MADEUP").unwrap();
        assert!(!locked.contains(&hex(b"MADEUP")));
        assert_eq!(open(&hex(b"user_token_MADEUP")), None);
    }
}
