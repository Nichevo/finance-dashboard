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
| Financial data | The private Google Sheet. Each device reads it directly after Google sign-in. Held in memory only. |
| Spreadsheet ID | Typed into the app's Settings screen; stored in that device's browser only. |
| Google OAuth client ID | Cloudflare Pages environment variable `VITE_GOOGLE_CLIENT_ID` (and `.env.local` for local dev, which is git-ignored). |
| Custom domain, Access policy | Cloudflare dashboard. |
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

## In the app

- Google access is **read-only** (`spreadsheets.readonly`); the app cannot change the sheet.
- The Google token is kept in memory only and expires after about an hour.
- Sheet data is never written to the service-worker cache or to local storage.
- Response headers (`public/_headers`) set a strict Content-Security-Policy that only allows
  connections to Google sign-in and the Sheets API, and tell search engines not to index the site.
- Cloudflare Access only lets the owner's email load the site at all.
