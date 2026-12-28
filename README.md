# Finance dashboard

A personal finance dashboard, built as an installable web app (PWA) that runs on
Android, iPad, Windows and Mac.

**This repository contains code and made-up sample data only.** Real figures live
in a private Google Sheet and are read directly by each device after Google sign-in.
See [SECURITY.md](SECURITY.md) for the rules that keep personal data out of this repo,
and [docs/setup.md](docs/setup.md) to set up Google, hosting and install the app.

`desktop/` holds a second app, the **Finance Tool** for Windows: bank statements, monthly totals
and forecasts, kept in your own file. It has its own [README](desktop/README.md).

## How it fits together

- The sheet has an **AppConfig** tab that lists which columns the app reads, found by
  header text so inserting columns never breaks anything ([docs/appconfig.md](docs/appconfig.md)).
- `src/data/` loads AppConfig, then each tab's header row, then only the listed columns
  (`load.ts`), and turns them into month and year rows (`ledger.ts`). The same code runs
  against Google (`src/google/sheets.ts`) and the made-up sample (`src/sample/`).
- `src/model/` holds the calculations as pure functions with tests: the money flow
  (`flow.ts`), the Home summary, "what changed since last month" and sheet health
  (`home.ts`), one year on one page (`yearPage.ts`), and the scenario engine for the Future tab (`scenario.ts`).
- `src/charts/sankey.ts` lays out the money flow; `src/components/` draws the screens.
- `src/cache.ts` keeps one offline copy per device (More → Clear offline data).
- `src/data/load.ts` reads the sheet in three round trips the first time; after that it asks for everything in one round trip using the columns found last time, and only reads step by step again if the AppConfig tab or a header row changed. An unchanged sheet does not redraw the screens.

## Commands

```sh
npm install     # installs dependencies and enables the privacy pre-commit hook
npm run dev     # local dev server with sample data
npm test        # calculation tests
npm run build   # production build into dist/
npm run check:private  # scan all tracked files and history for blocklisted terms
```
