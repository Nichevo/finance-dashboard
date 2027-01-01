# Finance Tool

A Windows app for bank statements, monthly totals and forecasts. It reads the statements you download from
your bank and Wise, adds only the rows that are new, suggests a category for each one, and adds up
every category by month. The planning table has those totals and the forecasts after them in one place, to
type into like a sheet. The breakdowns table has what is behind those figures, such as the readings and prices of
a power bill. The holdings table has what you own and owe, and says what it returned. Shares and exchange rates get their
values from prices. The other tabs of the sheet, such as plans for later and what-ifs, are here as well, and the tool works
out their formulas itself.

The tool leads, and Google Sheets is a backup. The tool copies new rows, changed forecasts and new values in the sheet's own
order for you to paste, then compares every figure with a fresh copy of the sheet. See **Which one leads** below.

## Your files

| What | Where |
| --- | --- |
| Master file | `Finance master.json`, in a folder you choose. In Dropbox, every PC has it. |
| Backups | The `backups` folder next to it: how the file was at the start of each day. The last 30 are kept, and the first of every month. |
| Spare backup | In another folder you choose under **Settings**, such as one on a NAS: how the file was at the end of each day, the newest spreadsheet copies, and the app data below. The same number of days is kept. |
| Spreadsheet copy | `Finance spreadsheet.xlsx`, next to the master file: every row, the planning table with its groups, totals and forecasts as simple formulas, what is behind its figures, what you own and owe with its returns, and the other tabs of the sheet with their formulas. Another workbook has one of its own. They are made again when you leave or close the tool after a change. |
| Copy for the app | `Finance for the app.locked`, in the folder that the finance app has in Dropbox. See below. |
| Notes about companies | The `Company notes` folder next to the master file: `Companies to follow.json`, which the tool writes, and `New notes <date>.json`, which it reads. See below. |
| App data | `Finance app data.json`, next to the master file: what the app reads in the Google sheet and in the other workbooks, as it was in the last copies. |
| Statement downloads | Wherever you save them. The tool reads them and never changes them. |
| What couldn't be saved when the tool closed | `%LOCALAPPDATA%\app.financetool.desktop\unsaved`, on that PC, until you choose what to do with it. |
| Which folders to use, and the key of the copy for the app | `%APPDATA%\app.financetool.desktop\settings.json`, on each PC. |
| Prices | `%LOCALAPPDATA%\MarketMonitor prices`, on each PC. See below. |
| Bank rows from Akahu, if you use it | The tokens, locked with your Windows sign-in, and your choices in `%APPDATA%\app.financetool.desktop\akahu.json`. The rows in `%LOCALAPPDATA%\app.financetool.desktop\akahu rows.json`. Only on the PC where you set it up. |

The tool goes online for one thing: new versions of itself, from GitHub (see below). Only if you set it up, a separate small program gets bank rows from Akahu (see below). A folder on a NAS is one that Windows opens for it, like any other.

To go back to a backup, choose **Settings → Go back to an earlier version**. It has every one of them, also the spare ones, and says
what is in it before anything changes. The version that you had is kept, and Undo brings it back. When the master file can't be
opened, the same list is there. By hand works too: close the tool, and put the backup in the place of `Finance master.json`.

The spreadsheet copy is the way out. It opens in LibreOffice, Excel and Google Sheets, and its last tab says
how to carry on in it without the tool. If you change it yourself, the tool leaves it alone and makes its
next copy under another name.

## This month

At the top of the menu. First comes how the month before went: income, spending, what was put away and what was left over, each against its budget, with
the percentages of income and your wealth. The table below has every group for that month, for the year so far and for all of the year with
its forecasts. Click a name to see it in **Planning**, and use the arrows for another month. While the statements of a month aren't all in, it shows the last month that is over.
A month's budget is a twelfth of the one for its year. Calculations: `src/model/summary.ts`.

Below it are your two jobs of a month, step by step: the statements and the budget from the 1st, and what everything
is worth from the 21st. A button at each step goes to its screen.

- The tool ticks what it can see: every bank reaches the end of the month, every row has a category, the balances match, the bills that
  were typed in the month before are there again, everything has a value, nothing is left to paste, and a fresh copy of the sheet has the same figures.
- You tick the rest yourself, or a step that doesn't count this time. Your ticks are in the master file, so every PC has them.
- The number in the menu is how many steps wait for you now. Without a Google sheet, or with the tool on its own, the steps for Google aren't there.

## Which one leads

**Settings → The tool and Google** has three ways to work. The choice is in the master file (`leads`), so it counts on every PC.

| | A fresh copy of the sheet | Steps for Google |
| --- | --- | --- |
| Google leads | Replaces what is here, but for changes that Google doesn't have yet. | All |
| The tool leads, and Google is a backup (the usual one) | Is only compared. No figure here changes by it, and neither does what the app reads. | Pasting and comparing |
| The tool on its own | The same, on the Google screen, which you then open from **Settings**. | None, and Google leaves the menu |

- After a comparison the Google screen lists what is different: bank rows, cells of the plan and holdings, and cells of other tabs. It also
  sees which rows and changes Google has by now, so they aren't there to paste any more.
- **Use Google's version instead** asks once more, and then loads the copy the way it was done when Google led. Undo takes it back.
- The other workbooks work the same way. The first copy of one is always loaded, because there is nothing here to replace.
- While Google doesn't lead, the category of a row that is in Google can be changed here too.
- When rows or columns moved in Google's planning or bank tab, the tool says so and keeps going by the places that it knew.

Calculations: `src/model/leads.ts`.

## Notes about companies

Notes from annual reports used to be written into Google. Now their writer puts a file into the `Company notes` folder next to the master
file, and **This month** offers what is new in it. **Put in** adds it to the tabs that the app shows notes from (`companynotes` and
`companyfigures` in `AppConfig`), so the app has it from its next copy on. What is there already isn't added twice.

- `Companies to follow.json` tells the writer which companies there are and which notes exist: names, tickers and public notes, no amounts.
- Everything goes in as text, never as a formula. Notes that were still written into Google are offered after a comparison.
- The format is in [docs/company-notes.md](../docs/company-notes.md). Code: `src/model/notes.ts`, `src-tauri/src/notes.rs`.

## Splitting a payment

**Split** beside a row on **Statements** puts one payment in more than one category. Type what each part came to; the last one gets what is left.

- Each part is a row of its own from then on, in every total, in the app and in Google. The bank's number of the payment gets
  something behind it, such as `(1/2 of 120.00)`, so the tool still knows the payment when a statement has it again.
- **Copy for Google** pastes a row for each part. A payment that is in Google already can't be split here: do that there, and load a fresh copy.
- **Split** on a part changes it, or puts it back in one piece. Where only one of the two has a payment split, a fresh copy goes by Google's.
- What you split isn't used to guess the next payment.
- A master file with a split payment can't be opened by a version before 0.31.0, which would add the payment a second time.

## What made a month different

The card at the right of **Statements** has the five biggest payments of the month you are looking at, without what is there in every month:
bills, and shops that you paid in at least three of the six months before, unless it was more than twice as much as in any of them.
**Show regular payments too** has those as well. Money between your own accounts never counts. Calculations: `src/model/different.ts`.

## Settings and Synced

Both are at the bottom of the menu, on every screen. **Synced** says when everything was last up to date. The tool does that by itself when
it opens and whenever you leave it or come back to it. A click does it right away: it saves, opens a newer master file from another
PC, looks for new statements and prices, and brings the spreadsheet copy, the copy for the app and the spare backup up to date.
Dropbox then takes them to your other devices by itself. Google isn't part of it. When something doesn't work, it says
**Not synced**, and a click tries again and says why.

## New versions

**Settings** says which version this is and what is new. **Update and restart** fetches the newest one, saves everything,
closes the tool, installs it and opens it again. **New version** in the menu shows that there is one.

- The versions are releases of this private repository, so GitHub asks for a key, once on each PC: a fine-grained token for
  this repository alone that can only read its contents. The card has a link to the page where it is made.
- With a key, the tool looks when it opens and a few times a day, unless you turn that off. It depends on no other program.
- An installer is only used when it has the SHA-256 that GitHub gives for it. When the last change can't be saved, nothing is installed.
- When something goes wrong, the tool stays as it is and says why, with a link to the versions on GitHub to install one by hand.
- Every merge into `main` that changes the version in `package.json` becomes a release, once all checks have passed.

## The planning table

Months go down, and the sheet's groups go across, each with its total in front of its categories. Months that
are over are orange and have what the bank rows come to. The ones after them are green and have forecasts.

- Click a cell and type. A forecast is a number, a sum such as `17.5*2*4`, or a rule: `last year`,
  `last month*1.02`, `3 months ago`, `average 12`. Arrow keys, copy, paste, fill down (Ctrl+D or the small
  square) and undo work as in a sheet.
- A forecast can look at other columns as well. Type `=` and click a cell to put its name in: `=[Units]*[Price a unit]`,
  `=[Savings] last month*0.05/12` or `=if([Savings] last month < 0, 50, 0)`. A name goes along when its column gets
  another one.
- The rows are years or months, and the columns are groups or categories. Years and groups also fold away one
  by one, and the rows with year totals and budgets can be hidden.
- Each year has a budget row to type into. When the rows are years, a year's total can be typed as well, and is
  spread over the months of it that are still ahead.
- Right-click a figure, or press the menu key, for **Show the rows from your statements**: the bank rows that it is made of, for a month or
  for a year. A total has them by category. What is typed in, or added by the formula in the sheet, is said as well. Categories
  can be changed there.
- A column hides by itself when nothing goes on in it any more: no figures for twelve months, no forecasts and
  no budget. Right-click a heading to hide or show one yourself, or tick **Hidden columns** to see them all.
- What is left over stays in view beside the months, however far you scroll. The pin on any other heading keeps that column there as
  well, and so does dragging the heading there. Drag them to change their order, and click the pin again to put one back in its own place.
  In a window that is too small for all of them they still come first, but scroll along.
- **+ Add → Column from another table** puts columns of **Holdings** and **Breakdowns** beside the months as well, such as what a loan comes to
  at the end of the month, next to what is left over. Holdings and Breakdowns can have columns of the other two in the same way. They are the
  same figures, with the name of their table under the heading, and are changed there: the line above the table has a link to the cell. In the
  row of a year they have what their own table has there, so for what something is worth that is the end of the year. While you try something
  out in Planning, they go along with it. Which ones there are is kept on this PC.
- Expense types, such as needs and wants, add up categories from every group. The ✎ beside them opens the
  list of categories, to tick what each type counts.
- Percentages of income and averages stand beside the totals: for each month by itself, and over the six months up to it. You choose what
  they are about, and over how many months.
- **+ Add** makes a category, a group, an expense type, a percentage or the next year. The forecasts of that year
  go on like those of the year before, without the costs that only come once.
- Drag a heading to another group, or a group's name to another place. Right-click one to change its name
  or group.

### Trying out a change

**Try things out** above the planning table shows what a change does, without changing the plan. Each idea has a name and is switched on and off
by itself, so you can see one alone, or several together.

- While one is on, what you type in the months ahead goes into it, and those cells are blue. Without one on, you type in the plan as usual.
- Below the table is what is left over in each year instead of what the plan has. Months whose rules look back at a cell change along with it, and it says how many.
- Ideas are kept in the master file, but not whether they are on: the tool always opens with the plan itself. The other screens, the app and Google
  never see them.
- **Put in my plan** types an idea into the plan, and then it goes to Google like other changes.
- Categories and groups are always those of the plan. Changing them while something is on changes the plan.

## The breakdowns table

Some categories have more to say than one figure a month: the units, the prices and the meter reading of a power
bill, the kinds of groceries, or income before tax. In this table each of them has a block, with the plan's own figure
in front of its columns.

- Type the readings, or paste a month in one go. A pasted row passes over the cells that are worked out, such as
  the units of a bill, so they stay formulas. `[Meter] - [Meter] last month` is one of those.
- A category's box in the planning table has a link to what is behind it, and from here one goes back.
- **+ Add** makes a column under any category. You choose whether it has dollars, a percentage, a number or words, and
  what a whole year of it has: everything added up, the average or the last one.
- No total counts these columns. A forecast in the plan can look at them, so a price that you type here changes the
  bills ahead.
- Columns hide, move, stay in view beside the months, and get another name as in the planning table.

## The holdings table

This one has what every investment, loan and account was worth on one day of each month, such as the 21st. The
colours are those of the planning table: orange is what it was worth, green is a forecast.

- Type what something is worth, or a sum such as `=1200+350` or `=849/USD`. What you owe has a minus in front.
- The figures are the values, what was paid in, the gain and the return. Tick more than one to have them side by side under each
  name. The rows at the bottom have the last three up to now, and how much you expect each of them to grow in a year.
- With more than one figure, only the values can be typed in. Values that are pasted from another sheet pass over the columns
  between them.
- A forecast is the month before, with its expected growth and what the plan pays in. You can type over it.
- The pin on a heading keeps it in view beside the months, as in the planning table. With more than one figure, all of them stay
  there. Values that are pasted go in the order that the table shows, so one that is fixed is passed over there.
- The line above the table says how a figure came about, such as how much was paid in and how much it grew.
- The ✎ beside a name opens what it is: an investment, a loan, an account, or something that doesn't count in your
  wealth, and which columns of the plan pay into it.
- **+ Add** makes another one. One without anything in it for a year hides by itself, like a column of the plan.

## Bills

What goes out of the main bank account and into it, day by day, and how low that takes it.

- The tool finds bills by itself: the same payee, at least three times after about the same time (twice when it is once a year). The day and
  the amount go by the last ones. Click one to change it, or to say that it isn't a bill. **+ Add a bill** makes one of your own, also for something once.
- The balance goes on from the bank's own figure in the last statement, or from what you type in with **Type in today's**, until there is a newer statement. If you use Akahu for it, from that balance when it is the newest.
- **Everything else**, such as paying off the card, counts as an even amount: the middle one of the last six months. One large payment doesn't move that.
- What is on the card is in the list when it costs about the same each time, but only paying off the card takes money from the account.
- Something that should have been in the last statement and wasn't is expected the day after it, for ten days at most.
- Nothing of this changes the plan, and none of it goes to Google or the app. Calculations: `src/model/bills.ts`.
- **Calendar** has the same as a month with its days: what goes out and comes in on each, and what is in the account at the end of it. What was
  paid already this month is there in grey, and the arrows go twelve months ahead. The tool keeps in mind which of the two you had.

## Bank rows from Akahu

Shows what happened since your last statement, without a download. It is off until you set it up under **Settings**, and your statement
files stay the record: these rows never go into the master file, a total, the spreadsheet copy, the app or Google.

To set it up, on each PC where you want it:

1. Sign up at [my.akahu.nz](https://my.akahu.nz), which is free for your own accounts. It asks who you are, and for a second step when you sign in.
2. Connect your banks there. For a bank in New Zealand's open banking, such as ASB, you say yes in the bank's own app. For one that isn't,
   such as Wise, Akahu signs in as you, so it has what you sign in with.
3. Under Developers, make a personal app, and paste its App ID Token and User Access Token into the tool.
4. Choose for each account what it is used as. Nothing comes in before that.

- You choose which accounts count, whether rows come only when you click or also once a day while the tool is open, whether **Statements** shows them, and
  whether **Bills** starts from the balance.
- **Statements → Not final** has them, with the category that each one probably has, and the month beside them as it is with these rows.
- A row goes away once a statement has one of the same amount in the same account, five days earlier or later at most. One that is older than what the
  statements reach isn't shown: the statement is right.
- A bank can still change a row for a while, and what is only held on a card isn't there yet.
- Akahu itself asks the banks about once a day. Getting the rows again gets what it has by then.
- **Stop using it** takes the tokens and the rows off this PC. To end Akahu's own access, remove the connection there.
- The program is `bank-rows`, beside the tool. It asks `api.akahu.io` for your accounts and the last three months of the chosen ones, and nothing else.
  When it doesn't work, the rest of the tool goes on without it. Calculations: `src/model/akahu.ts`.

## Shares and prices

What an investment is made of goes in the window behind **Shares…**: the symbol of each share, as Yahoo has it, and how
many you have. Money in another currency has a symbol such as `$USD`. **Load them from a sheet…** finds them in a copy of a
Google sheet that has a line for each, with a formula such as `=12.5*GOOGLEFINANCE("NZE:ABC")`.

The 17 funds of Simplicity, which no exchange has, are in the list under the symbol too, such as `NZ-SHARE.SIMP`. MarketMonitor gets
their unit prices from Simplicity's website, where the price of a day comes a working day or two later. Until it is there, the
table has what the newest price comes to, and that changes by itself to the price of the 21st.

From the 21st of each month on, the table fills in what the shares were worth on that day, and the exchange rates. They
are values like the ones that you type, so they also go to the Google sheet.

The prices come from [MarketMonitor](https://github.com/Nichevo/marketmonitor), a program on the same PC that gets them
online. The two leave each other files in `%LOCALAPPDATA%\MarketMonitor prices`:

- `finance-tool.wanted.json`, from this tool, has the symbols that it needs a price for: `{ "app": "Finance Tool",
  "symbols": ["ABC.NZ", "NZDUSD=X"], "since": { "ABC.NZ": "2017-01-01" } }`. The days in `since` are for a formula that goes back
  further than a year. It never says how many you have or what they are worth.
- `finance-tool.prices.json`, from MarketMonitor, has when it was `saved`, the `prices`, each with its `symbol`, `currency`,
  `closes` (by the date on its own exchange) and `last` (`at` and `price`), and the symbols that are `unknown`.
- `finance-tool.past.json`, also from MarketMonitor, has all `closes` since those days, by symbol.

Without that program, everything works as before, and you type the values yourself.

When the tool has the workbook with a line for each share (see "Another workbook" below), the window shows those in grey: how many
there are is typed there, and Holdings goes by it.

## The other tabs

The plan by age that the app goes by has a button of its own in the menu, **FIRE**, and so has the list of what you bought for your
home. `AppConfig` names both, as `plan` and `assets`. The ▾ behind the name of a tab is what can be done with it. **Move it to the menu**
gives any other tab a button too, and **Move it to Other tabs** takes it away again. They are the same tabs in either place.

Every other tab of the Google sheet looks here the way that it does there, with the same columns, rows, colours and widths,
and its first rows and columns stay in view. Its formulas are the sheet's own. They look at the figures of this tool, so a
forecast that you change in the planning table goes on into them straight away.

- Click a cell and type a number, a percentage, a date, words or a formula. While you type a formula, click a cell to put its
  name in, or drag over more of them. To look at another tab, type its name as in the sheet: `='Stop early'!B4`.
- Dates are day, month, year everywhere, also in a cell where Google has the month first.
- Copy, paste, cut, fill down (Ctrl+D), fill to the right (Ctrl+R), the small square and undo work as in a sheet, and
  formulas move along to where they go. Two numbers or more that go up by the same step go on that way.
- An orange corner is a change that isn't in Google yet. The Google screen has those to copy, and the line above the table
  says what Google still has.
- What only Google can fetch, such as `GOOGLEFINANCE`, is purple and keeps the figure of the last copy. A formula that looks
  at a part of the bank tab that the tool doesn't have does so too.
- What was copied in one tab can be pasted in another, with its formulas and its looks. From another workbook it is only the text.
- **Rows** and **Columns**, above the table, put them in and take them out, and so does the right mouse button, or Ctrl with + or −. See below.
- **Look**, beside those, makes what is selected bold or italic, gives it a colour and changes how its numbers are written. See below too.
- **+ New tab**, behind the names, adds one that is empty or a copy of another. The ▾ behind a name can rename, copy and remove it.
- **Put it away**, there too, takes a tab out of the list. Formulas that look at it keep working, and **Put away** at the
  end of the list has it. Only one plan by age stays in the list by itself, the one that `AppConfig` names, so older plans and
  scenarios are put away to begin with, and so are the tabs that are hidden in the Google sheet. Nothing changes in the Google
  sheet, and the spreadsheet copy has them as hidden sheets.

### Rows, columns and tabs of your own

A list such as the things at home, with when they were bought and how long they last, is kept here like in a sheet, and so is a plan
that needs a column or a tab more.

- A click on a number or a letter selects the whole row or column, and with Shift all of them from the one before. The menus are about
  what is selected: two columns put in two more.
- A new row looks like the one that was picked. The formulas that the row above it and the row below it have in common go on in it, so
  only what is different has to be typed. Columns do the same with the ones left and right of them.
- Every formula follows along, in this tab and in the others, and so do the rows and columns that `AppConfig` has the app read. After some
  were taken out, the tool says what was in them and how many formulas looked at nothing else. Undo brings them back.
- To move a row or a column, cut it, insert an empty one where it has to go, and paste it there. Formulas that looked at it go on doing so.
- Drag the right side of a letter to make its column wider or narrower. A double click there fits it to what is in it, and when more columns
  are selected, all of them get that width. Widths are the tool's own: Google never hears of them, and a fresh copy leaves them alone.
- Columns and rows that are hidden in the Google sheet, or folded away there, start out of sight here as well. What is in them counts all the
  same. A **+8** in the heading behind them says how many there are and shows them, and the button below the table has them by name, to show one or
  all. They come back selected, so a right-click hides them again.
- A right-click on a heading, a letter or a number hides a column or a row here, and so do **Columns** and **Rows**. Hiding and showing is the
  tool's own, as widths are: a fresh copy leaves it alone, and the spreadsheet copy hides the same. What the sheet hides and is shown here can be
  folded away again in one go, from **Columns**.
- When a tab gets another name, the formulas that look at it have the new one, and so does `AppConfig`. Before a tab goes that a formula or the
  app looks at, the tool says so. `AppConfig` itself keeps its name, because the app finds everything else through it.
- The Google screen says what to do in the sheet first, in the words of its own menus and in which order: tabs, and then rows and columns.
  After that, paste the cells below it.
- An orange corner on a number, a letter or a name is a row, a column or a tab that Google doesn't have yet. A fresh copy without it doesn't
  take it away, and once the sheet has it, the tool knows.

### Bold, colours and headings that stay in view

- **Look** has bold and italic (Ctrl+B and Ctrl+I), on which side of the cell it stands, a digit more or less behind the point, the kind of number,
  and the colours behind it and of its text: those of this tab, Google's own, and with **+** any other. **Clear the look** (Ctrl+\) takes it all off.
- **Like the cell I copied** (Ctrl+Alt+V) gives the selected cells the looks of what was copied and leaves what is in them.
- **Rows** and **Columns** have a line to keep everything down to the selected row, or up to the selected column, in view, and to let all of them scroll.
- All of this is the tool's own, as widths are. There is no orange corner on it, and nothing to take to Google. The Google screen lists what looks
  another way here, in the words of Google's menus, for when the sheet has to look the same.
- A fresh copy leaves it alone. What the sheet itself changed since about the look of a cell counts, one thing at a time: a new colour there doesn't
  take away the bold from here. When rows or columns came, went or moved in the sheet, the looks go with the cells they belong to, which the tool knows by
  what is in them.
- What the app gets has the numbers as Google writes them, so no look from here changes anything there. The spreadsheet copy looks as the tool does.
- A master file that this version has saved can't be opened by one before 0.20.0.

### Sorting a list, or showing only some of it

- **Sort and filter**, the arrow that comes beside the letter of a column when the mouse is there, Alt+↓, or a right-click: sorts the rows by that
  column, or shows only those with what is ticked, with certain words, or from one amount or day to another. A month or a year can be typed for a day.
  Several columns can each leave something out, and what was sorted by before says what goes first where the last one is the same.
- This is about what is shown and nothing else. Rows keep their numbers and stay where they are in the sheet, so formulas and totals go on as before,
  there is nothing to take to Google or to undo, and the app doesn't notice.
- The tool finds the list by itself: rows under each other without an empty one between them. The headings above them, titles and totals stay in
  place, and so does everything above and below. A tab can have more than one list, and one of them at a time is sorted or shown in part.
- The line below the table says how many rows are shown and by what, with a click to get everything back. It stays like that until you leave the tool.
- A row doesn't move, or go out of sight, while you type in it. When something changed since, **Sort again** or **Filter again** goes by it.
- Copying, pasting, filling and removing rows only touch the rows that are shown. A new row goes in beside the selected one, in the sheet and in what is
  shown. In a formula, rows that aren't next to each other in the sheet are named one by one.

### Resetting the plan

A plan by age follows the figures of this tool, so it moves along with everything that is typed, and nobody can be far from it.
**Reset the plan…**, on the FIRE screen, keeps it the way that it is on that day. *On track?* goes by the last one that
was kept, here and in the app, from the last month that was over then.

- Before you reset it, the window shows what the investments come to at each age now and in the plan that was kept, and what was typed in
  differently since then. You can write down why you reset it.
- The plans before that stay, with their day, the reason and what was different. The graph can have any of them beside the plan as it is
  now, and the spreadsheet copy has them side by side.
- As long as the plan was never reset, *On track?* goes by it as it is now.

### The variables of a plan

What is typed in above a plan by age, such as the return and the age to stop at, stands at the top of its screen by name, and formulas have
those names in place of the cells: `=IF(A12<[Stop at age],0,…)`.

- Another value there changes the plan, the same as typing it into the cell, and Undo takes it back. What the formulas compare with words,
  such as `Y`, is a choice. What a formula works out above the plan is there as well, without a box.
- **By kind** has them with a colour for each kind: ages, income, spending, house and loan, investments, and other. The tool goes by what they
  are called for that, and you can choose another kind.
- Beside each is what a little more of it does to what there is at 80, or that the money is gone at another age then. For a choice it is what
  the other one does, or the one of several that matters most. The line below that is as long as it matters. The plan's own formulas work it
  out, once for each variable, so it goes along with what you change and what you try out. It is one step of the **+** button, and at least
  half a percent. A year longer at work isn't as likely or as easy as half a percent more return, so it tells what to look at, and not what to do.
- **What matters most** puts those that do most first, also the ones that aren't with the main ones.
- The main ones are those with which the plan comes to something else now. A choice that is set to Yes can bring others along. **Show …
  more** has the rest of each kind, with those that make no difference now in grey. Below them are those about columns that are hidden in the
  table, and numbers that no formula looks at. A click on **Variables** folds all of it away.
- Two with the same name have what stands over their columns behind it, such as `Food growth, Low`. Long lists between brackets are left out, and
  show when you point at the name.
- A percentage that only has the heading of a column to go by, and that formulas make that grow with, is called after both: `House value growth`.
- A click on a name shows which columns go by it, and is where it gets a name or a kind of your own, or goes to the main ones or away from there. Names are in
  the master file (`variables`), by what the sheet calls the cell, so they stay when rows come in. Google never sees them.
- While you type a formula, a click on a variable puts its name in. A name can be typed as well, between square brackets.
- The headings of the plan are where the letters of the columns would be, with the words right above them that say what columns have in common.
  A double click gives one another name, unless the app finds the column by it. Which column it is in the sheet shows when you point at it,
  and in the box above the table. **Show their rows in the table** brings back the letters, and everything above the plan.

The cells stay where they are, and a formula is kept with `$B$8` and not with the name. So what goes to Google, the spreadsheet copy and the
app are the same with names or without. A name that only comes from the heading of a column isn't used in formulas, because it would look
like the column. Once it has a name of your own, it is. The code is in `src/model/variables.ts`.

### Trying things out

A tab with a plan by age, such as FIRE, can be tried out in other ways. Your plan stays as it is all the while, and so do the master file,
the app's copy and what goes to Google.

- **Try things out** begins it. From then on the variables have buttons to make them more or less, with one more for spending more or less in
  each year ahead, and anything that you type there or in the table is only tried.
- What is different has the colour of its line in the graph, and your plan is the dashed line beside it. The bar below the table says what
  comes of it, and has **Undo**, **Keep these changes** and **Back to my plan**. Spending more or less has no cell in the plan, so it isn't kept.
- **Plan check** has the plan that the app goes by with one thing changed at a time: no inheritances, spending like the last years, costs that
  rise faster, lower returns, a market fall in the year that you go part-time or stop, and the pension from the age that the settings plan with.
- **When returns go up and down** has 1,000 runs with another return in each year, and in how many of them the money lasts. How much returns
  differ is the app's setting `whatif_volatility`, or else 15%.

The app has these as well, with a model of its own. Here the plan's own formulas do the sums, so everything agrees with the table: a change
goes into a copy of the plan, and the calculator works that out. How the money grows from one year to the next is found by putting a little
more in, and looking at what that becomes. In a plan with typed-in years nothing comes of that, and then there are no runs. The code is in
`src/model/tryOut.ts` and `src/model/planRisks.ts`.

### What you bought for your home

The list that `AppConfig` names as `assets` has more to it. It stays the way that it is in the sheet, and the sums are the app's own:
what the columns are called comes from `asset_columns`, and how long things of a kind last from the same settings as there.

- **Things**, **To buy** and **Upkeep** each show one list of the tab by itself: its own headings are where the letters of the columns would
  be, and there are no titles or totals around it. Rows keep the numbers that they have in the sheet, and the box above the table still says
  which cell it is, for formulas. **Whole sheet** has everything the way that it stands in the tab. A cell in a column without a heading is
  only there, and the line below the table says so.
- A double click on a heading gives the column another name, and a new column asks for one straight away. When the app finds the column by
  its name, `asset_columns` in `AppConfig` goes along. A name that would make the tool lose a column is refused, with the reason.
- The choices above the things show a part of the list: a room, what is past its life or due within a year, what has no purchase date or no
  price, what is gone, or the rows with some words in them. A row stays while you type in it, also when it no longer belongs there. Rows can
  be put in and taken out again once the whole list is shown.
- Beside it are three parts. A click on a name goes to its row, and the row that is selected stands on top: how old it is, how long the ones
  before it lasted, what was done for it, and what is planned.
  - **Plan ahead** has what to replace next with what it costs now, the upkeep that is due, and what both cost in each year from now on. A
    thing without a purchase date has no age, so it never counts as due.
  - **What you have** has all the totals: what there is by room, what you paid for it and what buying it again costs, and the formulas above
    or below the list that add up a column of it. Rooms with only a house or cars in them aren't ticked,
    because those have an insurance of their own. **Make a list for the insurer** saves a spreadsheet of what is ticked next to the master
    file. A column that you add to the list yourself, such as a serial number or where the receipt is, comes along. Below it is what a claim
    would miss: things without a price or a date, with only a price from years ago, or that may be gone.
  - **Lifespans** has how long things lasted, from the day that you bought them to the day that they went, beside what the list counts on.
    When at least two of them say something else, one click counts on that for the ones that you have.
- When the tab has totals by room under the list and no other cell looks at them, **What you have** offers to take those rows out of the sheet.
- **+ Add a purchase** puts one at the end of the list, with the formulas that most of the last ones have. It goes into the first empty row,
  as long as the totals and the app's range go past it. Before those run out it puts another row in, so that nothing is left out.
- Rows further down with the same headings above them are what you mean to buy. **Bought it** moves one to the list, with what it cost in the end.
- **It's gone** writes down the day and what happened. The thing stays in the list, which is how the tool knows how long such things last.
- Upkeep doesn't take a complete history. What usually needs something, such as a car or a heat pump, is under **Upkeep** in **Plan ahead**
  for as long as nothing says when. **Set up…** asks what it needs, after how many years, and when that was done last. The day can stay
  empty: then it is due now, or later for something that is new. **Not needed** takes it off, on this PC.
- **Upkeep** is a table beside the list, on the same row as its headings: which thing, what was done, on what day, for how much, by whom, and
  after how many years again. The headings can be anything like that, and the numbers of the things can be in it too, under the same heading
  as in the list. The last job of each kind counts, with how often and for how much from the time before when it doesn't say. **Upkeep…**
  writes one down, in a new table when there is none, and **Done** does that for one that is due. Its rows are rows of the things too, so
  they can't come and go by themselves. When a thing is taken out of the list, what stood beside it goes to the end of the upkeep.
- **Plan it** puts what a new one costs in a month of **Planning**, on top of what is there, with a note where the plan has a column for that.
  It starts with the month that the thing is due, at what it costs by then.

### The app's settings

The tab `AppConfig` tells the app what to show and where that is (`docs/appconfig.md` has all of it). A change to it counts in this tool
straight away, such as for which plan is on the FIRE screen, and in the app from its next copy on. Google doesn't have to have it first.

- Beside the tab is what the app finds, and what is wrong: a heading that no column has, a tab that isn't there, a key that no row has, a
  row that is there twice. When something looks like what is meant, one click puts it in. Such rows are red in the table, and grey where it
  may well be meant like that.
- For the row that is selected it says what it is for and what it finds, such as which column, and the figure in the last month that is over.
  **Tab** and **Column** are lists to choose from, and below them is what goes in each cell of that kind of row.
- A category or a holding that was made in this tool is listed there with **Add it to the app**. That puts its rows in, like those of what stands
  beside it.
- When a column gets another name here, its rows follow, and the app finds it by the old name in Google and by the new one here.
- Changes have an orange corner and go to Google like those in any other tab. A fresh copy leaves them alone.
- What the panel says about the settings is read from `docs/appconfig.md`, so a new setting only has to be written down there.

## Another workbook

The app can read more than one Google workbook: `AppConfig` has the links of the others, such as the one with your investments.
Load a copy of one on the **Google** screen. From then on it has a button of its own in the menu, with all of its tabs. The button is
called what the file is, up to the first dash: **Investments** for "Investments - 2026.xlsx".

- Its tabs work like the other tabs: typing, formulas, copying, rows, columns, new tabs, undo, and what isn't in Google yet. Its
  formulas only look at its own tabs.
- `GOOGLEFINANCE("NZE:ABC")` and `GOOGLEFINANCE("CURRENCY:USDNZD")` get the price from MarketMonitor, once that has a newer one than
  the last copy.
- `IMPORTDATA("https://…/unit-prices/nzshare.csv")`, a list with every unit price of a Simplicity fund, comes from MarketMonitor as well:
  as a table, or inside a formula such as `=VLOOKUP(A2,IMPORTDATA("https://…/unit-prices/nzshare.csv"),2)` for the price on the day in
  A2 or the last one before it. What else Google imports from a website stays as it was in the last copy.
- `GOOGLEFINANCE("NZE:ABC","close",DATE(2017,1,1),TODAY(),"WEEKLY")` fills a table with a price for each week, and one without `"WEEKLY"`
  has each day. What Google had in it stays, and MarketMonitor's prices go on from there: every week gets a line by itself. When a share is
  split, all earlier prices change, and then the whole table comes from MarketMonitor. Nobody can type in these lines, and they aren't
  something to put in Google, because its own table has them too.
- A price of one day or a few, such as the exchange rate at the end of a month, stays the way that Google had it once that time is over.
  A new one, or one with another day in it, goes by MarketMonitor's prices.
- Shares are typed once. When the workbook has a line for each of them, such as `=12.5*GOOGLEFINANCE("NZE:ABC")`, Holdings goes by
  the number in there.
- The app gets its figures from here, worked out with those prices.
- It has a spreadsheet copy of its own, such as `Finance spreadsheet (Investments).xlsx`, and is in the master file and the backups.

## The graphs beside the tables

A few graphs that the finance app has as well stand to the right of the tables. They go by the figures of this tool, so they
change along with what you type. There is nothing to set about them. **Hide graphs** above them gives the table that room, on
every screen, and the tick for **Graphs** at the top brings them back. In a window narrower than about 1,160 pixels they hide by themselves.

- **Planning** has the running total of a year against its budget and the year before, for the group and the year that the
  chosen cell is in. Below it is what is left over in each month of this year and the next two,
  and then the percentages of income, with a thin line for each month by itself and a thick one over more months. In a column with one, that graph comes first.
  Above both is *How good were my forecasts?*: what the chosen category or group came to in each month, with a line across it for what the plan
  had said, and which categories were furthest off in the year. The tool has a forecast from the first month that it saw before that month was over.
- **Holdings** has the app's *On track?*: what your investments are worth this year, against your plan by age. The plan is the
  one that the sheet's `AppConfig` tab names, as it was when you last reset it, so the figures are the same as in the app. Below it
  is what your investments returned over the twelve months up to each month, with the one that the chosen cell is in beside it. The
  last one has what you own and owe since the first value, with your wealth as a line. It can also have each thing by itself.
- **FIRE** has what everything is worth at each age, and so has any other tab with a plan by age. **Beside it** has the second line: a plan that
  was kept, the plan without the changes that Google doesn't have yet, or another tab with one, such as a scenario. The headings of the
  columns are those of `plan_columns` in `AppConfig`, or else `Age` with one that starts with `Total invest`, `Investments`, `Savings` or `Balance`.
  Below it is what to try out, and what the plan leans on. See above.
  On the line are the ages that matter: when a loan is paid off, when you work less and stop, when the pension starts, an inheritance, and when the
  money runs out. The list under the graph has them by name. When a loan ends comes from its forecasts, and after those it goes on in the same way,
  which is why it says *around*. Click it to type the year yourself. That only moves the mark, and changes nothing in the plan.
- The list of **what you bought** has what to replace next. See above.

## The copy for the app

The finance app in this repository can show the figures of this tool instead of the Google sheet's. Under **Settings →
The copy for your app**, the tool puts a locked file in the folder that the app has in Dropbox. Each device opens
it with the key that the tool shows there. Dropbox only ever has the locked file.

- What the app shows is in the tab `AppConfig`, so the tool goes by that too, with everything that was changed in it here. See *The
  app's settings* above. The other workbooks that the app reads are recognised by their tabs.
- Bank rows, the planning table with its years and budgets, breakdowns, holdings and the other tabs of the sheet come from the
  tool, and so do the tabs of another workbook that the tool has a copy of.
- The file is `FINLOCK1`, 4 bytes that tell which key, 12 random bytes, and the rest: JSON, gzipped, under AES-256-GCM.
  `src/data/locked.ts` and `src/data/toolCopy.ts`, in the app's own part of the repository, are what both of them use.

### Typed on a phone

An app that shows the figures of this tool has **Type something in** on Home: a planned cost, what something is worth, or a note.

- It waits on **This month**, with what is there now beside it. **Put in** changes the figure, and Undo takes it back. **Leave out** drops it. Nothing
  changes before you say so.
- Each device has a file of its own next to the copy, `From a phone <number>.locked`, under the same key. The tool only reads those files.
- The next copy tells the devices what was dealt with, and they drop it from their lists.
- The app only offers what can be typed: no categories that a formula or the bank rows fill in, and no months that are past.
- `src/data/entries.ts` and `src/sync/entries.ts` in the app, `src/model/fromPhone.ts` here.

## How it fits together

- `src/model/` has everything about rows, months and categories, as pure functions with tests:
  - statements (`statements.ts`, `wise.ts`), categories for them (`suggest.ts`, `work.ts`), the master file
    (`book.ts`) and the bank rows added up (`totals.ts`)
  - planning: rules and formulas (`linear.ts`, `formula.ts`, `entry.ts`) with the names in them (`names.ts`), every
    figure (`figures.ts`), typing (`planEdit.ts`), another year (`planYears.ts`), new categories and groups and moving
    them (`shape.ts`), expense types (`planTypes.ts`), percentages (`measures.ts`), hidden columns (`planHide.ts`),
    what the table shows (`planTable.ts`, `planDrop.ts`), and what is behind a figure (`behind.ts`)
  - columns that one table shows from another (`borrowed.ts`)
  - breakdowns: columns of the plan that no total counts. What the table shows (`detailTable.ts`) and typing
    (`detailEntry.ts`)
  - holdings: every value and forecast (`holdingValues.ts`), what was paid in (`holdings.ts`), returns (`returns.ts`), typing
    (`worthEntry.ts`, `holdingEdit.ts`), and what the table shows (`holdingsTable.ts`)
  - prices: what holdings are made of (`shares.ts`), finding that in a sheet (`sharesTab.ts`), what something cost on a day
    (`prices.ts`), and filling in values (`priced.ts`)
  - the Google sheet: reading a copy (`xlsx.ts`, `googleCopy.ts`, `planTab.ts`, `planFormula.ts`,
    `detailsTab.ts`, `holdingsTab.ts`), the way there and back (`googleSync.ts`, `planToGoogle.ts`, `holdingsToGoogle.ts`) and
    comparing (`compare.ts`)
  - the other tabs: reading a formula (`sheetFormula.ts`), what values do (`sheetValues.ts`), the functions
    (`sheetFunctions.ts`), working out cells that look at each other (`sheetCalc.ts`), the tabs themselves (`tabs.ts`) with the
    tool's own figures under them (`ownCells.ts`, `tabCalc.ts`), typing (`tabEdit.ts`), copying and filling (`tabClip.ts`), rows and
    columns that come and go (`tabRows.ts`) with every formula after that (`rowSteps.ts`), what cells look like and what stays in view
    (`tabLooks.ts`, `colours.ts`), what is out of sight (`tabHidden.ts`), whole tabs and what a fresh copy leaves of all this (`tabList.ts`), also when rows came and went in the
    sheet itself (`lineMatch.ts`), and how the master file has them (`tabFile.ts`)
  - the lists in a tab, sorted or only some of their rows (`lists.ts`)
  - other workbooks (`workbooks.ts`): their tabs as a book of their own, ranges that a download has closed (`openEnds.ts`),
    prices for Google's own function (`googlePrices.ts`), those of earlier days (`pastPrices.ts`) and the tables that they fill
    (`priceTables.ts`), and the shares that Holdings goes by (`linkedShares.ts`)
  - the list of the month (`monthly.ts`), and its key figures against the budget (`summary.ts`)
  - bills, day by day (`bills.ts`), and what made a month different (`different.ts`)
  - rows from Akahu that no statement has yet (`akahu.ts`)
  - earlier versions of the master file, and one that lost its rows (`backups.ts`)
  - the copy for the app (`forApp.ts`), with cells the way that Google shows them (`asShown.ts`)
  - what the graphs show (`graphs.ts`), how good the forecasts were (`pastForecasts.ts`), the ages that matter in the plan (`milestones.ts`), and the plan as it was before what was changed here (`before.ts`)
  - what you bought for your home: what is due, a part of the list and a new thing in it (`things.ts`), what there is by room and the list
    for the insurer (`atHome.ts`), its lists each by itself with their names (`listParts.ts`), how long things lasted (`lifespans.ts`),
    the table beside the list with what was done for them (`besideList.ts`, `upkeep.ts`), and a purchase in the plan (`planAhead.ts`)
  - plans that were kept, what was typed in differently since then, and tabs that are put away (`resets.ts`)
  - the app's settings: reading them as they are here (`appSettings.ts`), which columns they mean when names differ from Google's
    (`appColumns.ts`), what is wrong with them (`settingsCheck.ts`, `near.ts`), what they are for (`settingsHelp.ts`), and rows for something
    new (`settingsAdd.ts`)
  - the spreadsheet copy (`spreadsheet.ts`, `detailsCopy.ts`, `holdingsCopy.ts`, `sharesCopy.ts`, `tabsCopy.ts`,
    `resetsCopy.ts`, `copyParts.ts`, `makeXlsx.ts`)
- `src/app/session.ts` holds the open file, saves it a second after each change and can undo. The
  screens next to it only draw what it holds. `appCopy.ts` keeps the copy for the app. `Backups.tsx` is the list of earlier versions, and `Guard.tsx` what is there instead of a screen that can't be drawn. `Grid.tsx` is the table that works like a sheet, and knows
  nothing about money. `TabGrid.tsx` is the one for the other tabs, with letters and numbers around it, and `LineMenu.tsx`, `LookMenu.tsx` and
  `TabMenu.tsx` are its menus.
  `Things.tsx`, `ThingsPanel.tsx` and `ThingDialogs.tsx` have what goes with the list of what you bought, and `AppSettings.tsx` what goes with the app's settings. `Graphs.tsx` has the graphs, which the app's own `LineChart.tsx` and `MonthBars.tsx` in `src/components/` draw. `formulaWords.ts`, `detailWords.ts` and `holdingWords.ts` say how a figure came about.
- `src/files/computer.ts` lists what the tool needs from the PC. `tauri.ts` is the Windows version
  and `demo.ts` a made-up one in memory, for the browser and the tests.
- `src-tauri/` is the window, in Rust: finding folders, reading files, saving, backups, the spare one, what couldn't be saved, the copy for the app, prices, dialogs.
- `bank-rows/` is the separate program for Akahu, also in Rust: what it asks (`akahu.rs`), what it keeps (`kept.rs`) and locking the
  tokens (`lock.rs`). `src-tauri/src/bank_rows.rs` starts it, and `scripts/bank-rows.mjs` builds it into the installer.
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
- The same goes for the cells of the other tabs. What a formula there comes to is compared with every fresh copy.
- Rows, columns and tabs that came, went or got another name here stay that way until a fresh copy has the same. When only some of it is
  done in the sheet, the Google screen has the rest.
- A formula in another tab gives what Google gives, down to its habits: an empty cell is 0 in a sum, texts are the same
  whatever their capitals, and `-2^2` is 4.
- Google's download ends an open range, such as `C2:C`, at the last row of the tab that the formula is in, which can be too soon. In
  another workbook such a range goes on to the end again.
- A price that nobody has found yet is `#N/A`, and so is every total with it, instead of a total that is too low.
- MarketMonitor gets its prices from Yahoo. What that has for a currency on a day is the rate at the start of it, so the rate at the end
  of a day is the one of the day after. A week counts once its Friday has a price, or once it is over. It has no volumes, highs or lows,
  so a formula that asks for those keeps what Google had.
- In the spreadsheet copy, the other tabs look for the plan's figures where Google has them. A tab of its own has them there,
  taken from the copy's planning table, so a change in that comes through.
- A plan that was kept never changes any more, whatever a fresh copy brings. Resetting twice on one day leaves the last one.
- A plan has what there is at the start of each year, unless the Decembers of the sheet show that it is at the end of it.
- How the plan is arranged here stays too. A fresh copy of the sheet doesn't undo a new category, another
  name or another group, and what goes to the sheet has the names that it uses.
- However a plan is rearranged, what is left over never changes, and no total counts anything twice. Totals
  count a hidden column like any other.
- A formula still works when a column that it looks at gets another name or place. When that column is taken out, what
  looked at it keeps the figures that it had.
- A reading that is typed for the month ahead takes the place of its forecast, and what is worked out from it goes on as it
  did in the months before.
- When a month is over, its readings and the formulas between them stay as they are.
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
- A value is only filled in once its day has come, there are prices of that day, and all of its shares have one. It
  follows them until the day is over, and then stays as it is.
- What you typed is never changed by a price. A value that you emptied, or took back with Undo, isn't filled in again
  either: the button above the table does that.
- American and European exchanges are still open when the day is over in New Zealand, so their price is the one of the
  day before. A price that is more than ten days old doesn't count.
- When the sheet has another value than the one that was filled in, the sheet's counts, without asking.
- Your wealth is your investments and accounts without what you owe. Something that you keep apart, such as what
  a child has, doesn't count in it.
- A category that the tool filled in doesn't count as evidence for later rows until it is in the sheet.
- A save never replaces a version of the master file that this PC hasn't seen. You choose which one to
  keep, and the other one goes into the backups folder.
- When the tool closes before you chose, or while the folder of the master file is away, your version is kept on that PC. The
  tool asks which one you want when it opens again.
- When the master file has over a tenth fewer bank rows than when this PC last saved it, the tool says so. The spreadsheet copy, the
  copy for the app and the spare backup stay as they are until you say that it is right, or go back to an earlier version.
- A mistake in drawing a screen only takes that screen away. The menu stays, and so does Undo.
- A spare backup has the date of the day that the master file changed, also when the NAS was off then and it is made
  later. It is read back after it is made, and a damaged master file never takes its place.
- The copy for the app is only written when it is locked, and its key is never next to it. It is made again when you leave or
  close the tool, if something in it changed.
- What the sheet leaves empty stays empty in it: a total that starts later than the figures under it, or a month at the end
  that has no plan yet.
- The window doesn't wait for a NAS that is off. The tool tries again when you come back to it, and says so after a week.

## Commands

```sh
npm install
npm run dev     # the screens in a browser, with made-up data
npm test        # the model and the session
npm run build
npx tauri dev   # the real window (needs Rust)
cargo test --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path bank-rows/Cargo.toml
```

`.github/workflows/desktop.yml` runs all of this, builds the Windows installer, and tries the built app
on made-up files (`scripts/try-window.ts`), and has it update itself (`scripts/try-update.ts`). The installer is under Artifacts on the workflow's page,
and under Releases once it is merged.
