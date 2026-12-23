# Finance Tool

A Windows app for bank statements and monthly totals. It reads the statements you download from
your bank and Wise, adds only the rows that are new, suggests a category for each one, and adds up
every category by month.

Google Sheets is still the master. The tool copies new rows in the sheet's own column order for you to
paste, then compares every monthly total with a fresh copy of the sheet.

## Your files

| What | Where |
| --- | --- |
| Master file | `Finance master.json`, in a folder you choose. In Dropbox, every PC has it. |
| Backups | The `backups` folder next to it: how the file was at the start of each day. The last 30 are kept, and the first of every month. |
| Statement downloads | Wherever you save them. The tool reads them and never changes them. |
| Which folders to use | `%APPDATA%\app.financetool.desktop\settings.json`, on each PC. |

The tool never goes online.

## How it fits together

- `src/model/` has everything about rows, months and categories, as pure functions with tests:
  reading statements (`statements.ts`, `wise.ts`), suggesting categories (`suggest.ts`), the master
  file (`book.ts`), monthly totals (`totals.ts`), reading a copy of the sheet (`googleCopy.ts`,
  `xlsx.ts`), and the way there and back (`googleSync.ts`, `compare.ts`).
- `src/app/session.ts` holds the open file, saves it a second after each change and can undo. The
  screens next to it only draw what it holds.
- `src/files/computer.ts` lists what the tool needs from the PC. `tauri.ts` is the Windows version
  and `demo.ts` a made-up one in memory, for the browser and the tests.
- `src-tauri/` is the window, in Rust: finding folders, reading files, saving, backups, dialogs.
- `src/sample/` makes the made-up data that tests and pictures use.

## Rules it keeps

- A row is known by its table, the bank's own id and the amount, so overlapping downloads never add
  a row twice.
- When a fresh copy of the sheet is loaded, the sheet is right. Rows that are in the sheet can only be
  changed there.
- A category that the tool filled in doesn't count as evidence for later rows until it is in the sheet.
- A save never replaces a version of the master file that this PC hasn't seen. You choose which one to
  keep, and the other one goes into the backups folder.

## Commands

```sh
npm install
npm run dev     # the screens in a browser, with made-up data
npm test        # the model and the session
npm run build
npx tauri dev   # the real window (needs Rust)
cargo test --manifest-path src-tauri/Cargo.toml
```

`.github/workflows/desktop.yml` runs all of this, builds the Windows installer, and tries the built app
on made-up files (`scripts/try-window.ts`). The installer is under Artifacts on the workflow's page.
