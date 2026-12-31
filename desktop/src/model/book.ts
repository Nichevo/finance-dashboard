/**
 * The master file: every bank row with its category, and what the tool needs to
 * remember between months. It is saved as one readable JSON file.
 */
import type { BillChoices } from './bills';
import { monthOf } from './dates';
import type { Entry } from './entry';
import type { Holding } from './holdings';
import type { Measure } from './measures';
import { withOverallTotals } from './planColumns';
import type { Priced } from './priced';
import type { Shape } from './shape';
import type { Share } from './shares';
import { inOnePiece, isPart, wholeId } from './split';
import { COLUMNS, KINDS, facts, type Balance, type Facts, type Kind, type Statement } from './statements';
import { readTabs, writeTabs } from './tabFile';
import { withOwnLooks } from './tabLooks';
import type { PlanReset } from './resets';
import type { Tab } from './tabs';
import { catKey, cents, squash } from './text';
import type { PlanTry } from './planTry';
import type { OwnWay } from './variables';
import { emptyRates, nextNzd, type WiseRates } from './wise';
import type { OtherWorkbook } from './workbooks';

export interface Txn extends Facts {
  kind: Kind;
  /** The statement file's own columns, as text. */
  raw: string[];
  /** '' means it isn't counted (money moving between your own accounts). Missing means still to decide. */
  category?: string;
  /** Who set the category: it came with the Google copy, the tool filled it in, or you chose it. */
  by?: 'google' | 'tool' | 'you';
  /** Only when it was moved to another month than its date's. */
  month?: string;
  /** Wise rows: what it cost in New Zealand dollars. */
  nzd?: number;
  /** The statement file it was first seen in. */
  file?: string;
  /** Its row number in the Google sheet's bank tab, once it is there. */
  sheetRow?: number;
}

/** One statement file that has been added. */
export interface StatementRecord {
  file: string;
  kind: Kind;
  account: string;
  from?: string;
  to?: string;
  balance?: Balance;
  /** Rows in the file, how many of them were new, and what they add up to. */
  count: number;
  fresh: number;
  sum: number;
  /** ISO date and time it was added. */
  added: string;
}

/** What each column of a bank table in the Google sheet holds: "raw:3" is the file's fourth column. */
export type Role = `raw:${number}` | `rate:${string}` | 'category' | 'month' | 'year' | 'week' | 'balance' | 'details' | 'nzd' | 'rateKey' | 'other';

export interface SheetBlock {
  /** Column number of the first column to paste, counted from 1. */
  first: number;
  roles: Role[];
  /** The first empty row below the table. */
  nextRow: number;
  /** The first row further down that has something else in these columns. Not set when there is nothing. */
  below?: number;
}

/** A transaction the Google sheet has twice. */
export interface Double {
  kind: Kind;
  id: string;
  row: number;
  firstRow: number;
}

export interface GoogleSheet {
  tab: string;
  blocks: Partial<Record<Kind, SheetBlock>>;
  doubles: Double[];
  /** The Wise rates after the last row that is in the sheet. */
  rates: WiseRates;
  /** ISO date and time the copy was loaded, and the file's name. */
  loaded: string;
  file: string;
  /** Missing in a master file that was made before the tool read these. */
  plan?: PlanPlace;
  /** The other tabs that the formulas of the planning and the bank tab look at, also where the tool has figures of its own. */
  looksAt?: Record<string, string[]>;
}

/** Where the planning tab has everything, so that changes can be taken there. */
export interface PlanPlace {
  tab: string;
  /** The last month that is over in the sheet. */
  over: string;
  /** Column numbers by key, and row numbers by month. A year's row has its budget. */
  columns: Record<string, number>;
  rows: Record<string, number>;
  /** The columns of holdings that have their forecasts somewhere else than their values. */
  ahead?: Record<string, number>;
  /** The first row under the months that has something in it, or 0 when none has. Missing until a fresh copy says so. */
  below?: number;
  /** By a holding's key, the cell with its growth in a month, such as "HJ2". */
  growth?: Record<string, string>;
  /** The column with the day that each month's values are for. */
  dates?: number;
}

/** A column of the planning tab. They are kept in the sheet's order. */
export interface PlanColumn {
  /** What the months and the totals know it by. When bank rows add up to it, that is its name in small letters. */
  key: string;
  name: string;
  /** Income is shown as money in; everything else as money out. */
  income: boolean;
  /** Set when it isn't bank rows that add up to it: figures typed in by hand, words, or a total of other columns. */
  holds?: 'typed' | 'words' | 'total';
  /** What a total adds up, and what it takes off. */
  adds?: string[];
  takes?: string[];
  /** The total that it folds away under. That total doesn't always count it. For a detail, the column that it says more about. */
  under?: string;
  detail?: Detail;
}

/**
 * Set for a column that only says more about another one, such as the units and the prices behind a bill. No total counts
 * it, and it stands in a table of its own. What is entered for it stays entered when its month is over.
 */
export interface Detail {
  /** What a whole year has: everything added up, the average of its months, or its last figure. */
  year: 'sum' | 'average' | 'last';
  /** How its figures are written: as money, as a part of a hundred, or as they are. */
  sign?: '$' | '%';
  digits: number;
}

/** By month ("2026-12"), then by the plan column's key. */
export type ByMonth<T = number> = Record<string, Record<string, T>>;

/**
 * Version 2 has columns that say more about others, and formulas that look at other columns. Version 3 has the other tabs
 * of the workbook, and version 4 the columns and tabs that were put in and taken out here. Version 5 has the
 * lines that the tool put in a table with prices, and version 6 the looks that cells were given here.
 */
const VERSION = 6;
/** A file with a payment that is split. A tool that doesn't know about that would add the payment a second time. */
const WITH_PARTS = 7;

export interface Book {
  version: typeof VERSION;
  rows: Txn[];
  statements: StatementRecord[];
  /** Memos that always mean the same category, from the sheet's own table. */
  memoRules: { memo: string; category: string }[];
  rates: WiseRates;
  google?: GoogleSheet;
  /** Who has the last word, when that isn't this tool with Google as a backup (see `leads.ts`). */
  leads?: 'google' | 'alone';
  /** The files with notes about companies that were dealt with (see `notes.ts`). */
  notesFrom?: string[];
  plan: PlanColumn[];
  /** How it differs from the plan in the sheet. Missing when it doesn't. */
  shape?: Shape;
  /** Columns that you show or hide yourself, by key. The others are hidden once nothing goes on in them. */
  show?: Record<string, boolean>;
  /** Percentages of income and averages, when you chose them yourself. */
  measures?: Measure[];
  /** The last year of the plan, when it goes on for longer here than in the sheet: "2031". */
  until?: string;
  /** What all of that comes to. For a month ahead it is kept after the month closes. */
  forecast: ByMonth;
  /** What the planning tab's own formulas add to the bank rows, or take off: a number, or what other columns have. */
  extra: ByMonth<Entry>;
  /** Figures typed into the planning tab for months that are over. They count instead of the bank rows. */
  typed: ByMonth;
  /** What is entered for each month ahead, and for details in every month. A year ("2027") has its budget. */
  entered: ByMonth<Entry>;
  /** What is in the columns that hold words, such as what a one-off cost is for. */
  words: ByMonth<string>;
  /** What you own and owe, in the order of the table. */
  holdings: Holding[];
  /** What each of them was worth, as it was typed in: a number, or a sum such as "849/usd". */
  worth: ByMonth<Entry>;
  /** What you expect one to be worth in a month ahead, where that isn't what its forecast comes to. */
  expect: ByMonth<Entry>;
  /** By month, the day that its values are for. Only when it isn't the usual one. */
  days: Record<string, number>;
  /** The shares that some of them are made of. Missing when there are none. */
  shares?: Share[];
  /** The values that were filled in from prices. */
  priced?: ByMonth<Priced>;
  /** The workbook's other tabs, in its order. */
  tabs: Tab[];
  /** The tabs that were removed here, by the names that Google still has them under. */
  gone: string[];
  /** The other workbooks that the app reads, with all of their tabs. */
  workbooks: OtherWorkbook[];
  /** Set when this stands for one of those workbooks, and never saved: which one, and the tab that says what the app reads. */
  within?: { key: string; settings?: Tab };
  /** What the planning and the bank tab have besides the figures that the tool has itself, because other tabs can look at it. */
  behind: Tab[];
  /** The tabs that you put away yourself, or brought back, by name. Older plans by age are away on their own. */
  away: Record<string, boolean>;
  /** The tabs that you gave a button of their own in the menu, or took it from, by name. */
  bar: Record<string, boolean>;
  /** What you call the cells above a plan by age, and which of them stand at the top. By tab, and by what the sheet calls them. */
  variables: Record<string, Record<string, OwnWay>>;
  /** The plan by age as it was each time that it was reset, oldest first. The last one is what counts. */
  resets: PlanReset[];
  /** By month, the steps of its list that you ticked yourself (see `monthly.ts`). */
  ticked?: Record<string, string[]>;
  /** The entries from a phone that were dealt with, oldest first (see `fromPhone.ts`). */
  fromPhone?: string[];
  /** What is tried out in the plan (see `planTry.ts`). Missing when nothing is. */
  tries?: PlanTry[];
  /** What you said about bills (see `bills.ts`). Missing when that is nothing. */
  bills?: BillChoices;
  /** The year that a loan is paid off in, where you typed that in, by the loan's key (see `milestones.ts`). */
  loanEnds?: Record<string, string>;
  /**
   * Cells of the planning tab that were changed here and aren't in Google yet, with what was entered there. `added`
   * means that adding a year filled the cell, and nobody typed in it since. "growth" stands for the row with how much
   * each holding is expected to grow in a year.
   */
  changed: ByMonth<{ was: Entry | null; added?: true }>;
}

export const emptyBook = (): Book => ({ version: VERSION, rows: [], statements: [], memoRules: [], rates: emptyRates(), plan: [], forecast: {}, extra: {}, typed: {}, entered: {}, words: {}, holdings: [], worth: {}, expect: {}, days: {}, changed: {}, tabs: [], gone: [], workbooks: [], behind: [], away: {}, bar: {}, variables: {}, resets: [] });

export const rowMonth = (t: Txn) => t.month ?? monthOf(t.date);

/** A bank account row's memo, whether or not it also names a payee. */
export const memoOf = (t: Txn) => (t.kind === 'account' ? squash(t.raw[5]) : '');

/** What the row took out of your pocket in New Zealand dollars. Money in is negative. */
export const spent = (t: Txn) => (t.kind === 'card' ? t.amount : t.kind === 'account' ? -t.amount : -(t.nzd ?? 0));

export function makeTxn(kind: Kind, raw: string[], more: Partial<Txn> = {}): Txn {
  return { ...facts(kind, raw), kind, raw, ...more };
}

export interface Added {
  book: Book;
  /** The rows that weren't in the book yet, in the file's order. */
  rows: Txn[];
  /** Rows of the file that were in the book already. */
  known: number;
  problems: string[];
}

/** Adds a statement's new rows. Rows the book already has are skipped, however often a file repeats them. */
export function addStatement(book: Book, s: Statement, now: string): Added {
  const have = new Set(book.rows.filter((r) => r.kind === s.kind).map(wholeId));
  const rows: Txn[] = [];
  let sum = 0;
  let rates = book.rates;
  for (const raw of s.rows) {
    const t = makeTxn(s.kind, raw, { file: s.file });
    sum += t.amount;
    if (have.has(t.id)) continue;
    have.add(t.id);
    if (s.kind === 'wise') {
      const next = nextNzd(rates, raw, t.amount, t.currency);
      rates = next.rates;
      t.nzd = next.nzd;
    }
    rows.push(t);
  }
  const record: StatementRecord = {
    file: s.file, kind: s.kind, account: s.account, from: s.from, to: s.to, balance: s.balance,
    count: s.rows.length, fresh: rows.length, sum: cents(sum) / 100, added: now,
  };
  const statements = [...book.statements.filter((x) => x.file !== s.file), record];
  return { book: { ...book, rows: rows.length ? [...book.rows, ...rows] : book.rows, statements, rates }, rows, known: s.rows.length - rows.length, problems: s.problems };
}

/** Between these two dates the balance moved by more than the rows explain. */
export interface Gap {
  from: string;
  to: string;
  /** By how much, when that can be told. */
  moved: number | null;
}

export interface BalanceCheck {
  kind: Kind;
  currency: string;
  /** The bank's own figure and its date. */
  balance: number;
  asOf: string;
  /** False while there is only one statement, so nothing to compare it with. */
  compared: boolean;
  /** Where rows are missing or in there twice, oldest first. None when everything adds up. */
  gaps: Gap[];
}

/**
 * The bank account file says what the balance was. Take away every row up to
 * then, and what is left is the balance from before the first row. That figure
 * can never change, so where it does, a row is missing or in there twice.
 */
export function checkAccount(book: Book): BalanceCheck | null {
  const rows = book.rows.filter((r) => r.kind === 'account');
  const points = book.statements
    .filter((s) => s.kind === 'account' && s.balance && s.from)
    .map((s) => ({ asOf: s.balance!.asOf, amount: s.balance!.amount, start: cents(s.balance!.amount) - cents(s.sum) - rows.reduce((n, r) => (r.date < s.from! ? n + cents(r.amount) : n), 0) }))
    .sort((a, b) => (a.asOf < b.asOf ? -1 : a.asOf > b.asOf ? 1 : 0));
  const last = points[points.length - 1];
  if (!last) return null;
  const gaps: Gap[] = [];
  for (let i = 1; i < points.length; i++) {
    const off = points[i].start - points[i - 1].start;
    if (off) gaps.push({ from: points[i - 1].asOf, to: points[i].asOf, moved: off / 100 });
  }
  return { kind: 'account', currency: 'NZD', balance: last.amount, asOf: last.asOf, compared: points.length > 1, gaps };
}

/** Puts Wise rows in time order: the files say the time of day, and list the newest first. */
function inTimeOrder(rows: Txn[]): Txn[] {
  const time = COLUMNS.wise.indexOf('Date Time');
  const stamp = (r: Txn) => `${r.date} ${r.raw[time].slice(11)}`;
  return rows
    .map((r, i) => ({ r, i, s: stamp(r) }))
    .sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : b.i - a.i))
    .map((x) => x.r);
}

/**
 * Every Wise row says what the balance was after it, so each row has to start
 * from a balance that another row ended on. One that doesn't, other than a
 * currency's very first, means that rows before it are missing.
 */
export function checkWise(book: Book): BalanceCheck[] {
  const at = COLUMNS.wise.indexOf('Running Balance');
  const after = (r: Txn) => cents(Number(r.raw[at]));
  const byCurrency = new Map<string, Txn[]>();
  for (const r of inOnePiece(book.rows)) {
    if (r.kind !== 'wise' || r.raw[at].trim() === '') continue;
    const had = byCurrency.get(r.currency);
    if (had) had.push(r);
    else byCurrency.set(r.currency, [r]);
  }
  return [...byCurrency].map(([currency, unordered]) => {
    const rows = inTimeOrder(unordered);
    const ends = new Map<number, number>();
    for (const r of rows) ends.set(after(r), (ends.get(after(r)) ?? 0) + 1);
    const gaps: Gap[] = [];
    rows.forEach((r, i) => {
      const start = after(r) - cents(r.amount);
      const n = ends.get(start) ?? 0;
      if (n) ends.set(start, n - 1);
      else if (i && start !== 0) gaps.push({ from: rows[i - 1].date, to: r.date, moved: null });
    });
    // What a gap hides is the step from the balance nobody carried on from.
    for (const g of gaps) {
      const before = rows.filter((r) => r.date === g.from && (ends.get(after(r)) ?? 0) > 0);
      const next = rows.find((r) => r.date === g.to && !rows.some((x) => after(x) === after(r) - cents(r.amount)));
      if (before.length && next) g.moved = (after(next) - cents(next.amount) - after(before[before.length - 1])) / 100;
    }
    const newest = rows[rows.length - 1];
    return { kind: 'wise' as const, currency, balance: after(newest) / 100, asOf: newest.date, compared: rows.length > 1, gaps };
  });
}

/** The master file as text, with one line for each row and each month, so that it can be read and compared. */
export function writeBook(book: Book): string {
  const { rows, forecast, extra, typed, entered, words, worth, expect, changed, tabs, workbooks, behind, resets, ...rest } = book;
  const lines = rows.map((r) => JSON.stringify([r.kind, r.raw, r.category ?? null, r.by ?? null, r.month ?? null, r.nzd ?? null, r.file ?? null, r.sheetRow ?? null]));
  const about = {
    about: 'Bank rows with their categories. Each row: table, the bank file’s own columns, category ("" = not counted, null = to decide), who set it, month if moved, NZ dollars (Wise), statement file, row in the Google sheet. A payment that is split has a row for each part, and the bank’s number of it says which part it is and what the payment was, such as (1/2 of 120.00). By month: forecasts, what the planning formulas add to the rows (extra), figures that count instead of them (typed), what is entered for the months ahead, for a year’s budget, and in every month for the columns that say more about another one (entered), notes (words), what each holding was worth (worth) or is expected to be worth (expect), and what Google has where something was changed here (changed). A formula has the key of a column in [brackets]. The other tabs of the workbook (tabs) have rows and columns that Google doesn’t have yet or still has (steps), widths of your own (wide), how many rows and columns stay in view here (stays), which ones are shown (true) or hidden (false) here when that isn’t as in Google (show), by cell the number of the look that Google has where it got another one here (dressed), whether they were made here (made) or have another name in Google (was), and then what is in their cells, row by row, and the numbers of their looks: ^ is the formula of the cell above, moved down, and < the one of the cell before it, moved to the right. Tabs that were removed here and Google still has are in a list (gone). What their formulas look at in the planning and bank tabs, and the tool has no figures for, is there the same way (behind). So are the tabs of the other workbooks that the app reads (workbooks), each with the setting of the app that has its link. Each time that the plan by age was reset, what it had then is kept (resets): the investments that it starts from, each year with what they are worth at its end and what goes in, by age what the plan says, and what was typed into it. The steps of a month’s list that you ticked yourself are there by month (ticked). The entries from a phone that were dealt with are there by their numbers (fromPhone). What was tried out in the plan has a name and what is typed for it by month (tries); none of it is in the plan. Bills that you added or changed, what was found and isn’t one, and a balance that you typed in are there too (bills), and so is the year that you say a loan is paid off in (loanEnds). Unless it says otherwise (leads), this file has the last word and Google is a backup: with google a fresh copy of the sheet wins, and with alone Google isn’t used any more. The files with notes about companies that were dealt with are in a list (notesFrom).',
    columns: COLUMNS,
  };
  const byMonth = Object.entries({ forecast, extra, typed, entered, words, worth, expect, changed }).map(([name, months]) => {
    const each = Object.keys(months).sort().map((m) => `\n  "${m}": ${JSON.stringify(months[m])}`);
    return ` "${name}": {${each.join(',')}\n },\n`;
  });
  const sheets = Object.entries({ tabs, behind }).map(([name, some]) => ` "${name}": ${writeTabs(some)},\n`);
  sheets.push(` "workbooks": [${workbooks.map(({ tabs: its, ...w }) => `\n ${JSON.stringify(w).slice(0, -1)},"tabs":${writeTabs(its)}}`).join(',')}\n ],\n`);
  sheets.push(` "resets": [${resets.map((r) => `\n  ${JSON.stringify(r)}`).join(',')}\n ],\n`);
  return `${JSON.stringify({ ...about, ...rest, version: rows.some(isPart) ? WITH_PARTS : VERSION }, null, 1).slice(0, -2)},\n${byMonth.join('')}${sheets.join('')} "rows": [\n${lines.join(',\n')}\n ]\n}\n`;
}

export function readBook(text: string): Book {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error('The master file can’t be read. It may be half-saved or edited by hand. Use the newest file in its backups folder.');
  }
  if (typeof j.version !== 'number' || !Array.isArray(j.rows)) throw new Error('This isn’t the tool’s master file.');
  if (j.version > WITH_PARTS) throw new Error('This master file was saved by a newer version of the tool. Update the tool first.');
  const rows = (j.rows as unknown[][]).map((a) => {
    const [kind, raw, category, by, month, nzd, file, sheetRow] = a as [Kind, string[], string | null, Txn['by'] | null, string | null, number | null, string | null, number | null];
    if (!KINDS.includes(kind) || !Array.isArray(raw)) throw new Error('The master file has a row the tool can’t read.');
    const t = makeTxn(kind, raw);
    if (category !== null) t.category = category;
    if (by) t.by = by;
    if (month) t.month = month;
    if (nzd !== null && nzd !== undefined) t.nzd = nzd;
    if (file) t.file = file;
    if (sheetRow) t.sheetRow = sheetRow;
    return t;
  });
  const { about: _a, columns: _c, tabs, behind, workbooks, ...rest } = j;
  const tabsOf = (some: unknown) => (j.version as number < 6 ? readTabs(some).map(withOwnLooks) : readTabs(some));
  const book: Book = { ...emptyBook(), ...(rest as unknown as Omit<Book, 'rows'>), version: VERSION, rows, tabs: tabsOf(tabs), behind: readTabs(behind), workbooks: ((workbooks ?? []) as OtherWorkbook[]).map((w) => ({ ...w, gone: w.gone ?? [], tabs: tabsOf(w.tabs) })) };
  // The first version only had columns of bank rows, by name.
  return { ...book, plan: withOverallTotals(book.plan.map((c) => ({ ...c, key: c.key ?? catKey(c.name) }))) };
}

/** The columns that bank rows add up to. Their names are the categories. */
export const bankColumns = (book: Book) => book.plan.filter((c) => !c.holds);

/** Category names in use, most used first, spelled the way they are used most. */
export function categoryNames(rows: Txn[]): string[] {
  const n = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.category) continue;
    const name = squash(r.category);
    const key = name.toLowerCase();
    const m = n.get(key) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + 1);
    n.set(key, m);
  }
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  return [...n.values()].sort((a, b) => sum(b) - sum(a)).map((m) => [...m].sort((a, b) => b[1] - a[1])[0][0]);
}
