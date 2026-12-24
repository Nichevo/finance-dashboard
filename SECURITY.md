# Security and privacy rules

This repository is private, but it is still treated as if it could be seen by
anyone. **It holds code and made-up sample data only.**

## Never commit

- Real financial figures, exports of the real sheet, bank statements, screenshots of real data.
- The owner's name, email address, or anything else that identifies them.
- The real spreadsheet ID or link, the OAuth client ID, the custom domain.
- Passwords, API keys, tokens or `.env` files.

## Where things live instead

| Thing | Where it lives |
| --- | --- |
| Financial data | The private Google Sheet. Each device reads it directly after Google sign-in. Each device keeps one offline copy of the last read in its own IndexedDB (More → Clear offline data removes it). |
| Which columns the app reads | The `AppConfig` tab inside the sheet (see `docs/appconfig.md`). Real header names never go in this repo. |
| Spreadsheet ID | Cloudflare Pages environment variable `VITE_DEFAULT_SHEET` (optional, so every device opens it), or typed into More on a device and stored in that browser only. |
| Google OAuth client ID | Cloudflare Pages environment variable `VITE_GOOGLE_CLIENT_ID` (and `.env.local` for local dev, which is git-ignored). |
| Custom domain, Access policy | Cloudflare dashboard. |
| Saved scenarios, ticks, what-if settings | localStorage on each device; optionally synced through a Dropbox **App folder** (More → Sync between devices). Only those stores go to Dropbox, never sheet data, the sheet ID or the Google token. |
| Dropbox app key | Cloudflare Pages environment variable `VITE_DROPBOX_APP_KEY` (optional). No app secret is used (PKCE). |
| Finance Tool's master file | `Finance master.json` and its `backups` folder, in a folder you choose (normally Dropbox). It has every bank row in it. The tool never goes online: Dropbox does the syncing. |
| Finance Tool's spare backup | Copies of the master file and the spreadsheet, in another folder you choose, such as one on a NAS at home. They aren't encrypted, so keep that folder to yourself. |
| Finance Tool's spreadsheet copy | `Finance spreadsheet.xlsx`, next to the master file, with the same rows in it. |
| Finance Tool's folders | `%APPDATA%\app.financetool.desktop\settings.json` on each PC. |
| Which prices the Finance Tool needs | `%LOCALAPPDATA%\MarketMonitor prices` on each PC: only symbols of shares and exchange rates, for MarketMonitor, which looks them up. Never how many there are or what they are worth. |
| Personal blocklist | `~/.config/finance-dashboard/blocklist.txt` on your own computer. |

## Guards

1. **Ignore rules** (`.gitignore`) exclude `.env*`, data folders and spreadsheet/statement file types.
2. **Commit identity**: commits use the GitHub username and the GitHub *noreply* email.
   In GitHub → Settings → Emails, tick "Keep my email addresses private" and
   "Block command line pushes that expose my email". Per repo:
   ```sh
   git config user.name  "<github-username>"
   git config user.email "<id>+<github-username>@users.noreply.github.com"
   ```
3. **Pre-commit hook** (`scripts/check-private.sh`, enabled by `npm install`) blocks a commit if:
   - the commit email is not a noreply address,
   - a data or secret file is staged (even with `git add -f`),
   - any line in your personal blocklist appears in the change,
   - `gitleaks` (if installed) finds a secret.
4. **CI** (`.github/workflows/ci.yml`) re-checks commit emails and runs gitleaks on every push and pull request.

### Personal blocklist

Create the file outside the repo, one term per line (case-insensitive). Put in
your full name, surname, email addresses, the spreadsheet ID, account numbers,
your custom domain, and anything else that would identify you:

```sh
mkdir -p ~/.config/finance-dashboard
nano ~/.config/finance-dashboard/blocklist.txt
```

Run `npm run check:private` at any time to scan every tracked file and the commit history.

## In the Finance Tool (`desktop/`)

- It has no network access: the window may only talk to the app itself (Content-Security-Policy in
  `desktop/src-tauri/tauri.conf.json`), and the Rust side has no code that goes online.
- The screens can only read files that the app listed for them (statement folders and Downloads) or that you
  chose yourself. Only the master file, its backups, the spreadsheet copy, the spare backup of both, this PC's settings
  and the list of symbols that need a price are ever written. That list can only hold symbols: the Rust side checks each of them.
- Tests, the browser demo and the check on GitHub's Windows PC use made-up data (`desktop/src/sample/`).

## In the app

- Google access is **read-only** (`spreadsheets.readonly`); the app cannot change the sheet.
- The Google token is read-only and expires after about an hour. It is kept in localStorage until it
  expires, so reloading the app doesn't reopen Google's popup; signing out removes it.
- Sheet data is never written to the service-worker cache or to localStorage. The offline copy lives in
  IndexedDB on that device only, is tied to the sheet ID, and is removed by "Clear offline data" or
  "Sign out and forget this device's settings".
- The app only reads the columns listed in the `AppConfig` tab, not the whole spreadsheet.
- Response headers (`public/_headers`) set a strict Content-Security-Policy that only allows
  connections to Google sign-in, the Sheets API, Wikipedia (company descriptions) and (for the optional sync) the Dropbox API, and tell
  search engines not to index the site.
- Investments → Companies drill-down looks up public information by the company's name or ticker only
  (never amounts): SEC figures and annual reports through the site's own `/api/sec` function
  (`functions/api/sec`, a pass-through limited to three SEC endpoints, behind Cloudflare Access), and a
  description from Wikipedia's public API, and headlines from Google News' (or, as a fallback, Bing News') public RSS search through
  the site's `/api/news` function (a short search phrase only), and share prices (with dividends and splits) from Yahoo Finance (or Stooq)
  through the site's `/api/price` function (a ticker and a range only; Investments → Companies → Market update and the Home
  "big share price moves" alert use the same function for index, exchange-rate and company symbols), Yahoo's yearly and half-year company figures and P/E ratios through `/api/fundamentals` (a ticker only),
  and Yahoo's symbol search through
  `/api/lookup` (the company name only) to guess a missing ticker. The SEC asks callers to identify themselves: set the Pages
  variable `SEC_USER_AGENT` (e.g. "Home dashboard" plus a contact email); it is never committed.
- Investments → Platforms works out platform fees and switching costs on the device from the holdings and the
  Platform fees tab (or built-in public fees). It makes no network calls; its source links just open the platforms' own pages.
- The optional Dropbox sync uses App folder access only. Its refresh token is kept in that device's
  localStorage; More → Disconnect (or signing out and forgetting the device) revokes and removes it.
- Privacy mode (Hide amounts, top of every screen) hides dollar amounts on screen for showing the app
  to someone or using it in public. It is a screen setting only, not a security control.
- Cloudflare Access only lets the owner's email load the site at all.
