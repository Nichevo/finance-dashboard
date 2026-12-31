# Company notes: annual report insights and key events

Investments → Companies shows, for each company you follow closely:

- **What's going on**: a short summary of its latest annual report, what changed from the year
  before, its outlook and plans, risks to watch, and other public views of it, with earlier years
  behind a button.
- **Key events** on its share price chart, numbered, with a list underneath.
- **Margins and costs**: gross, operating, net and free cash flow margins over the years, and
  what cost of sales, R&D, selling and admin, and share-based pay take out of revenue, plus stock
  on hand (inventory) in days and the change in the share count. Worked out automatically from
  the SEC or Yahoo yearly figures; nothing to type in.
- **More from the annual reports**: staff numbers, revenue by market and by segment, and any other
  figure a report highlights (order backlog, customers, stores…), from the `Company figures` tab.
  Single figures are listed with their change and drawn as a line once there are three periods;
  figures split by market or segment are drawn as bars with each part's share and change.
- **Management changes** (notes with Kind `People`) in their own section and on the price chart.
- **Compared with similar companies**: the company beside up to six comparable companies, with
  revenue change and yearly growth, operating margin and its change, net margin, profit and EPS
  change, free cash flow and gross margin over the last 3 or 5 years, and any one measure year by
  year. Comparison companies come from `Peer` rows in the notes tab; with none, Yahoo Finance's
  list of similar companies is used. Their figures load from the SEC or Yahoo like the company's own.
- **Forecast**: revenue, profit, free cash flow and earnings per share for up to 10 years,
  worked out on the device from the company's own past figures, with sliders.

The notes come from a `Company notes` tab, in the Finance Tool or in the sheet. The app only reads it. Whoever writes the
rows (Claude, a local model on your own computer, or you) follows the same format and the same
instructions below, so the writer can be swapped without changing the app.

## Which companies are followed

Every company in the Companies list is followed: your biggest exposures, the watchlist, and
shares held directly on the platforms in `company_platforms`. To leave one out, put `no` in the
watchlist's `Follow` column against it (add a row for it if it isn't on the watchlist).

## The `Company notes` tab

Add it as dataset `companynotes` in `AppConfig` (e.g. range `A1:I500`). One row per note.
Headers (found by name, any order):

| Column | What goes in it |
| --- | --- |
| `Company` | The company's name, as in the watchlist. |
| `Ticker` | Optional; matches with or without `.NZ` / `.AX`. |
| `Date` | When it was published or happened (`2025-08-27`, `27/08/2025` or `27 Aug 2025`). |
| `Kind` | `Summary`, `Change`, `Outlook` (also guidance or forecasts the company gives), `Risk`, `View` (other people's analysis), `People` (a new chief executive, finance chief or chair, or other senior management change), `Peer` (a comparison company: Headline = its name and ticker, e.g. `Example Co (EXC)`, Detail = why it's comparable), `Capex` (a major capital project: a new factory, data centre, network build or acquisition of assets, with its cost and timing), `Event`, `Sector` (a short outlook for a whole sector: Company = the sector's name, e.g. `Utilities`, shown at the top of that sector's panel in Market update), or `Upcoming` (an announced date still ahead: results, a dividend's ex-date, the annual meeting; Headline e.g. `Half-year result`, `Final dividend 12c (ex-date)`). |
| `Headline` | One short sentence. |
| `Detail` | One to three sentences, with figures where they help. |
| `Source` | A link to where it came from (the report, the announcement, the article). |
| `Period` | The report it belongs to, e.g. `FY2025`. Notes are grouped by this; the newest is shown first. |
| `Written by` | `Claude`, `Local model`, `Me`, … shown under the notes. |

Rows with Kind `Event` or `People` and a date are drawn on the share price chart alongside the automatic
events (annual reports and notable announcements from the SEC, dividend rises and cuts, share
splits, and the biggest price moves in the range).

Rows with a date still ahead and Kind `Upcoming` (or `Event`) appear under **Coming up in the next 3
months** at the top of Investments → Companies, and replace the app's own estimate of the same
results or dividend (worked out from last year's dates) when within three weeks of it.

## The `Company figures` tab

Add it as dataset `companyfigures` in `AppConfig` (e.g. range `A1:J2000`). One row per number.
Headers (found by name, any order):

| Column | What goes in it |
| --- | --- |
| `Company` | The company's name, as in the watchlist. |
| `Ticker` | Optional; matches with or without `.NZ` / `.AX`. |
| `Period` | The report it comes from, e.g. `FY2025` or `HY2026` (a half year sorts before its full year). |
| `Metric` | What it is, worded the same way every time: `Employees`, `Revenue by market`, `Revenue by segment`, `Order backlog`, `Customers`, `Stores`… |
| `Group` | For a split, the part: `North America`, `Europe`, `Hospital`, `Homecare`… Blank for a single figure. |
| `Value` | The number only: `164000`, `12.4`, `38.5`. |
| `Unit` | `people`, `USD m`, `NZD m`, `%`, `customers`… The same unit for every row of a metric. |
| `Source` | A link to the report page or table it came from. |
| `Written by` | `Claude`, `Local model`, `Me`, … |

Margins, cost of sales, R&D, share-based pay, inventory and share count come from the SEC or
Yahoo automatically, so they don't need rows here unless a company isn't covered by either.

Rows named `Revenue`, `Operating profit`, `Net profit`, `EPS`, `Free cash flow` or `Dividend per share`
(no Group) also fill the years the SEC or Yahoo don't have in Revenue and profit over time, the
margins and the forecast, and rows with Period `HY2025` (or `H1 2025`, `H2 2025`) give the half-year
view. The figures from the SEC or Yahoo win where both have a year. Units like `NZD m`, `USD bn`
and `cents` are read as such.

**Analyst views.** The company page's *What analysts say* comes from Yahoo Finance when it answers.
Rows fill in what Yahoo lacks (often the case for NZX companies):

- Metric `Price target`, Period the month it was gathered (e.g. `2026-11`), Group `Low`, `Average`,
  `High` or `Analysts` (how many), Unit the currency. The latest Period is shown.
- Metric `EPS forecast`, Period `FY2026` or `HY2026`, no Group: the consensus earnings per share
  before the result. Compared with the actual `EPS` for the same period to show a beat or miss.

## Where the notes go

The Finance Tool keeps both tabs. It has a folder `Company notes` next to its master file, in Dropbox:

- `Companies to follow.json` is written by the tool. `companies` has each company to write about (`name`, `ticker`, and `unlisted` when
  it isn't on a share market). `notes` and `figures` are the rows that exist already, with their columns in `columns`. It has no amounts.
- `New notes <yyyy-mm-dd>.json` is written by the writer, a new file each run. Never change or delete another file there. The tool offers what is
  in it on **This month**, and leaves out what it has already. It looks like this, with the headings of the two tabs as names:

```json
{
  "notes": [
    { "Company": "Example Co", "Ticker": "EXC", "Date": "2026-08-27", "Kind": "Summary", "Headline": "A good year",
      "Detail": "Revenue grew 8%.", "Source": "https://example.com/report", "Period": "FY2026", "Written by": "Claude" }
  ],
  "figures": [
    { "Company": "Example Co", "Ticker": "EXC", "Period": "FY2026", "Metric": "Employees", "Group": "", "Value": "1200",
      "Unit": "people", "Source": "https://example.com/report", "Written by": "Claude" }
  ]
}
```

When that folder can't be reached, or has no `Companies to follow.json`, append the rows to the two tabs of the Google sheet, as before. The tool
offers those after it compares a fresh copy of the sheet.

## Instructions for the writer

These are the same whoever writes the notes.

1. Take the companies in `Companies to follow.json` (see above). Only when that file isn't there, make the list from the sheet: the watchlist tab, shares held directly on the platforms in
   `company_platforms` (from the holdings tab, names and tickers only) and the top
   `company_top_count` companies in the top-companies tab, minus any whose watchlist `Follow`
   cell says `no`. Skip funds, cash and term deposits. Use only names and tickers.
   **Never copy holdings, amounts or anything else from the sheet into notes or searches.**
2. For each company, find its latest annual report (and the half-year report if it is newer)
   from the company's investor relations page, the SEC, the NZX or the ASX. Skip a company whose
   latest report already has rows (same `Period`) unless asked to redo it.
3. Write rows for that report, in plain English, about one screen in total:
   - 1 `Summary`: what the business did this year and why.
   - 2–5 `Change`: what is different from the year before (segments, margins, debt, strategy,
     management, dividends, share count), with the figures.
   - 1–3 `Outlook`: guidance or plans the company gave, with its own numbers.
   - 1–3 `Risk`: new or growing risks, including ones the company flags itself.
   - 0–3 `View`: summaries of public analysis or commentary from other sources (analysts,
     reputable financial press, research sites), each with a link, saying whose view it is.
   - `People` rows (with the date) for changes of chief executive, finance chief, chair or
     other senior managers, saying who left, who came in and from where.
   - 3–6 `Peer` rows, once per company (skip if it already has them): listed companies in the
     same industry and of a similar kind, chosen worldwide rather than from the company's home
     market, so a mix of local and international names where the closest rivals are overseas.
     Put the ticker Yahoo Finance uses in brackets in the Headline: the US listing or ADR where
     there is one, otherwise the exchange suffix (`.NZ`, `.AX`, `.L`, `.PA`, `.AS`, `.ST`, `.T`,
     `.HK`, `.KS`, …). Add one line on why they compare. Prefer peers the company itself names
     as competitors. Skip private companies: they have no figures to compare.
   - `Capex` rows for the major capital projects the report describes (what, where, how much,
     when it should finish), so they show under Major capital spending.
   - `Event` rows for dated events worth marking on the chart that the SEC data won't show
     (e.g. NZX/ASX announcements, an acquisition, a profit warning, a capital raise).
   - `Upcoming` rows for announced dates in the next six months, every run (not tied to a report):
     results (`Half-year result`, `Full-year result`, `Q3 results`), dividend ex-dates with the
     amount when declared (`Final dividend 12c (ex-date)`), and the annual meeting. Use only dates
     the company has published (its investor calendar, an NZX/ASX or SEC announcement), with that
     page as the Source. Skip a date already in the tab; if the company moves one, add a new row
     with the new date and say so in Detail. NZX and ASX companies matter most here, because the app
     can only estimate their dividends and has no results dates for them otherwise.
   - In the `Company figures` tab, for the same report: `Employees` (staff at year end),
     `Revenue by market` (by region or country, as the report splits it), `Revenue by segment`
     (by business or product line), and up to three other figures the report highlights. Give the
     year before too when the report shows it, so changes can be worked out. Use the report's own
     currency and say so in `Unit`. Skip a company whose latest `Period` already has figure rows.
   - Also in the `Company figures` tab, for companies outside the SEC (NZX, ASX and other
     listings, where Yahoo keeps only about four years): the history the app charts, one row per
     figure per period, with metrics named exactly `Revenue`, `Operating profit`, `Net profit`,
     `EPS`, `Dividend per share` and `Capital spending` (blank Group). Go back 10 financial years (`FY2016`…), using
     the multi-year summary most annual reports carry, once per company; then add each new year.
     Add the half-year results too, with Period `HY2026` for the six months, so the app can show
     first and second halves (it works out the second half from the full year). Put amounts in
     `NZD m` / `AUD m` (or the report's currency) and EPS and dividends in `cents` or the currency.
   - For NZX companies, an `Imputation` row (blank Group, Unit `%`) with how much of the latest
     dividend was imputed, e.g. `100` for fully imputed. The app uses it for the gross dividend yield.
   - Where public sources give them (company research pages, NZX/ASX market news), `Price target`
     rows (Low / Average / High / Analysts) each run, and an `EPS forecast` row before each result.
     Skip them when no public source has them; never guess.
   - Once a month, one `Sector` row for each of the 11 sectors (Company = `Information technology`,
     `Communication services`, `Consumer discretionary`, `Consumer staples`, `Financials`,
     `Industrials`, `Health care`, `Energy`, `Materials`, `Real estate`, `Utilities`): Headline =
     the main thing moving it now, Detail = two sentences on what is driving it and what to watch
     (rates, prices, demand, regulation), from public market commentary. Date = the run date.
   - Rows with Company `Economy` (no ticker), for Market update:
     - `Upcoming` rows for the next two months of NZ and Australian releases the app doesn't have
       built in: Stats NZ CPI, GDP and labour market (unemployment), REINZ house prices, ABS CPI,
       GDP and jobs. Headline e.g. `NZ CPI (Dec quarter)`, `NZ GDP (Sep quarter)`, `Australian CPI`.
       Use the publisher's own release calendar as the Source; skip dates already in the tab.
     - A `Dairy auction` row for each Global Dairy Trade event since the last run: Date = the
       auction date, Headline = the GDT price index change, e.g. `+1.5%`.
     - A `Mortgage rates` row once a month: Headline = the main banks' typical advertised rates,
       e.g. `Floating 6.1; 1 year 4.9; 2 years 5.0` (from a public comparison page).
     - An `OCR track` row after each RBNZ Monetary Policy Statement: Headline = its projected cash
       rate by quarter, e.g. `2027-03 2.25; 2027-06 2.25; 2027-12 2.5`.
4. Every row gets a `Source` link and `Written by`. State facts from the source; mark opinions
   as such. Don't recommend buying or selling.
5. Append rows; don't change or delete rows someone else wrote.
6. Never copy amounts from your own sheets into either tab: only public figures from the reports.

## Switching writers

- **Claude (now)**: a scheduled Claude task follows the instructions above each month, using the
  Dropbox connector for the folder of the Finance Tool, or the Google Sheets connector when that isn't there.
- **A local model (later)**: a helper on your own computer that runs a local model (for example
  through Ollama) follows the same instructions and writes the same file with `Written by` = `Local model`.
  Nothing else changes: the app, the tab and the chart stay the same, and older rows stay.
- **You**: type rows in yourself at any time.
