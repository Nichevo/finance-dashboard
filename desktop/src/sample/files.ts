/** Writes the made-up rows as the banks would: statement files and a copy of a Google sheet. */
import { strToU8, zipSync } from 'fflate';
import { addDays, monthRange, toSerial, weekStart } from '../model/dates';
import { makeXlsx, type OutTab } from '../model/makeXlsx';
import { COLUMNS, facts, type Kind } from '../model/statements';
import { cents } from '../model/text';
import { nextNzd, rateKey, type WiseRates } from '../model/wise';
import { colLetters } from '../model/xlsx';
import { putHoldings, type FakePlaces } from './holdings';
import type { FakePlanned } from './whatIfs';
import type { FakeRow } from './world';

export interface FakeFile {
  name: string;
  bytes: Uint8Array;
}

/** What the bank account held before the first made-up row. */
export const OPENING = 2500;

const ymd = (iso: string) => iso.replace(/-/g, '');
const between = (rows: FakeRow[], kind: Kind, from: string, to: string) => rows.filter((r) => r.kind === kind && r.date >= from && r.date <= to);
const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** A card or account statement for these dates, both included. */
export function bankFile(rows: FakeRow[], kind: 'card' | 'account', from: string, to: string): FakeFile {
  const lines = [`Created date / time : ${to} / 09:12:44`];
  if (kind === 'card') lines.push('Card Number XXXX-XXXX-XXXX-1234 (Sample Rewards)');
  else lines.push('Bank 12; Branch 3456; Account 0012345-00 (Everyday)');
  lines.push(`From date ${ymd(from)}`, `To date ${ymd(to)}`);
  if (kind === 'account') {
    const held = OPENING + rows.filter((r) => r.kind === 'account' && r.date <= to).reduce((n, r) => n + Number(r.raw[6]), 0);
    lines.push(`Avail Bal : ${(held + 500).toFixed(2)} as of ${ymd(to)}`, `Ledger Balance : ${held.toFixed(2)} as of ${ymd(to)}`);
  }
  lines.push(COLUMNS[kind].join(','), '');
  for (const r of between(rows, kind, from, to)) lines.push(r.raw.map((c, i) => (i >= 4 && i < 6 ? quote(c) : c)).join(','));
  return { name: `Export${ymd(to)}${kind === 'card' ? '091244' : '091310'}.csv`, bytes: strToU8(`${lines.join('\r\n')}\r\n`) };
}

/** A Wise download: a zip with one file per currency, newest row first. */
export function wiseZip(rows: FakeRow[], from: string, to: string): FakeFile {
  const mine = between(rows, 'wise', from, to);
  const files: Record<string, Uint8Array> = {};
  for (const currency of ['NZD', 'USD', 'EUR']) {
    const own = mine.filter((r) => r.raw[4] === currency).reverse();
    files[`statement_111_${currency}_${from}_${to}.csv`] = strToU8([COLUMNS.wise.map((c, i) => (i ? c : quote(c))).join(','), ...own.map((r) => r.raw.map((c) => (/[,"]/.test(c) ? quote(c) : c)).join(','))].join('\n'));
  }
  return { name: `statement_${from}_${to}_csv.zip`, bytes: zipSync(files) };
}

type Put = (row: number, col: number, value?: string | number, formula?: string, format?: string) => void;

/** A tab that is filled one cell at a time. Rows and columns are counted from 1. */
export function makeTab(name: string, fill: (put: Put) => void): OutTab {
  const rows: OutTab['rows'] = [];
  fill((row, col, v, f, format) => {
    (rows[row - 1] ??= [])[col - 1] = { v, f, format };
  });
  return { name, rows };
}

/** Where the made-up sheet has its three bank tables. */
const AT: Record<Kind, number> = { card: 2, account: 15, wise: 37 };
const MEMO_TABLE = 29;

/** What another column has in the same month, or so many months ago. */
type At<T> = (name: string, ago?: number) => T;
/** A formula that looks at other columns, by their cells, and what it comes to. */
interface Across {
  f: (cell: At<string>) => string;
  is: (at: At<number>) => number | undefined;
}
/** What a month ahead has in it: a number, or the figure of so many months ago, an average of the last ones, or a sum. */
type Ahead = number | { ago: number } | { average: number } | { sum: string; is: number } | Across;

/** A column of the made-up planning tab, from left to right. */
export interface FakeColumn {
  name: string;
  is: 'bank' | 'income' | 'typed' | 'words' | 'total';
  /** What a total adds up, and what it takes off. */
  of?: string[];
  less?: string[];
  /** For months that are over, when it is typed in by hand. */
  typed?: (month: string) => number | string | undefined;
  ahead?: (month: string) => Ahead | string | undefined;
  /** How deep it folds away. */
  level?: number;
}

const every = (n: Ahead) => () => n;
/** In these months of every year. */
const some = <T,>(months: Record<string, T>) => (m: string) => months[m.slice(5)] as T | undefined;
const lastYear = every({ ago: 12 });
const lastMonth = every({ ago: 1 });

const raised: Across = { f: (cell) => `${cell('Salary', 1)}+${cell('Salary', 1)}*${cell('Raise')}`, is: (at) => at('Salary', 1) * (1 + at('Raise')) };
const billed: Across = { f: (cell) => cell('Bill'), is: (at) => at('Bill') };

export const PLAN_COLUMNS: FakeColumn[] = [
  { name: 'Salary', is: 'income', ahead: (m) => (m === '2028-04' ? raised : m.endsWith('-04') ? { sum: '6350*2', is: 12700 } : { ago: 1 }) },
  { name: 'Home', is: 'total', of: ['Loan costs', 'Power', 'Rates', 'Flatmate share'] },
  { name: 'Loan costs', is: 'total', of: ['Loan', 'Loan interest'], level: 1 },
  { name: 'Loan', is: 'bank', ahead: lastMonth, level: 1 },
  { name: 'Loan interest', is: 'bank', ahead: every({ average: 3 }), level: 1 },
  { name: 'Power', is: 'bank', ahead: (m) => (m < '2028' ? { ago: 12 } : billed), level: 1 },
  { name: 'Rates', is: 'bank', ahead: lastYear, level: 1 },
  { name: 'Flatmate share', is: 'bank', level: 1 },
  { name: 'Food', is: 'total', of: ['Groceries', 'Lunches'] },
  { name: 'Groceries', is: 'bank', ahead: every({ average: 12 }), level: 1 },
  { name: 'Lunches', is: 'bank', ahead: every({ sum: '12*15 + 40', is: 220 }), level: 1 },
  { name: 'Car', is: 'total', of: ['Fuel', 'Parking', 'Car service'] },
  { name: 'Fuel', is: 'bank', ahead: every({ average: 6 }), level: 1 },
  { name: 'Parking', is: 'bank', ahead: every(20), level: 1 },
  { name: 'Car service', is: 'typed', typed: some({ '03': 240 }), ahead: (m) => (m.endsWith('-03') ? 260 : undefined), level: 1 },
  { name: 'Fun', is: 'total', of: ['Streaming', 'Software', 'Hobbies', 'Outings', 'Holidays'] },
  { name: 'Streaming', is: 'bank', ahead: lastMonth, level: 1 },
  { name: 'Software', is: 'bank', ahead: every({ average: 12 }), level: 1 },
  { name: 'Hobbies', is: 'bank', ahead: every(45), level: 1 },
  { name: 'Outings', is: 'bank', ahead: every(60), level: 1 },
  { name: 'Holidays', is: 'bank', ahead: some({ '01': 900, '07': 1400 }), level: 1 },
  { name: 'Life', is: 'total', of: ['House', 'Health', 'Clothes', 'Gifts', 'Pets', 'Gym'] },
  { name: 'House', is: 'bank', ahead: every(120), level: 1 },
  { name: 'Health', is: 'bank', ahead: every(60), level: 1 },
  { name: 'Clothes', is: 'bank', ahead: every(80), level: 1 },
  { name: 'Gifts', is: 'bank', ahead: (m) => (m.endsWith('-12') ? 350 : 40), level: 1 },
  { name: 'Gift notes', is: 'words', typed: some({ '06': 'Birthday' }), ahead: some({ '06': 'Birthday', '12': 'Christmas' }), level: 1 },
  { name: 'Pets', is: 'bank', ahead: every(40), level: 1 },
  { name: 'Gym', is: 'bank', level: 1 },
  { name: 'Savings', is: 'total', of: ['Index fund', 'Bonus saver', 'Old fund'] },
  { name: 'Index fund', is: 'bank', ahead: every(500), level: 1 },
  { name: 'Bonus saver', is: 'typed', typed: every(150) as () => number, ahead: every(150), level: 1 },
  // It was closed, and what was in it came back.
  { name: 'Old fund', is: 'typed', typed: (m) => (m === '2025-12' ? -3230 : undefined), level: 1 },
  // The employer pays this into the index fund, so no total counts it.
  { name: 'Fund from work', is: 'typed', typed: every(120) as () => number, ahead: every(125), level: 1 },
  { name: 'One-off costs', is: 'typed', ahead: (m) => ({ '2027-02': 1800, '2027-09': 4200, '2028-05': 2500 })[m] },
  { name: 'Comment', is: 'words', ahead: (m) => ({ '2027-02': 'New fridge', '2027-09': 'Paint the house', '2028-05': 'New heat pump' })[m] },
  { name: 'Left over', is: 'total', of: ['Salary'], less: ['Home', 'Food', 'Car', 'Fun', 'Life', 'Savings', 'One-off costs'] },
  { name: 'All income', is: 'total', of: ['Salary'], level: 1 },
  { name: 'All spending', is: 'total', of: ['Home', 'Food', 'Car', 'Fun', 'Life', 'One-off costs'], less: ['Loan'], level: 1 },
  { name: 'Must-haves', is: 'total', of: ['Loan interest', 'Power', 'Rates', 'Groceries', 'Fuel', 'Health'], level: 2 },
  { name: 'Nice-to-haves', is: 'total', of: ['Lunches', 'Fun', 'Gifts'], level: 2 },
  { name: 'Nice-to-haves, going out', is: 'total', of: ['Lunches', 'Outings'], level: 2 },
];

/** A column that only says more about another one, such as the units behind a bill. */
export interface FakeDetail {
  name: string;
  /** The column that it stands behind. It folds away under that one, unless it stands `beside` it. */
  about: string;
  beside?: true;
  is?: 'words';
  /** How the sheet writes it. */
  format?: string;
  /** For months that are over: a number or words that are typed in, or a formula. */
  over?: (month: string, at: At<number>) => number | string | Across | undefined;
  ahead?: (month: string) => Ahead | undefined;
}

/** How many units the power bill of a month was for. */
const unitsOf = (at: At<number>) => Math.round((at('Power') - at('Days') * at('Price a day')) / at('Price a unit'));
const bill: Across = { f: (cell) => `${cell('Units')}*${cell('Price a unit')}+${cell('Days')}*${cell('Price a day')}`, is: (at) => at('Units') * at('Price a unit') + at('Days') * at('Price a day') };
const units: Across = { f: (cell) => `${cell('Meter')}-${cell('Meter', 1)}`, is: (at) => at('Meter') - at('Meter', 1) };
const litrePrice: Across = { f: (cell) => `IF(${cell('Litres')}>0,${cell('Fuel')}/${cell('Litres')},"")`, is: (at) => (at('Litres') > 0 ? at('Fuel') / at('Litres') : undefined) };
/** A part of what was spent, which is another one every month. */
const partOf = (name: string, share: number) => (month: string, at: At<number>) => Math.round(at(name) * (share + ((Number(month.slice(5)) * 7) % 5) / 100) * 100) / 100;

export const DETAILS: FakeDetail[] = [
  { name: 'Raise', about: 'Salary', format: '0.0%', over: (m) => (m.endsWith('-04') ? 0.024 : undefined), ahead: some({ '04': 0.02 }) },
  { name: 'Days', about: 'Power', format: '0', over: (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate(), ahead: every(30) },
  { name: 'Price a unit', about: 'Power', format: '"$"0.0000', over: (m) => (m < '2026-04' ? 0.2885 : 0.3012), ahead: lastMonth },
  { name: 'Price a day', about: 'Power', format: '"$"0.00', over: every(0.95) as () => number, ahead: lastMonth },
  { name: 'Meter', about: 'Power', format: '#,##0', over: (_, at) => (at('Meter', 1) || 48210) + unitsOf(at) },
  { name: 'Units', about: 'Power', format: '#,##0', over: (_, at) => (at('Meter', 1) ? units : unitsOf(at)), ahead: lastYear },
  { name: 'Bill', about: 'Power', format: '"$"#,##0.00', over: () => bill, ahead: every(bill) },
  { name: 'Read by', about: 'Power', is: 'words', over: (m) => (Number(m.slice(5)) % 3 ? 'Us' : 'Them') },
  { name: 'Fruit and veg', about: 'Groceries', format: '"$"#,##0.00', over: partOf('Groceries', 0.21) },
  { name: 'Meat and fish', about: 'Groceries', format: '"$"#,##0.00', over: partOf('Groceries', 0.17) },
  { name: 'Bread', about: 'Groceries', format: '"$"#,##0.00', over: partOf('Groceries', 0.06) },
  { name: 'Litres', about: 'Fuel', beside: true, format: '0.0', over: (_, at) => Math.round((at('Fuel') / 2.75) * 10) / 10 },
  { name: 'Price a litre', about: 'Fuel', beside: true, format: '"$"0.00', over: () => litrePrice, ahead: every(litrePrice) },
];

/** Every column that stands next to the months, from left to right. */
const THERE: { name: string; level: number }[] = PLAN_COLUMNS.flatMap(({ name, level = 0 }) => [
  { name, level },
  ...DETAILS.filter((d) => d.about === name).map((d) => ({ name: d.name, level: level + (d.beside ? 0 : 1) })),
]);

/** Budgets for a year, for the columns that aren't totals. */
export const BUDGETS: Record<string, Record<string, number>> = {
  2026: { Salary: 148800, Loan: 10200, 'Loan interest': 4900, Power: 2300, Rates: 3720, Groceries: 7000, Lunches: 2400, Fuel: 1800, Parking: 220, 'Car service': 250, Streaming: 264, Software: 550, Hobbies: 500, Outings: 700, Holidays: 1500, House: 2500, Health: 900, Clothes: 700, Gifts: 700, Pets: 480, 'Index fund': 4800, 'Bonus saver': 1800 },
  2027: { Salary: 151500, Loan: 10200, 'Loan interest': 4600, Power: 2400, Rates: 3800, Groceries: 7200, Lunches: 2600, Fuel: 1800, Parking: 240, 'Car service': 260, Streaming: 264, Software: 500, Hobbies: 540, Outings: 720, Holidays: 2300, House: 1500, Health: 720, Clothes: 900, Gifts: 800, Pets: 480, 'Index fund': 6000, 'Bonus saver': 1800, 'One-off costs': 6000 },
};

/** Cat food is bought with the groceries. The made-up household types it into a column of its own, which moves it to Pets. */
export const CAT_FOOD = 40;
const CAT_FOOD_COLUMN = THERE.length + 3;
const MOVED: Record<string, number> = { Groceries: -1, Pets: 1 };
/** The planning tab's cell for a column and month, such as "J11". The months start in row 4. */
export const planCell = (name: string, month: string, from = '2025-10') => `${colLetters(THERE.findIndex((c) => c.name === name) + 2)}${monthRange(from, month).length + 3}`;

export interface FakeSheetOptions {
  /** Rows that were pasted twice, by their position in the card table. */
  doubled?: number[];
  /** Months to add up. Later ones up to `ahead` hold forecasts. */
  from?: string;
  to?: string;
  ahead?: string;
  /** What a planning cell has instead of its formula, by "Category|month". Null leaves it empty. */
  typed?: Record<string, number | null>;
  /** A month ahead in which the total of all spending counts the one-off cost of the month after it. */
  slip?: string;
  /** Rows below the last forecast that only have their month, and empty rows below those. */
  spare?: number;
  room?: number;
  /** The last month with what everything is worth. */
  valued?: string;
  /** Tabs that come after these. They can look at the plan. */
  tabs?: (plan: FakePlanned) => OutTab[];
}

/** A copy of a made-up Google sheet: a bank tab with three tables side by side, and a planning tab. `places` tells where it has what everything is worth. */
export function googleCopy(rows: FakeRow[], options: FakeSheetOptions = {}): FakeFile & { places: FakePlaces } {
  const { doubled = [], from = '2025-10', to = '2026-11', ahead = '2028-12', typed: instead = {}, slip, spare = 0, room = 2, valued = '2026-12', tabs: more } = options;
  const inSheet = rows.filter((r) => r.date <= `${to}-31`);
  const tables: Record<Kind, FakeRow[]> = {
    card: inSheet.filter((r) => r.kind === 'card'),
    account: inSheet.filter((r) => r.kind === 'account'),
    wise: monthRange(from, to).flatMap((m) => ['NZD', 'USD'].flatMap((c) => inSheet.filter((r) => r.kind === 'wise' && r.date.startsWith(m) && r.raw[4] === c).reverse())),
  };
  for (const i of [...doubled].sort((a, b) => b - a)) tables.card.splice(i + 1, 0, tables.card[i]);
  const sums = new Map<string, number>();
  const addTo = (category: string, month: string, kind: Kind, n: number) => {
    const k = `${category}|${month}|${kind}`;
    sums.set(k, (sums.get(k) ?? 0) + n);
  };
  const typed = (kind: Kind, i: number, v: string): string | number => {
    if (v === '') return '';
    if (kind === 'wise' && (i === 1 || i === 2)) {
      const [d, m, y] = v.slice(0, 10).split('-');
      const [h, min, s] = i === 2 ? v.slice(11).split(':').map(Number) : [0, 0, 0];
      return toSerial(`${y}-${m}-${d}`) + (h * 3600 + min * 60 + s) / 86400;
    }
    if (kind !== 'wise' && /^\d{4}\/\d\d\/\d\d$/.test(v)) return toSerial(v.replace(/\//g, '-'));
    return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  };
  const memos: [string, string][] = [['LOAN - PRINCIPAL 0091', 'Loan'], ['LOAN - INTEREST 0091', 'Loan interest']];

  const bank = (put: Put) => {
    for (const kind of ['card', 'account', 'wise'] as const) {
      const at = AT[kind];
      const width = COLUMNS[kind].length;
      COLUMNS[kind].forEach((name, i) => put(1, at + i, name));
      const L = (c: number) => colLetters(c);
      let rates: WiseRates = { bought: {}, rate: { USD: 0.6 } };
      tables[kind].forEach((r, n) => {
        const row = n + 2;
        const f = facts(kind, r.raw);
        const month = f.date.slice(0, 7);
        r.raw.forEach((v, i) => put(row, at + i, typed(kind, i, v)));
        const d = `${L(at + (kind === 'wise' ? 1 : 0))}${row}`;
        if (kind === 'wise') {
          rates = nextNzd(rates, r.raw, f.amount, f.currency).rates;
          const nzd = f.currency === 'NZD' ? f.amount : f.amount / rates.rate[f.currency];
          put(row, at - 5, toSerial(`${month}-01`), `Date(Year(${d}),Month(${d}),1)`, 'mmm"/"yyyy');
          put(row, at - 4, r.category);
          put(row, at - 3, r.category ? nzd : 0, `IFERROR(IF(${L(at - 4)}${row}<>"",${L(at + 3)}${row}/IF($${L(at + 4)}${row}="NZD",1,SUMIF($${L(at - 2)}$1:$${L(at - 2)}$1,$${L(at + 4)}${row},$${L(at - 2)}${row}:$${L(at - 2)}${row})),0),0)`);
          put(row, at - 2, n ? rates.rate.USD : 0.6, n ? `IFERROR(SUMPRODUCT(($${L(at - 1)}$2:$${L(at - 1)}${row}=${L(at - 2)}$1&"T")*$${L(at + 3)}$2:$${L(at + 3)}${row}*$${L(at + 10)}$2:$${L(at + 10)}${row})/SUMIF($${L(at - 1)}$2:$${L(at - 1)}${row},${L(at - 2)}$1&"T",$${L(at + 3)}$2:$${L(at + 3)}${row}),${L(at - 2)}${row - 1})` : undefined);
          put(row, at - 1, rateKey(r.raw), `IF(${L(at + 9)}${row}<>"","T",${L(at + 4)}${row}&"T")`);
          if (r.category) addTo(r.category, month, kind, nzd);
          return;
        }
        const after = at + width;
        const text = `$${L(at + (kind === 'card' ? 5 : 4))}`;
        put(row, after, r.category, n % 3 ? `IFERROR(INDEX($${L(at)}$2:$${L(after)}${row - 1},MATCH(${text}${row},${text}$2:${text}${row - 1},FALSE),${width + 1}),"")` : undefined);
        put(row, after + 1, toSerial(`${month}-01`), `Date(Year(${d}),Month(${d}),1)`, 'mmm"/"yyyy');
        let c = after + 2;
        if (kind === 'account') {
          put(row, c++, toSerial(weekStart(f.date)), `Date(Year(${d}),Month(${d}),Day(${d}))-WeekDay(Date(Year(${d}),Month(${d}),Day(${d})),1)+3`);
          const memo = memos.find((m) => m[0] === r.raw[5]);
          put(row, c++, memo?.[1] ?? '', `IFERROR(INDEX($${L(MEMO_TABLE)}$1:$${L(MEMO_TABLE + 1)}$20,MATCH(${L(at + 5)}${row},$${L(MEMO_TABLE)}$1:$${L(MEMO_TABLE)}$20,FALSE),2),"")`);
        }
        const rest = tables[kind].slice(n).reduce((s, x) => s + Number(x.raw[6]), 0);
        put(row, c, kind === 'card' ? rest : -rest, `${L(c)}${row + 1}${kind === 'card' ? '+' : '-'}${L(at + 6)}${row}`);
        put(row, c + 1, Number(month.slice(0, 4)), `YEAR(${L(after + 1)}${row})`);
        addTo(r.category, month, kind, f.amount);
      });
      if (kind === 'wise') ['Month', 'Category', 'In dollars', 'USD', 'Mark'].forEach((h, i) => put(1, at - 5 + i, h));
      else [...(kind === 'card' ? ['Category', 'Month', 'Running', 'Year'] : ['Category', 'Month', 'Week', 'Details', 'Running', 'Year'])].forEach((h, i) => put(1, at + width + i, h));
    }
    memos.forEach(([memo, category], i) => {
      put(i + 1, MEMO_TABLE, memo);
      put(i + 1, MEMO_TABLE + 1, category);
    });
    // A small table by year, further down in the main bank's columns.
    const last = tables.account.length + 1;
    const range = (c: number) => `$${colLetters(c)}$2:$${colLetters(c)}$${last}`;
    put(last + 101, AT.account + 1, 'In and out');
    [...new Set(tables.account.map((r) => r.date.slice(0, 4)))].forEach((year, i) => {
      const row = last + 102 + i;
      const sum = tables.account.reduce((n, r) => (r.date.startsWith(year) ? n + Number(r.raw[6]) : n), 0);
      put(row, AT.account, Number(year));
      put(row, AT.account + 1, sum, `SUMIF(${range(AT.account + 12)},${colLetters(AT.account)}${row},${range(AT.account + 6)})`);
    });
  };

  let places: FakePlaces;
  /** What other tabs can look at: the row of each month and year, and every number by its cell. */
  const rowOf = new Map<string, number>();
  const numbers = new Map<string, number>();
  const plan = (fillIn: Put) => {
    const put: Put = (row, col, v, f, format) => {
      if (typeof v === 'number') numbers.set(`${colLetters(col)}${row}`, v);
      fillIn(row, col, v, f, format);
    };
    const months = monthRange(from, ahead);
    const colOf = (name: string) => THERE.findIndex((c) => c.name === name) + 2;
    const at = (name: string, row: number) => `${colLetters(colOf(name))}${row}`;
    /** Everything that is in the tab so far, by cell. */
    const held = new Map<string, number>();
    const fill = (row: number, name: string, v: number | string | undefined, f?: string, format?: string) => {
      if (typeof v === 'number') held.set(at(name, row), v);
      put(row, colOf(name), v, f, format);
    };
    /** Fills a cell with what its month has. */
    const fillWith = (row: number, name: string, a: Ahead | string | undefined, format?: string) => {
      const before = (back: number, other = name) => held.get(at(other, row - back)) ?? 0;
      if (typeof a !== 'object') fill(row, name, a, undefined, format);
      else if ('ago' in a) fill(row, name, before(a.ago), at(name, row - a.ago), format);
      else if ('sum' in a) fill(row, name, a.is, a.sum, format);
      else if ('f' in a) fill(row, name, a.is((other, back = 0) => before(back, other)) ?? '', a.f((other, back = 0) => at(other, row - back)), format);
      else fill(row, name, Array.from({ length: a.average }, (_, i) => before(i + 1)).reduce((x, y) => x + y, 0) / a.average, `AVERAGE(${at(name, row - a.average)}:${at(name, row - 1)})`, format);
    };
    const sumOf = (c: FakeColumn, row: number) => (c.of ?? []).reduce((n, p) => n + (held.get(at(p, row)) ?? 0), 0) - (c.less ?? []).reduce((n, p) => n + (held.get(at(p, row)) ?? 0), 0);
    /** A total of columns side by side is a SUM of a range. */
    const totalFormula = (c: FakeColumn, row: number) => {
      const cols = (c.of ?? []).map(colOf);
      const side = !c.less && cols.length > 2 && cols.every((n, i) => !i || n === cols[i - 1] + 1);
      return side ? `SUM(${at(c.of![0], row)}:${at(c.of![cols.length - 1], row)})` : `${(c.of ?? []).map((p) => at(p, row)).join('+')}${c.less ? `-(${c.less.map((p) => `SUM(${at(p, row)})`).join('+')})` : ''}`;
    };
    const totals = (row: number) => {
      // A total can be a part of another one, so the ones that stand last in the list of parts come first.
      const left = PLAN_COLUMNS.filter((c) => c.is === 'total');
      while (left.length) {
        const i = left.findIndex((c) => ![...(c.of ?? []), ...(c.less ?? [])].some((p) => left.some((x) => x.name === p)));
        const [c] = left.splice(i, 1);
        fill(row, c.name, sumOf(c, row), totalFormula(c, row));
      }
    };

    put(3, 1, 'Month');
    THERE.forEach(({ name }, i) => put(3, i + 2, name));
    put(3, CAT_FOOD_COLUMN, 'Cat food');
    months.forEach((m, n) => {
      const row = n + 4;
      rowOf.set(m, row);
      put(row, 1, toSerial(`${m}-01`), undefined, 'mmm"/"yyyy');
      if (m <= to) put(row, CAT_FOOD_COLUMN, CAT_FOOD);
      const detailsOf = ({ name }: FakeColumn) => {
        for (const d of DETAILS) if (d.about === name) fillWith(row, d.name, m > to ? d.ahead?.(m) : d.over?.(m, (other, back = 0) => held.get(at(other, row - back)) ?? 0), d.format);
      };
      PLAN_COLUMNS.forEach((spec) => {
        const { name, is } = spec;
        if (is === 'total') return;
        if (`${name}|${m}` in instead) {
          fill(row, name, instead[`${name}|${m}`] ?? undefined);
          return;
        }
        if (m > to) {
          const a = spec.ahead?.(m);
          // What is behind a figure comes before a formula that looks at it.
          if (typeof a === 'object' && 'f' in a) detailsOf(spec);
          fillWith(row, name, a);
          return;
        }
        if (is === 'typed' || is === 'words') {
          fill(row, name, spec.typed?.(m));
          return;
        }
        const c = colOf(name);
        const of = (kind: Kind) => sums.get(`${name}|${m}|${kind}`) ?? 0;
        const part = (cat: number, month: number, amount: number) => `SUMPRODUCT((Bank!$${colLetters(cat)}$2:$${colLetters(cat)}$2000=${colLetters(c)}$3)*(Bank!$${colLetters(month)}$2:$${colLetters(month)}$2000=$A${row})*Bank!$${colLetters(amount)}$2:$${colLetters(amount)}$2000)`;
        const cardPart = part(AT.card + 7, AT.card + 8, AT.card + 6);
        const accountPart = part(AT.account + 7, AT.account + 8, AT.account + 6);
        const wisePart = part(AT.wise - 4, AT.wise - 5, AT.wise - 3);
        const moved = MOVED[name] ?? 0;
        const more = moved ? `${moved < 0 ? '-' : '+'}${colLetters(CAT_FOOD_COLUMN)}${row}` : '';
        if (is === 'income') fill(row, name, of('card') + of('account'), `${cardPart}+${accountPart}`);
        else fill(row, name, of('card') - of('account') - of('wise') + moved * CAT_FOOD, `${cardPart}+-${accountPart}+-${wisePart}${more}`);
      });
      PLAN_COLUMNS.forEach(detailsOf);
      totals(row);
      if (m === slip) {
        const next = PLAN_COLUMNS.find((c) => c.name === 'One-off costs')!.ahead!(monthRange(m, ahead)[1]);
        const all = PLAN_COLUMNS.find((c) => c.name === 'All spending')!;
        fill(row, all.name, sumOf(all, row) - (held.get(at('One-off costs', row)) ?? 0) + (typeof next === 'number' ? next : 0), totalFormula(all, row).replace(at('One-off costs', row), at('One-off costs', row + 1)));
      }
    });
    places = putHoldings({ put, months, top: 4, first: CAT_FOOD_COLUMN + 3, to, valued, colOf, held });
    // Further down: a total for each year, the budgets, and how the two compare.
    const last = months.length + 3;
    for (let n = 1; n <= spare; n++) put(last + n, 1, toSerial(`${monthRange(from, '2099-12')[months.length + n - 1]}-01`));
    let row = last + spare + room + 1;
    const years = [...new Set(months.map((m) => m.slice(0, 4)))];
    put(row++, 1, 'By year:');
    const yearRow = new Map<string, number>();
    for (const y of years) {
      yearRow.set(y, row);
      rowOf.set(y, row);
      put(row, 1, toSerial(`${y}-01-01`), undefined, 'yyyy');
      for (const { name, is } of PLAN_COLUMNS) {
        const L = colLetters(colOf(name));
        if (is !== 'words') fill(row, name, months.reduce((n, m, i) => (m.startsWith(y) ? n + (held.get(`${L}${i + 4}`) ?? 0) : n), 0), `SUMPRODUCT(($A$4:$A$${last}>=$A${row})*($A$4:$A$${last}<$A${row + 1})*${L}$4:${L}$${last})`);
      }
      row++;
    }
    put(++row, 1, 'Budget:');
    const budgetRow = new Map<string, number>();
    for (const [y, amounts] of Object.entries(BUDGETS)) {
      budgetRow.set(y, ++row);
      put(row, 1, Number(y));
      for (const [name, n] of Object.entries(amounts)) fill(row, name, n);
      totals(row);
    }
    row += 2;
    put(row, 1, 'Budget left:');
    for (const y of Object.keys(BUDGETS)) {
      put(++row, 1, Number(y));
      for (const { name, is } of PLAN_COLUMNS) {
        if (is !== 'words') fill(row, name, (held.get(at(name, budgetRow.get(y)!)) ?? 0) - (held.get(at(name, yearRow.get(y)!)) ?? 0), `-(${at(name, yearRow.get(y)!)}-${at(name, budgetRow.get(y)!)})`);
      }
    }
  };
  const tabs = [makeTab('Notes', (put) => put(1, 1, 'Made up')), makeTab('Bank', bank), { ...makeTab('Plan', plan), folds: [0, ...THERE.map((c) => c.level)] }];
  const cellOf = (name: string, when: string) => `${colLetters(name === 'Wealth' ? places.wealth : THERE.findIndex((c) => c.name === name) + 2)}${rowOf.get(when)}`;
  const planned: FakePlanned = {
    cell: (name, when) => `Plan!${cellOf(name, when)}`,
    value: (name, when) => numbers.get(cellOf(name, when)) ?? 0,
    paid: (category, month) => -(sums.get(`${category}|${month}|account`) ?? 0),
  };
  tabs.push(...(more?.(planned) ?? []));
  return { name: 'Sample finances.xlsx', bytes: makeXlsx(tabs), places: places! };
}

/** Everything a folder of statement files would hold at the start of January 2027. */
export function statementFolder(rows: FakeRow[]): FakeFile[] {
  const out: FakeFile[] = [];
  for (const m of monthRange('2026-09', '2026-12')) {
    const from = `${m}-01`;
    const to = addDays(`${m}-28`, 4).slice(0, 8) + '01';
    // Each download starts two days early, so the files overlap.
    out.push(bankFile(rows, 'card', addDays(from, -2), to), bankFile(rows, 'account', addDays(from, -2), to));
    out.push(wiseZip(rows, from, addDays(to, -1)));
  }
  return out;
}

export const sumCents = (rows: FakeRow[]) => rows.reduce((n, r) => n + cents(Number(r.raw[6])), 0);
