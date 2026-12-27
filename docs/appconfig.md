# The AppConfig tab

The app reads a tab called **AppConfig** in your sheet to learn where everything is.
Keeping this map in the sheet means the code never contains your column names, and
when the sheet changes you fix one row instead of waiting for a code change.

Columns are found by **header text** plus **occurrence** (1 = first column with that
header, 2 = second, …), not by letter. Inserting, deleting or moving columns is safe.
Renaming a header is the one change that needs an AppConfig edit; the Home screen's
"Sheet health" card names any column it can no longer find.

The Finance Tool (`desktop/`) has this tab too, and says beside it what each row finds and
what is wrong. It reads its explanations of the settings from the table below.

Header row 1 of the tab:

| Type | Key | Label | Tab | Header | Occurrence | Parent | Group | Formula | Value | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |

Rows whose Type is blank or starts with `#` are ignored.

## Row types

### `setting`

Key and Value.

| Key | Meaning | Default |
| --- | --- | --- |
| `header_row:<Tab>` | Row number of that tab's header row | 1 |
| `month_field` | Field key whose column holds month labels such as `Oct/2026` | `month` |
| `years_marker` | Text in the month column that starts the yearly rows (4-digit labels) | `Year:` |
| `goals_marker` | Text in the month column after the yearly rows | `Goals/Budget:` |
| `actual_month_fields` | Comma-separated field keys of date/month columns in the bank tables. The latest month found is the last *actual* month; later months are forecast. | none |
| `last_actual_month` | Fallback if there are no bank tables, e.g. `Oct/2026` | none |
| `day_to_day` | Formula for day-to-day spending on Home | none |
| `day_to_day_budget` | Monthly plan to compare day-to-day spending with | none |
| `currency`, `locale` | Number formatting, e.g. `NZD`, `en-NZ` | `USD`, device |
| `small_band` | Breakdown bands smaller than this are hidden | 5 |
| `holdings_spreadsheet_id` | ID of the separate investments workbook (read-only, same Google sign-in). Named by `dataset` rows. | none |
| `gap_from`, `gap_to` | Series columns whose yearly growth the Investments "where the gap comes from" steps start and end at | none |
| `overseas_classes` | Comma list of asset classes counted as overseas for the currency note | common share classes |
| `home_currency_exposure` | Currency-exposure value that counts as hedged | `currency` |
| `gaps_adjust_categories` | Comma list of world-gap categories the "Adjustment" row is spread over when it is included | none |
| `idx_check_columns` | Index check: three `fundupdates` header names, `fund \| its index \| market` | none (section hidden) |
| `fund_fit_amount` | New money tried in each candidate fund | 5000 |
| `hedge_unhedged`, `hedge_hedged` | Series columns for the same shares unhedged and hedged | none |
| `fx_column`, `fx_invert`, `fx_label` | Exchange-rate column in the series; `yes` to show 1 ÷ the rate; tile name | none, no, `Exchange rate` |
| `home_rate_column`, `foreign_rate_column` | Cash-rate columns (in %) for the hedging gain or cost | none |
| `hedge_main_share`, `hedge_other_rate` | Share of a global fund in the main foreign currency; assumed rate (%) for the rest | 0.65, 2 |
| `scenario_amount`, `scenario_years`, `scenario_growth` | The hedged vs unhedged example | 10000, 10, 0.07 |
| `hedge_tiles` | `hedgeinputs` keys shown as tiles, e.g. `hedged_share:%, house_value:$` | none |
| `plan_columns` | Future: the yearly plan's headers, `age=…; year=…; income=…; pension=…; investments=…; added=…; inheritance=…; expenses=…; leftover=…` | none |
| `whatif_return`, `whatif_inflation` | Future → Plan check: your usual return (before tax) and inflation, to hold against the plan's own | 0.08, 0.03 |
| `pension_planning_age` | Future → Plan check: a later pension age to try the plan with | the plan's |
| `part_time_age`, `full_retirement_age`, `pension_amount`, `pension_age` | Future: override what is worked out from the plan's columns | from the plan |
| `fif_drag` | Future → Plan check: tax drag taken off your usual return | 0.014 |
| `reserve_years`, `reserve_rate` | Future: years of spending held at a lower rate from two years before full retirement, and that rate | 2, 0.03 |
| `locked_until_age` | Job loss: savings in `locked` balance rows open at this age | 65 |
| `jobloss_age`, `jobloss_last_age` | Job loss: age the screen opens at, and the last age shown | 50, 58 |
| `gross_annual_pay` | Job loss: yearly pay before tax, used when there's no `gross_pay` field | none |
| `target_flag_share`, `target_flag_amount` | Against budget: a target line is flagged when the year's outlook misses by more than both | 0.15, 500 |
| `plan_compare_spending` | Against budget: formula for yearly spending compared with the plan's model (`model=` in `plan_columns`) | `expenses_total` |
| `track_columns` | Against budget: `spend_track` headers, `spend=…; income=…; avg12=…` (the first column holds the month) | `Spending`, `Investment income`, `12-month average` |
| `track_target_column` | Against budget: `spend_grid` column holding the monthly spending target | `Target` |
| `spending_target` | Monthly spending target when there's no `spend_grid` | none |
| `withdrawal_rate` | Rate the investment income is worked out at | 0.04 |
| `asset_columns` | More → Home assets: headers that differ from the defaults, e.g. `item=Appliance` (keys room, item, brand, bought, ended, age, life, status, price, replace, paid) | Room, Item, Brand, Purchase Date, End Date, Years, Expected Life, Status, Market Price, Replacement Cost (NZD), Paid (NZD) |
| `asset_due_share` | Share of expected life at which an item counts as due | 0.9 |
| `asset_groups` | More → Home assets: your own groups, checked before the built-in ones, as `Group=word, word; …` (a word matches the start of a word in the item's name), e.g. `Bikes=bike, helmet; Camping=tent` | built-in: Property, Vehicles, Furniture, Phones & wearables, Personal care, Computers & IT, TV & audio, Kitchen appliances, Laundry & cleaning, Heating & air, Garden & tools, Fitness, Other |
| `asset_life` | Usual life in years for a group, used when an item has no Expected Life, e.g. `Computers & IT=4; Bikes=6` | Property 50, Vehicles 12, Furniture 15, Phones & wearables 3, Personal care 5, Computers & IT 5, TV & audio 8, Kitchen appliances 8, Laundry & cleaning 10, Heating & air 12, Garden & tools 8, Fitness 10, Other 8 |
| `asset_room_groups` | Group for things whose name matches no group, by room, e.g. `Extras=Phones & wearables; Garage=Fitness` | Kitchen → Kitchen appliances, Laundry → Laundry & cleaning, Auto → Vehicles, Garden/Garage/Outside/Deck → Garden & tools, Office → Computers & IT, Bathroom → Personal care, Bedroom/Living/Dining/Hallway → Furniture |
| `asset_skip_groups` | Comma list of groups left out of the group value curves and replacement plan until changed on a device (set it blank to count everything) | Property |
| `partner_label`, `partner_ref_group` | More → partner section: its name, and the reference Group shown in it | `Partner`, the label |
| `partner_from` | Month two people start being modelled, e.g. `Sep/2027` (else reference `partner_from`) | none |
| `partner_food` | Formula for food, compared in the 12 months before and after `partner_from` | none |
| `upcoming` | More → Coming up: comma list of `amount field \| note field \| label` | `oneoff \| oneoff_comment \| Planned` |
| `holdings_stale_days` | Home: holdings older than this are flagged | 45 |
| `limit_company` | Investments → Risk: flag one company (shares held directly) above this share of all investments; each device can change it with a slider | 10% |
| `limit_group` | Investments → Risk: flag one platform, sector or foreign currency above this share | 25% |
| `home_currency` | Your own currency, left out of the currency flags | NZD |
| `returns_exclude` | Investments → your returns: comma list of balance keys left out (e.g. crypto) | none |
| `payroll_balance` | Balance key that payroll retirement contributions go into (added to its money in for its own return) | none |
| `payroll_contribution_rate` | Share of gross pay paid in by payroll, which the sheet counts as growth; overrides reference `ks_payroll_rate` | reference, else 0 |
| `track_balances` | Home → On track: comma list of balance keys counted as investments when comparing with the plan's `investments` column | every balance that isn't `debt` |
| `whatif_volatility` | Future → Range of outcomes: how much the yearly return swings around the what-if return (standard deviation) | 0.15 |
| `target_mix` | Investments → Mix against your target: target share of each holdings asset class, e.g. `Global shares=55; NZ shares=15; Cash / term deposit=30` (percent or fractions; scaled to add up to 100) | none (section hidden) |
| `drift_alert` | Points off the target mix before Home flags it | 5 |
| `subscription_ignore` | Spending → Subscriptions: comma list of merchant names never listed | none |
| `company_top_count` | Investments → Companies: how many of the biggest company exposures (`topcos`) get the drill-down | 10 |
| `company_platforms` | Investments → Companies: comma list of holdings platforms whose shares get the drill-down, e.g. `IBKR, Sharesies` (only asset classes containing "shares"; write a ticker in brackets in the holding's name, e.g. `Example Co (EXC)`, to match exactly) | none |
| `company_skip` | Investments → Companies: comma list of company names left out | none |
| `market_indexes` | Investments → Companies → Market update: comma list of `Label (SYMBOL)` using Yahoo Finance symbols, e.g. `NZX 50 (^NZ50), S&P 500 (^GSPC), NZD/USD (NZDUSD=X), US 10-year rate (^TNX)`. `none` hides the market update | NZX 50, ASX 200, S&P 500, Nasdaq, Dow Jones, MSCI World (URTH), FTSE 100, Euro Stoxx 50, DAX, Nikkei 225, Hang Seng, emerging markets (EEM), NZD/USD, NZD/AUD, US 10-year rate, gold, oil, VIX |
| `members:SYMBOL` | Market update → tap an index → "What moved it": the index's members to break its move down by sector and company, e.g. key `members:^NZ50`, value `Example Co (EXC.NZ, Health care); Other Co (OTH.NZ, Utilities)` with Yahoo Finance tickers | Built-in lists of the ~20–30 largest members for each default share index except emerging markets |
| `move_alert` | Home alerts: flag a followed company whose share price moved more than this in a week (up or down) | 10% |
| `share_alerts` | Home "Shares worth a look": a followed company whose P/E is outside its usual range (once its page has been opened on this device), near its 52-week low, or (held shares) going ex-dividend in the next two weeks. `none` hides it | on |
| `sector_weights:^NZ50`, `sector_weights:URTH`, `sector_weights:^GSPC` | Sector weights of the NZX 50, MSCI World and S&P 500 used by Market update → Your sectors against the market and the sector panels, e.g. `Health care 26; Utilities 20; Industrials 20`. Built-in approximate weights (late 2025) are used otherwise | built in |
| `market_dates` | Investments → Companies → Market update → Coming up: key dates, `YYYY-MM-DD What` separated by `;`, e.g. `2026-12-10 Fed rate decision; 2027-01-21 NZ CPI`. Shown with the built-in dates (RBNZ, RBA and US Fed decisions, US inflation and jobs reports, to February 2028) from a week back to 30 days ahead; a date typed here replaces a built-in one for the same event. Company notes rows with Company `Economy` and Kind `Upcoming` are added too | none |
| `ocr`, `ocr_next` | Market update → Rates and mood: the RBNZ official cash rate (e.g. `2.25`) and the date of its next decision (`YYYY-MM-DD`). Yahoo doesn't carry them | none |
| `econ_series` | Market update → NZ economy, Rates and mood, Coming up: swap the FRED series behind a figure, `key=SERIES` separated by `;`, e.g. `nz_cpi=NZLCPALTT01CTGYQ; nz_house=QNZR628BIS`. Keys: `nz_cpi`, `nz_unemp`, `nz_gdp`, `nz_house`, `nz_3m`, `nz_10y`, `us_cpi`, `us_unemp`, `us_jobs`, `us_fed`, `us_10y`. Use it if a figure shows "No figure" or an old period | built in |
| `mortgage_rates` | Market update → Rates and mood: bank mortgage rates, e.g. `Floating 6.1; 1 year 4.9; 2 years 5.0` (no free source has them). Or Company notes rows with Company `Economy`, Kind `Mortgage rates` | none |
| `ocr_track` | Market update → NZ economy: the RBNZ's own projected cash rate from its latest Monetary Policy Statement, `YYYY-MM rate` separated by `;`, e.g. `2027-03 2.25; 2027-12 2.5`. Or Company notes rows with Kind `OCR track` | none |
| `gdt` | Market update → Commodities: Global Dairy Trade auctions, `YYYY-MM-DD change%` separated by `;`, e.g. `2026-12-02 +1.5; 2026-11-18 -0.8`. Or Company notes rows with Company `Economy`, Kind `Dairy auction` | none |
| `years_markets` | Companies → Years → Where this year sits: the markets to pick from, same format as `market_indexes` | S&P 500, NZX 50, ASX 200, Nasdaq, Dow Jones, MSCI World (URTH) |
| `years_compare` | Companies → Years → Year by year: the rows ranked each year, same format as `market_indexes` (plus every `yearlyreturns` series) | NZX 50, ASX 200, S&P 500, Nasdaq, emerging markets (EEM), gold, oil, Bitcoin (BTC-USD) |
| `commodities` | Market update → Commodities: the list, same format as `market_indexes` | Gold, silver, copper, oil, natural gas, wheat |

### `field`

One column the app reads: Key (your own short name), Label (shown in the app), Tab,
Header, Occurrence. For a column that breaks down a spending category, also set
**Parent** (the category key) and **Group** (`nc` needs continuous, `no` needs one-off,
`wc` wants continuous, `wo` wants one-off, `wp` wants premium, `wx` wants other).

These field keys have a fixed meaning:

| Key | Meaning |
| --- | --- |
| `income_total` | Total income after tax for the month/year |
| `expenses_total` | Total spending |
| `invest_net` | Money put into investments (negative = sold) |
| `invest_total` | Investing plus mortgage principal |
| `oneoff`, `oneoff_comment` | One-off spending and its note (shown on Home) |
| `invest_growth`, `invest_addition` | Optional: used to split the investment change and to check balances |

### `source`

An income source in the money flow: Key, Label, Formula. Whatever is in
`income_total` but not in a source shows as "Other income". A negative source shows
as "Tax and income adjustments" on the way out.

### `category`

A spending category: Key, Label, Formula, Group (`need`, `want` or `mixed`; sets its
colour). Put `capped` in Value to never let it exceed what is left of total spending
after the other categories (useful for one-off costs that are also counted elsewhere).
Spending not in any category shows as "Other spending".

### `bucket`

Needs/wants totals for the trends screen: Key, Label, Formula, Group (the code).
Detail `field` rows with the same code in their Group column are the columns inside that
part, so Spending can drill from a part (e.g. wants, one-off) to its columns and merchants.

### `balance`

**Formula** (optional): the field key holding money added to this balance each month, so
Investments can show its own return over the last three years.

An end-of-month balance shown on Home: Key (a field key), Label, Group
(`debt` for loans stored as negative numbers, `locked` for money you can't reach yet,
blank otherwise).

### `banktable`

One bank-statement table, so Spending can list merchants inside each category.
Its columns are ordinary `field` rows first (with Tab and Header pointing at the table).

- **Key**: a short name, e.g. `card`.
- **Formula**: roles and field keys, `month=…; amount=…; category=…` plus the text roles
  for the style: `text=` (card), `type=; payee=; memo=` (account), `text=; merchant=` (wise).
- **Value**: `negative` when spending is a negative amount (bank accounts); blank or
  `positive` when spending is positive (card statements).
- **Group**: the style, `card`, `account` or `wise`.

Payments to and from people are never named: transfers whose payee doesn't look like a
business show as "Payment to a person or account" or "Money received from others".

### `bankcat`

Which bank categories belong to a sheet column. Key is the column's field key; Value is a
comma list of category names as they appear in the bank table (case doesn't matter).
Rows whose category isn't listed are ignored.

### `merchant`

A naming rule for messy descriptions. Key is the name to show; Value is a pattern
(a regular expression, case doesn't matter), e.g. `fresh ?mart`. The first match wins.
Without a match the app tidies the description itself: it drops card prefixes,
numbers, foreign-currency notes and place names listed in the `merchant_places` setting
(a comma list), then keeps the first three words.

### `task`

A reminder shown on the Status screen (More → Status and checklist) in the months it is due.

- **Key**: a short id; **Label**: what to do, e.g. "Paste the card statement".
- **Group**: `monthly`, `quarterly` (due in Jan, Apr, Jul and Oct) or `yearly`.
- **Value**: for yearly tasks, the month(s) it is due, e.g. `Apr` or `4, 10`. Optionally the day of
  the month it falls due: `21` (monthly or quarterly), `1st`, `Apr 1st`, `4, 10 day 15`. A reminder with
  a day opens on that day and stays open until ticked; then it shows the next due date. Without a day,
  a reminder is for last month's figures, as before.
- **Notes**: optional extra detail.

Ticks are kept on each device, per month. The Status screen also checks on its own whether
each bank table has rows for last month, whether month and year rows exist for this year
(and next year from October), and which bank categories aren't linked by a `bankcat` row.

### `dataset`

A block of cells the Investments screen reads from another workbook.

- **Key**: which data it is: `series` (monthly index columns, first column the date),
  `funds` (growth of 100 per fund, same dates), `subjects` (picker list: id, label, group,
  method, show), `holdings` (platform, holding, value, value date, asset class, currency
  exposure; then optional columns found by their header: `Units`, `Cost (NZD)` (what you paid in
  total, for gain or loss), `Fees`, a header containing `sector`, one containing `region`, and `Bought` (the date you bought, shown
  as a marker on the company's price chart). Write
  the ticker in brackets in the holding's name, e.g. `Example Co (EXC) – 10 shares`, so lines for the
  same company are added together), `returns12m` (12-month return by holding; a last text-only row becomes the note)
  or `gaps` (category, kind Sector/Region/Adjustment, your $, your %, market %, gap).
  Optional, each adds a section: `snapshots` (one row per holdings snapshot: date first, then
  any measures; columns with "distance" in the name are drawn over time, "Notes" is shown as text),
  `fundupdates` (quarterly fund figures, date first; see `idx_check_columns`), `topcos`
  (company, sector, country, …, a `Total…` column, a `% of all…` column and optionally a `Ticker` column used by the company drill-down), `watchlist` (Company, Ticker, Note, and an optional Follow column: `no` leaves a company out of the annual report notes, for Investments → Companies), `yearlyreturns` (your own yearly return series for Companies → Years: a `Year` column, then one column per series in percent, e.g. NZ cash or a KiwiSaver fund; mark the running year with `*`, e.g. `2026*`), `companynotes` (notes from annual reports and other sources, and key events for the share price chart; see `docs/company-notes.md`), `companyfigures` (staff numbers, revenue by market or segment and other figures from annual reports, one row per number; see `docs/company-notes.md`), `fundmixes`
  (Fund, Platform, Fee, Tax, Shares %, Source, then one column per gap category, named exactly
  as in `gaps`), `hedgechoices` (shown as a table), `hedgeinputs` (key, value, label, source)
  and `hedgeplan` (risk, kind, text; kinds with "protect" or "expos" in them get a coloured edge).
  `plan` (Future): a yearly plan in this sheet (leave Value empty), one row per year of age;
  name its columns with `plan_columns`. Part-time and full retirement ages, part-time pay and
  the pension are worked out from its income and pension columns.
  Optional `plan_columns` names for job loss and the partner switch: `food`, `travel`, `misc`,
  `fun`, `low_food`, `low_travel`, `partner_income`, `partner_food`, `partner_travel`,
  `partner_misc`, `partner_fun`. Add `#n` to pick the nth column with the same header.
  `scenario_inputs` (Future, job loss): key/value rows with a "Key" and a "Value" column:
  `rd_years`, `rd_first`, `rd_per_year`, `rd_cap`, `rd_notice`, `rd_leave`, `rd_tax`,
  `lean_food`, `lean_travel`, `lean_misc`, `lean_fun`. Field `gross_pay` (pay before tax,
  monthly) sets the pay redundancy is worked out on.
  `plan_columns` can also name `model` (the plan's spending-model total, compared with what you
  spend on Spending → Against budget).
  `platformfees` (Investments → Platforms): one row per way of investing on a platform, so fees can be
  kept up to date in the sheet. Columns found by header: `Platform`, `Option`, `Kind` (`fund` or `shares`),
  `Fund fee` (yearly; for share platforms the fee of the world ETF you'd hold there), `Admin fee` (yearly),
  `Monthly` (NZ$ subscription), `Trade %`, `Trade min`, `Trade max`, `Trade flat` (brokerage per order, in
  `Fee currency` NZD/USD/AUD), `FX %` and `FX min` (currency exchange each way), `Buy/sell %` (fund
  transaction fee), `Covered a month` (NZ$ of orders a plan covers), `Covered auto-invest` (NZ$ of
  auto-invest orders it covers), `FX on dividends` (`yes` when the platform changes foreign dividends
  into NZ$), `Offers`, `Watch out`, `Source`,
  `As at`, `Match` (words found in your holdings' Platform column, comma-separated; default the platform
  name) and `Yours` (`yes` on the option you use on that platform). Percentages can be typed `0.5%` or `0.5`.
  Without this tab the app uses the public fees built into `src/model/platforms.ts` (same columns, so copy
  them into the tab to start). Optional settings: `platform_usd` (NZ$ for one US$), `platform_orders`
  (buy orders a year), `platform_new_money` (new money a year).
  `reference`: reference figures, rows with Key, Figure, Value, As at, Source and Group columns.
  Keys the app reads: `cpi_YYYY` and `cpi_latest` (inflation), `ks_payroll_rate`, `plan_return`,
  `pension_age_law`, `pension_age_plan`, `cost_stress`, `severe_fall`. All rows show in More.
  `assets` (More → Home assets): your list of things owned, one row each, found by the Item header.
  A row without a Purchase Date has no age: it stays in the list, and never counts as due. Rows below a second row
  with the same headers are things to buy, and count nowhere in the app.
  Paid gives a straight-line value now and depreciation a year; Replacement Cost (else Market Price) gives the cost to replace.
  The page filters by room, search text and wear, sorts several ways, and totals each room.
  Groups (a `Category` column, header set with `asset_columns` key `group`, else words in the item's name, then its room;
  or switch the page to group by room alone)
  get value curves over time and a replacement plan: when each thing is due and its cost with a yearly price rise.
  Groups can be ticked on or off and the chart's start year picked on each device.
  `spend_track` (Spending → Against budget): one row per month, the month in the first column,
  with spending, what the investments could pay and the 12-month average (see `track_columns`;
  signs don't matter). `spend_grid`: a monthly target column and columns headed by an age
  (e.g. `55`) holding the projected monthly investment income at that age.
  `tax` (More → Tax): a tab in IRD's layout, first row headers, one row per payer or
  statement per tax year (named by the year it ends): Tax Year, Income type (Employment,
  Interest, Dividends, Overseas income, Rental, PIE, Other income, Donations, or Filed result for
  IRD's own refund − / tax to pay), Payer, Date, Gross income, Tax deducted (PAYE, RWT, tax paid
  in a PIE), Tax credits (imputation, overseas tax paid), Expenses (rental), Document. Change the
  headers with `tax_columns` (`year=…; type=…; payer=…; date=…; gross=…; deducted=…; credits=…;
  expenses=…; document=…`). An older wide layout without an income-type column also works:
  `tax_columns` names `kind` and `name`, and `tax_groups` lists `Type=gross/deducted/credits/expenses`
  header refs (`A|B` takes the first filled, `Header#2` the second column of that name), with
  `tax_summary_name` and `tax_summary` (`Label=column; …`) for its yearly summary row.
  The page lays each year out like IRD's assessment: income by type, tax on it (rates built in,
  or `tax_brackets_YYYY` in the reference figures, e.g. `15600:10.5%, …, :39%`), credits, result;
  every line opens to its payers. With no employment gross for a year, pay before tax comes from
  the plan tab (`tax_pay_field`, default `gross_pay`; `tax_paye_field` for PAYE).
  "Still to collect" is everything with figures last tax year, matched by payer and type.
- **Tab** and **Header**: the tab and an A1 range, e.g. `A2:AB80`. The first row of the range
  holds column names.
- **Value**: the `setting` key holding the workbook ID, e.g. `holdings_spreadsheet_id`.

A dataset that can't be read is listed under missing on the Status screen.

### `target`

A line on Spending → Against budget. **Label** is shown; **Formula** uses field keys, read on
the goal row for the year (the 4-digit rows under the `goals_marker` row), on the actual months
so far, and on the year row for the outlook. Lines whose goal cells are blank are left out.
**Group** `more` marks income and saving lines, where coming in under is the miss.
Without any `target` rows the app uses total income, spending, investing and each category.
Tap a line to drill down: its detail columns (fields whose Parent is the line's field, or a
category whose formula starts with it), each with its own goal where the goal row has one,
then month by month and the merchants from the bank tables.

### `csp`

A line of the conscious spending plan (Spending → Conscious spending).

| Column | Meaning |
|---|---|
| Key | A short id |
| Label | The line's name, e.g. `Rent / Mortgage` |
| Parent | Which spending total it comes out of: `need`, `want`, or blank for money that isn't spending (investing, mortgage principal) |
| Group | The section: `fixed`, `invest`, `savings` or `guiltfree` |
| Formula | Fields added up, e.g. `shelter - principal - house_contrib` |

Needs not on any line show as Miscellaneous in fixed costs; wants not on any line (and any gap to `expenses_total`)
show as guilt-free spending, so the sections always add up. Use detail fields (ones with a Group code) in formulas,
so the leftover lists don't repeat them. Income is the `source` rows; the optional `csp_gross` setting names a gross
pay field. Without any `csp` rows, each needs/wants bucket is a line.

### `benchmark`

A series column to compare against. **Key** is the column name, **Label** the name shown.
Group `yardstick` means the label is used for naming only and no line is offered in the picker.

### `gapstep`

One step between `gap_from` and `gap_to`. **Label** is shown; **Formula** uses series column
names joined by `+` and `-`, each meaning that column's yearly growth,
e.g. `mix_without_local - global_shares`. Add a last step ending at `gap_to` so the steps add up.

## Reference keys for the Future tab

Rows in the `reference` dataset (Key, Figure, Value, As at, Source, Group) that Future reads:

| Key | Meaning |
| --- | --- |
| `cpi_YYYY` | Inflation in that year (e.g. `cpi_2024` = `2.2%`). The last 20 years are charted beside the return and inflation grid. |
| `nzs_age` | Pension age by law (default 65) |
| `nzs_single_alone`, `nzs_single_sharing` | Pension a year after tax, single living alone / sharing |
| `nzs_couple`, `nzs_couple_each` | Pension a year after tax for a couple who both qualify, together / each (each is also the rate when only one qualifies) |
| `nzs_residency` | Text describing the residency rule, shown in the note |

## Formulas

Field keys and numbers joined by `+` and `-`, for example `shelter - principal - house_share`.

## The sample

`src/sample/sampleSheet.ts` builds a made-up sheet with its own AppConfig tab; it is
the best worked example.
