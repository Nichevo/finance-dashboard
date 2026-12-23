/** Writes the made-up rows as the banks would: statement files and a copy of a Google sheet. */
import { strToU8, zipSync } from 'fflate';
import { addDays, monthRange, toSerial, weekStart } from '../model/dates';
import { makeXlsx, type OutTab } from '../model/makeXlsx';
import { COLUMNS, facts, type Kind } from '../model/statements';
import { cents } from '../model/text';
import { nextNzd, rateKey, type WiseRates } from '../model/wise';
import { colLetters } from '../model/xlsx';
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

type Put = (row: number, col: number, value?: string | number, formula?: string) => void;

/** A tab that is filled one cell at a time. Rows and columns are counted from 1. */
export function makeTab(name: string, fill: (put: Put) => void): OutTab {
  const rows: OutTab['rows'] = [];
  fill((row, col, v, f) => {
    (rows[row - 1] ??= [])[col - 1] = { v, f };
  });
  return { name, rows };
}

/** Where the made-up sheet has its three bank tables. */
const AT: Record<Kind, number> = { card: 2, account: 15, wise: 37 };
const MEMO_TABLE = 29;

export const PLAN_COLUMNS: [string, boolean][] = [
  ['Salary', true], ['Groceries', false], ['Lunches', false], ['Power', false], ['Rates', false], ['Loan', false], ['Loan interest', false], ['Fuel', false],
  ['Parking', false], ['Streaming', false], ['Software', false], ['Hobbies', false], ['House', false], ['Health', false], ['Clothes', false], ['Outings', false], ['Gifts', false], ['Holidays', false], ['Pets', false],
];

/** Cat food is bought with the groceries. The made-up household types it into a column of its own, which moves it to Pets. */
export const CAT_FOOD = 40;
const CAT_FOOD_COLUMN = PLAN_COLUMNS.length + 3;
const MOVED: Record<string, number> = { Groceries: -1, Pets: 1 };

/** Forecasts for the months ahead, made up. */
const FORECAST: Record<string, number> = {
  Salary: 12400, Groceries: 620, Lunches: 180, Power: 200, Rates: 310, Loan: 850, 'Loan interest': 400, Fuel: 150, Parking: 20, Streaming: 21.99, Software: 50, Hobbies: 45,
  House: 150, Health: 60, Clothes: 80, Outings: 60, Gifts: 100, Holidays: 0, Pets: 40,
};

export interface FakeSheetOptions {
  /** Rows that were pasted twice, by their position in the card table. */
  doubled?: number[];
  /** Months to add up. Later ones up to `ahead` hold forecasts. */
  from?: string;
  to?: string;
  ahead?: string;
  /** What a planning cell has instead of its formula, by "Category|month". Null leaves it empty. */
  typed?: Record<string, number | null>;
}

/** A copy of a made-up Google sheet: a bank tab with three tables side by side, and a planning tab. */
export function googleCopy(rows: FakeRow[], options: FakeSheetOptions = {}): FakeFile {
  const { doubled = [], from = '2025-10', to = '2026-11', ahead = '2027-06', typed: instead = {} } = options;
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
          put(row, at - 5, toSerial(`${month}-01`), `Date(Year(${d}),Month(${d}),1)`);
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
        put(row, after + 1, toSerial(`${month}-01`), `Date(Year(${d}),Month(${d}),1)`);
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

  const plan = (put: Put) => {
    put(3, 1, 'Month');
    PLAN_COLUMNS.forEach(([name], i) => put(3, i + 2, name));
    put(3, CAT_FOOD_COLUMN, 'Cat food');
    monthRange(from, ahead).forEach((m, n) => {
      const row = n + 4;
      put(row, 1, toSerial(`${m}-01`));
      if (m <= to) put(row, CAT_FOOD_COLUMN, CAT_FOOD);
      PLAN_COLUMNS.forEach(([name, income], i) => {
        const c = i + 2;
        if (m > to) {
          put(row, c, FORECAST[name]);
          return;
        }
        if (`${name}|${m}` in instead) {
          put(row, c, instead[`${name}|${m}`] ?? undefined);
          return;
        }
        const of = (kind: Kind) => sums.get(`${name}|${m}|${kind}`) ?? 0;
        const part = (cat: number, month: number, amount: number) => `SUMPRODUCT((Bank!$${colLetters(cat)}$2:$${colLetters(cat)}$2000=${colLetters(c)}$3)*(Bank!$${colLetters(month)}$2:$${colLetters(month)}$2000=$A${row})*Bank!$${colLetters(amount)}$2:$${colLetters(amount)}$2000)`;
        const cardPart = part(AT.card + 7, AT.card + 8, AT.card + 6);
        const accountPart = part(AT.account + 7, AT.account + 8, AT.account + 6);
        const wisePart = part(AT.wise - 4, AT.wise - 5, AT.wise - 3);
        const moved = MOVED[name] ?? 0;
        const more = moved ? `${moved < 0 ? '-' : '+'}${colLetters(CAT_FOOD_COLUMN)}${row}` : '';
        if (income) put(row, c, of('card') + of('account'), `${cardPart}+${accountPart}`);
        else put(row, c, of('card') - of('account') - of('wise') + moved * CAT_FOOD, `${cardPart}+-${accountPart}+-${wisePart}${more}`);
      });
    });
  };
  return { name: 'Sample finances.xlsx', bytes: makeXlsx([makeTab('Notes', (put) => put(1, 1, 'Made up')), makeTab('Bank', bank), makeTab('Plan', plan)]) };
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
