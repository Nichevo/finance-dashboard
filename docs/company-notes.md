# Company notes: annual report insights and key events

Investments → Risk → Companies shows, for each company you follow closely:

- **What's going on**: a short summary of its latest annual report, what changed from the year
  before, its outlook and plans, risks to watch, and other public views of it, with earlier years
  behind a button.
- **Key events** on its share price chart, numbered, with a list underneath.
- **Forecast**: revenue, profit, free cash flow and earnings per share for up to 10 years,
  worked out on the device from the company's own past figures, with sliders.

The notes come from a `Company notes` tab in the sheet. The app only reads it. Whoever writes the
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
| `Kind` | `Summary`, `Change`, `Outlook` (also guidance or forecasts the company gives), `Risk`, `View` (other people's analysis), or `Event`. |
| `Headline` | One short sentence. |
| `Detail` | One to three sentences, with figures where they help. |
| `Source` | A link to where it came from (the report, the announcement, the article). |
| `Period` | The report it belongs to, e.g. `FY2025`. Notes are grouped by this; the newest is shown first. |
| `Written by` | `Claude`, `Local model`, `Me`, … shown under the notes. |

Rows with Kind `Event` and a date are drawn on the share price chart alongside the automatic
events (annual reports and notable announcements from the SEC, dividend rises and cuts, share
splits, and the biggest price moves in the range).

## Instructions for the writer

These are the same whoever writes the notes.

1. Make the list of companies: the watchlist tab, shares held directly on the platforms in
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
   - `Event` rows for dated events worth marking on the chart that the SEC data won't show
     (e.g. NZX/ASX announcements, a new CEO, an acquisition, a profit warning, a capital raise).
4. Every row gets a `Source` link and `Written by`. State facts from the source; mark opinions
   as such. Don't recommend buying or selling.
5. Append rows; don't change or delete rows someone else wrote.

## Switching writers

- **Claude (now)**: a scheduled Claude task follows the instructions above each month, using the
  Google Sheets connector to read the watchlist and append rows.
- **A local model (later)**: a helper on your own computer that runs a local model (for example
  through Ollama) follows the same instructions and appends rows with `Written by` = `Local model`.
  Nothing else changes: the app, the tab and the chart stay the same, and older rows stay.
- **You**: type rows in yourself at any time.
