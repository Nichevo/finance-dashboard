# Finance Tool

A Windows app for bank statements, monthly totals and forecasts. It reads the statements you download from
your bank and Wise, adds only the rows that are new, suggests a category for each one, and adds up
every category by month. The planning table has those totals and the forecasts after them in one place, to
type into like a sheet. The holdings table does the same for what you own and owe, and says what it returned.

Google Sheets is still the master. The tool copies new rows, changed forecasts and new values in the sheet's own
order for you to paste, then compares every figure with a fresh copy of the sheet.

## Your files

| What | Where |
| --- | --- |
| Master file | `Finance master.json`, in a folder you choose. In Dropbox, every PC has it. |
| Backups | The `backups` folder next to it: how the file was at the start of each day. The last 30 are kept, and the first of every month. |
| Spreadsheet copy | `Finance spreadsheet.xlsx`, next to the master file: every row, the planning table with its groups, totals and forecasts as simple formulas, and what you own and owe with its returns. It is made again when you leave or close the tool after a change. |
| Statement downloads | Wherever you save them. The tool reads them and never changes them. |
| Which folders to use | `%APPDATA%\app.financetool.desktop\settings.json`, on each PC. |

The tool never goes online.

The spreadsheet copy is the way out. It opens in LibreOffice, Excel and Google Sheets, and its last tab says
how to carry on in it without the tool. If you change it yourself, the tool leaves it alone and makes its
next copy under another name.

## The planning table

Months go down, and the sheet's groups go across, each with its total in front of its categories. Months that
are over are orange and have what the bank rows come to. The ones after them are green and have forecasts.

- Click a cell and type. A forecast is a number, a sum such as `17.5*2*4`, or a rule: `last year`,
  `last month*1.02`, `3 months ago`, `average 12`. Arrow keys, copy, paste, fill down (Ctrl+D or the small
  square) and undo work as in a sheet.
- The rows are years or months, and the columns are groups or categories. Years and groups also fold away one
  by one, and the rows with year totals and budgets can be hidden.
- Each year has a budget row to type into. When the rows are years, a year's total can be typed as well, and is
  spread over the months of it that are still ahead.
- A column hides by itself when nothing goes on in it any more: no figures for twelve months, no forecasts and
  no budget. Right-click a heading to hide or show one yourself, or tick **Hidden columns** to see them all.
- Expense types, such as needs and wants, add up categories from every group. The ✎ beside them opens the
  list of categories, to tick what each type counts.
- Percentages of income and averages stand beside the totals. You choose what they are about, and over how
  many months.
- **+ Add** makes a category, a group, an expense type, a percentage or the next year. The forecasts of that year
  go on like those of the year before, without the costs that only come once.
- Drag a heading to another group, or a group's name to another place. Right-click one to change its name
  or group.

## The holdings table

This one has what every investment, loan and account was worth on one day of each month, such as the 21st. The
colours are those of the planning table: orange is what it was worth, green is a forecast.

- Type what something is worth, or a sum such as `=1200+350` or `=849/USD`. What you owe has a minus in front.
- The figures are the values, what was paid in, the gain or the return. The rows at the bottom have the last three
  up to now, and how much you expect each of them to grow in a year.
- A forecast is the month before, with its expected growth and what the plan pays in. You can type over it.
- The line above the table says how a figure came about, such as how much was paid in and how much it grew.
- The ✎ beside a name opens what it is: an investment, a loan, an account, or something that doesn't count in your
  wealth, and which columns of the plan pay into it.
- **+ Add** makes another one. One without anything in it for a year hides by itself, like a column of the plan.

## How it fits together

- `src/model/` has everything about rows, months and categories, as pure functions with tests:
  - statements (`statements.ts`, `wise.ts`), categories for them (`suggest.ts`, `work.ts`), the master file
    (`book.ts`) and the bank rows added up (`totals.ts`)
  - planning: rules (`linear.ts`, `entry.ts`), every figure (`figures.ts`), typing (`planEdit.ts`), another
    year (`planYears.ts`), new categories and groups and moving them (`shape.ts`), expense types
    (`planTypes.ts`), percentages (`measures.ts`), hidden columns (`planHide.ts`), and what the table shows
    (`planTable.ts`, `planDrop.ts`)
  - holdings: every value and forecast, and what was paid in (`holdings.ts`), returns (`returns.ts`), typing
    (`worthEntry.ts`, `holdingEdit.ts`), and what the table shows (`holdingsTable.ts`)
  - the Google sheet: reading a copy (`xlsx.ts`, `googleCopy.ts`, `planTab.ts`, `planFormula.ts`,
    `holdingsTab.ts`), the way there and back (`googleSync.ts`, `planToGoogle.ts`, `holdingsToGoogle.ts`) and
    comparing (`compare.ts`)
  - the spreadsheet copy (`spreadsheet.ts`, `holdingsCopy.ts`, `copyParts.ts`, `makeXlsx.ts`)
- `src/app/session.ts` holds the open file, saves it a second after each change and can undo. The
  screens next to it only draw what it holds. `Grid.tsx` is the table that works like a sheet, and knows
  nothing about money. `holdingWords.ts` puts the figures of the holdings table into words.
- `src/files/computer.ts` lists what the tool needs from the PC. `tauri.ts` is the Windows version
  and `demo.ts` a made-up one in memory, for the browser and the tests.
- `src-tauri/` is the window, in Rust: finding folders, reading files, saving, backups, dialogs.
- `src/sample/` makes the made-up data that tests and pictures use.

## Rules it keeps

- A row is known by its table, the bank's own id and the amount, so overlapping downloads never add
  a row twice.
- When a fresh copy of the sheet is loaded, the sheet is right. Rows that are in the sheet can only be
  changed there.
- A figure is the month's bank rows, plus whatever the sheet's own planning formula adds to them. A figure
  that was typed over the formula counts instead of the rows.
- A month is over once the sheet has its totals, or the statements of both banks reach its last day.
- Totals add up what the sheet's own totals do. A forecast that the sheet works out in a way that the tool
  can't follow, such as from another tab, keeps the number that the sheet had.
- What is typed into the planning table stays until a fresh copy of the sheet has it. When the same cell was
  changed in the sheet as well, the sheet's version stays, and the tool says so.
- How the plan is arranged here stays too. A fresh copy of the sheet doesn't undo a new category, another
  name or another group, and what goes to the sheet has the names that it uses.
- However a plan is rearranged, what is left over never changes, and no total counts anything twice. Totals
  count a hidden column like any other.
- A percentage goes over the months up to the one that it stands beside, and in the row of a year over that year.
- A year that was added here stays until the sheet has its months. The sheet's forecasts count from then on, except
  where something else was typed here.
- A return is the interest a year at which a savings account would have come to the same, with every payment on its
  own day. When something hasn't been there for a year, it is what it grew in all.
- Payments come from the bank rows. Until a month has those, what the plan expects counts.
- What something was worth when it came into the table counts as paid in, unless the payments before that explain it.
- A large payment within ten days of the values can be in them already, or not yet. It counts on the other side of
  that day when the two months then make much more sense, and the line above the table says so.
- A loan costs its interest, over what was owed on average.
- A return of more than 50% up or down is left out when hardly anything was in it for most of the time.
- Your wealth is your investments and accounts without what you owe. Something that you keep apart, such as what
  a child has, doesn't count in it.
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
