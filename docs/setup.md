# Setup guide

About 20 minutes in total. Nothing in these steps is committed to the repo.

## 1. Google: allow the app to read your sheet (about 10 minutes)

1. Open <https://console.cloud.google.com/> signed in with the Google account that owns the sheet.
2. Create a new project with a plain name such as `dashboard`.
3. **APIs & Services → Library**: search for **Google Sheets API** and click **Enable**.
4. **Google Auth Platform** (or "OAuth consent screen"):
   - **Branding**: app name `Dashboard`; support and developer email = your own email (this stays in Google).
   - **Audience**: user type **External**, publishing status **Testing**. Under **Test users**, add your own Google address. Only test users can sign in.
   - **Data access**: add the scope `.../auth/spreadsheets.readonly`.
5. **Clients → Create client**: type **Web application**. Under **Authorised JavaScript origins** add:
   - your dashboard address, e.g. `https://<your-subdomain>.<your-domain>`
   - `http://localhost:5173` (only needed for local development)
6. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). You'll paste it into Cloudflare in step 2.
   There is no client secret in this setup; if Google shows one, ignore it and never save it anywhere.

## 2. Cloudflare Pages: host the app (about 5 minutes)

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Authorise GitHub for **only** the `finance-dashboard` repository.
3. Build settings: framework **None**, build command `npm run build`, output directory `dist`.
4. **Environment variables** (Production and Preview): `VITE_GOOGLE_CLIENT_ID` = the client ID from step 1.6,
   `NODE_VERSION` = `22`, and `CANONICAL_HOST` = your dashboard subdomain (e.g. `dashboard.example.com`).
   `CANONICAL_HOST` makes the project's `<project>.pages.dev` address redirect to the gated subdomain
   (`functions/_middleware.js`), so that address can't be used to get round Cloudflare Access.
   Optional: `VITE_DEFAULT_SHEET` = your sheet's link (or ID). Every device then opens that sheet
   after the Google sign-in, without pasting the link in More. Like the client ID it is built into the
   app, which only loads behind Cloudflare Access, and the sheet itself still needs your Google sign-in.
   Retry the latest deployment after adding it, because the value is built in.
5. Deploy. Then **Custom domains → Set up a domain** and add a plain subdomain of your existing domain.
   Your other app on the main domain is not affected.

## 3. Cloudflare Access: only you can load the site (about 5 minutes)

1. Cloudflare **Zero Trust → Access → Applications → Add an application → Self-hosted**.
2. Application domain: your dashboard subdomain. (The `<project>.pages.dev` address redirects here
   once `CANONICAL_HOST` is set.)
3. Policy: **Allow**, include **Emails** = your email address. Session duration: e.g. 1 month.
4. In the Pages project → **Settings → General → Preview access**, click **Restrict previews** so preview builds need the login too.

## 4. Install on each device

- **Android (Chrome)**: open the address → menu ⋮ → **Install app** / **Add to Home screen**.
- **iPad (Safari)**: open the address → Share → **Add to Home Screen**.
- **Windows / Mac (Chrome or Edge)**: open the address → the install icon in the address bar.

Open the app → **Settings** → paste your sheet's link → **Use my sheet** → sign in with Google.

**No new version on a phone?** The app on a device opens without the Access login, and once that login runs out, new versions can't come in.
The app then says so at the top, with **Log in again**. A version from before January 2027 can't do that: in Chrome, choose ⋮ → **Settings** →
**Site settings** → **All sites** → the app's address → **Delete data**, then open the address and log in. That also removes what is only kept on that
device, such as saved scenarios. A longer session under Access → the application → **Session Duration** makes it rarer.

## 5. Optional: sync between devices with Dropbox (about 5 minutes)

Saved scenarios, Status ticks and what-if settings are kept on each device. To keep them the same
everywhere, connect a Dropbox app folder. The sheet stays read-only, and the app never sends sheet data, the sheet link or
the Google sign-in to Dropbox. What you type in the app for the Finance Tool does go there, under lock (see below).

1. [Dropbox App Console](https://www.dropbox.com/developers/apps) → **Create app** → **Scoped access** →
   **App folder** → any name. The app can then only see `Apps/<name>/` in your Dropbox.
2. **Permissions** tab: tick `files.content.read` and `files.content.write`, then **Submit**.
3. **Settings** tab: copy the **App key** (not the secret; the app never needs the secret). No redirect URI is needed.
4. Cloudflare Pages → Settings → Environment variables: `VITE_DROPBOX_APP_KEY` = the app key, for **Production**. Retry the latest production deployment: a key only
   counts in versions that are published after it. Then get that version on each device: More → **This version of the app** →
   **Look for a new version** → **Update**.
5. On each device: More → **Sync between devices** → **Connect Dropbox** → allow → paste the code it shows.

The app syncs when it opens, when you come back to it, and when you switch away. More → Disconnect removes the sign-in from that device.

### Figures from the Finance Tool instead of Google

The app can show the figures of the Finance Tool on your PC (`desktop/README.md`), without Google. This goes through the same
Dropbox folder, so do the steps above first, on at least one device.

1. In the tool: load a fresh copy of the sheet on the **Google** screen. Then **Settings** → **The copy for your app** →
   **Use the app's folder in Dropbox**. Load the other workbooks that it lists there too.
2. **Copy** the key, and keep it in your password manager.
3. On each device: More → **Finance Tool on your PC** → paste the key → **Save the key** → **Show the tool's figures**.

Home then has **Type something in**: a planned cost, what something is worth, or a note. It goes to the tool as a locked file
in the same Dropbox folder, and waits on **This month** until you say yes to it. Without a connection it stays on the device
and goes later.

The same place switches back to the Google sheet. Both keep an offline copy on the device, so switching needs no new sign-in
until you want newer figures from Google.

## 6. Company drill-down (about 1 minute)

Investments → Companies → tap a company shows what it does, its revenue and profit over the years,
simple checks, what changed in the latest year, recent announcements and news, and links to its annual
reports. Which companies appear is up to you: see `company_top_count`, `company_platforms` and the
`watchlist` dataset in `docs/appconfig.md`. Figures come from the SEC (US-listed companies and others that file
there), through the site's own `/api/sec` function. In Cloudflare Pages → Settings → Environment
variables, add `SEC_USER_AGENT` = a name and contact email, e.g. `Home dashboard you@example.com`
(the SEC asks every caller for one), then retry the latest deployment. Add a `Ticker` column to the
top-companies tab (e.g. `NVDA`) to match companies exactly; otherwise the name is matched.

The SEC refuses requests for its company list from Cloudflare's shared servers, so the build saves a
copy of that list (`scripts/sec-tickers.mjs`, using the same variable) and the app reads that instead.
The variable only reaches the site after a new deployment: after adding or changing it, go to
Deployments → the latest production deployment → ⋯ → Retry deployment. If it is missing or has no
email address, the drill-down says so instead of showing figures; a 403 means the SEC refused the
name it was sent. Headlines come from Google News, or from Bing News when Google refuses requests
from Cloudflare's servers (it often answers those with a 503).
NZX, ASX and other companies the SEC doesn't cover get their yearly figures from Yahoo Finance
(`/api/fundamentals`, ticker only), usually the last four years; the same charts and checks apply.
Share prices (1, 5 or 10 years) come from Yahoo Finance's public chart data through the site's
`/api/price` function, or Stooq for US tickers if Yahoo refuses. Without a `Ticker`, the app uses the SEC's
match for US companies, or guesses one from the name with Yahoo Finance's symbol search (`/api/lookup`),
preferring the NZX for NZ companies and the ASX for Australian ones, and marks it "(guessed)". Add a
`Ticker` (e.g. `ABC.NZ`, `XYZ.AX`) when a guess is wrong.

## Local development

```sh
npm install                 # also enables the pre-commit hook
cp .env.example .env.local  # optional: add your client ID to try Google sign-in locally
npm run dev                 # runs on http://localhost:5173 with sample data
npm test
```
