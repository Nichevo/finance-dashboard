# Finance dashboard

A personal finance dashboard, built as an installable web app (PWA) that runs on
Android, iPad, Windows and Mac.

**This repository contains code and made-up sample data only.** Real figures live
in a private Google Sheet and are read directly by each device after Google sign-in.
See [SECURITY.md](SECURITY.md) for the rules that keep personal data out of this repo,
and [docs/setup.md](docs/setup.md) to set up Google, hosting and install the app.

## How it fits together

- `src/google/` signs in with Google (read-only) and reads every tab of the sheet.
- `src/sample/` generates fake data used for development, tests and the demo mode.
- `src/model/` holds the calculations as pure functions of (data, assumptions).
  Each adjustable input is an `AssumptionDef` with a range and step; defaults can be
  overridden from an optional `Assumptions` tab (columns `Key`, `Value`) in the sheet.
- `src/components/` draws the charts and the scenario sliders. Named scenarios are saved
  on the device and can be compared on the same chart.

## Commands

```sh
npm install     # installs dependencies and enables the privacy pre-commit hook
npm run dev     # local dev server with sample data
npm test        # calculation tests
npm run build   # production build into dist/
npm run check:private  # scan all tracked files and history for blocklisted terms
```
