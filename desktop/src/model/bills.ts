/**
 * What goes out of the main bank account and into it by itself, on which days, and how low that takes the balance.
 *
 * Bills are found in the bank rows: the same payee, again and again after about the same time. You can change what was
 * found, say that something isn't a bill, or add one of your own.
 */
import { checkAccount, type Book, type Txn } from './book';
import { addDays, addMonths, monthOf } from './dates';
import { inOnePiece } from './split';
import { cents, squash } from './text';

/** How often. The number is about how many days that is. */
export const EVERY = { week: 7, twoWeeks: 14, fourWeeks: 28, month: 30.4, quarter: 91.3, halfYear: 182.6, year: 365.25, once: Infinity } as const;
export type Every = keyof typeof EVERY;
const MONTHS: Partial<Record<Every, number>> = { month: 1, quarter: 3, halfYear: 6, year: 12 };

export interface Bill {
  id: string;
  name: string;
  every: Every;
  /** A day that it is on. The others count from it, and in a shorter month it is on the last day. */
  date: string;
  /** What goes in, or less than 0 for what goes out. Missing when it goes by its bank rows. */
  amount?: number;
  /** What its bank rows have in common, for one that was found. */
  match?: string;
}

/** What you said about bills. Missing in the book when you said nothing. */
export interface BillChoices {
  own: Bill[];
  /** What was found and isn't one. */
  not: string[];
  /** What was in the account on a day, when you typed that in. */
  balance?: { date: string; amount: number };
}

export interface BillNow extends Bill {
  amount: number;
  /** The amount isn't the same each time, so this is the average of the last ones. */
  isRough: boolean;
  kind: 'account' | 'card';
  /** The last time that it was in the bank rows. */
  last?: string;
}

/** The letters of a text, because numbers and dates change from one time to the next. */
const letters = (s: string) => squash(s.toUpperCase().replace(/[^A-Z&]+/g, ' '));
const sideOf = (t: Txn) => (t.amount < 0 ? '-' : '+');
const payeeOf = (t: Txn) => `${t.kind}|${sideOf(t)}|${letters(t.who)}`;
const fullOf = (t: Txn) => `${payeeOf(t)}|${letters(t.note)}`;
/** Money in is more than 0, also on the card. */
const into = (t: Txn) => (t.kind === 'card' ? -t.amount : t.amount);

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const dayOf = (date: string) => Number(date.slice(8));

/** This day of a month, or its last day. */
function dayIn(month: string, day: number): string {
  const last = dayOf(addDays(`${addMonths(month, 1)}-01`, -1));
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** One time that something was paid. Rows on one day count together. */
interface Time {
  date: string;
  amount: number;
}

function timesOf(rows: Txn[]): Time[] {
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(r.date, (byDay.get(r.date) ?? 0) + into(r));
  return [...byDay].map(([date, amount]) => ({ date, amount })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by * Math.max(Math.abs(a), Math.abs(b));
const SLACK: Record<Exclude<Every, 'once'>, number> = { week: 1, twoWeeks: 3, fourWeeks: 3, month: 5, quarter: 10, halfYear: 12, year: 12 };

/** How often it comes back, from the last times. Null when it doesn't do so by itself, or stopped. */
function rhythmOf(times: Time[], newest: string): Exclude<Every, 'once'> | null {
  const some = times.slice(-6);
  const gaps = some.slice(1).map((t, i) => daysBetween(some[i].date, t.date));
  for (const every of ['week', 'twoWeeks', 'fourWeeks', 'month', 'quarter', 'halfYear', 'year'] as const) {
    const days = EVERY[every];
    // Once a year has two times at least, about the same amount. The others need three.
    if (gaps.length < (every === 'year' ? 1 : 2) || (every === 'year' && !near(some.at(-1)!.amount, some.at(-2)!.amount, 0.25))) continue;
    // The 1st and the 15th look like every two weeks at first, but don't stay so.
    if (!MONTHS[every] && Math.abs(gaps.reduce((a, b) => a + b, 0) - gaps.length * days) > 2) continue;
    if (gaps.slice(-4).every((g) => Math.abs(g - days) <= SLACK[every])) return daysBetween(some.at(-1)!.date, newest) <= days + 2 * SLACK[every] ? every : null;
  }
  return null;
}

/** The times of a payee that is there more than once a month, such as on the 1st and the 15th, one for each of those days. */
function byDayOfMonth(times: Time[]): Time[][] {
  const out: Time[][] = [];
  let before = -Infinity;
  for (const t of [...times].sort((a, b) => dayOf(a.date) - dayOf(b.date))) {
    if (dayOf(t.date) - before > 5) out.push([]);
    out.at(-1)!.push(t);
    before = dayOf(t.date);
  }
  return out.length > 1 && out.length < 5 ? out.map((g) => g.sort((a, b) => (a.date < b.date ? -1 : 1))) : [];
}

/** The day of the month that it is meant to be on: a weekend can only put it off. */
const usualDay = (times: Time[]) => {
  const n = new Map<number, number>();
  for (const t of times.slice(-6)) n.set(dayOf(t.date), (n.get(dayOf(t.date)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
};

/** What the bank puts in front of a name, and its words for a payment to an account number, where only the memo has the name. */
const PREFIX = /^(d\/[cd] from|bill payment to|payment to|payment from|pmt to|d\/d|a\/p)\s+(?=\S)/i;
const isNumbered = (r: Txn) => /^pmt to\b.*\d{4}/i.test(r.who);
const nameOf = (r: Txn) => squash(isNumbered(r) && r.note ? r.note : r.who).replace(PREFIX, '').replace(/\b[A-Z]{2,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());

interface Found {
  bill: BillNow;
  rows: Set<string>;
}

function amountOf(times: Time[]): { amount: number; isRough: boolean } {
  const some = times.slice(-3).map((t) => t.amount);
  const last = some.at(-1)!;
  return some.every((n) => near(n, last, 0.02)) ? { amount: last, isRough: false } : { amount: Math.round(some.reduce((a, b) => a + b, 0) / some.length), isRough: true };
}

/** The bills that the bank rows of the last three years show. */
export function findBills(book: Book): Found[] {
  const newest = new Map<string, string>();
  for (const r of book.rows) if (r.date > (newest.get(r.kind) ?? '')) newest.set(r.kind, r.date);
  const all = inOnePiece(book.rows).filter((r) => r.kind !== 'wise' && r.amount && r.date >= addDays(newest.get(r.kind)!, -1100));
  const out: Found[] = [];
  const taken = new Set<string>();
  const look = (keyOf: (t: Txn) => string) => {
    const groups = new Map<string, Txn[]>();
    for (const r of all) {
      if (taken.has(r.id)) continue;
      const had = groups.get(keyOf(r));
      if (had) had.push(r);
      else groups.set(keyOf(r), [r]);
    }
    for (const [key, rows] of groups) {
      const [first] = rows;
      const take = (times: Time[], match: string): boolean => {
        const every = rhythmOf(times, newest.get(first.kind)!);
        const { amount, isRough } = amountOf(times);
        // Something is bought in the same shop every week as well. What is on the card is only a bill when it costs the same.
        if (!every || (first.kind === 'card' && isRough && !times.slice(-3).every((t) => near(t.amount, amount, 0.15)))) return false;
        const last = times.at(-1)!;
        const date = MONTHS[every] ? dayIn(monthOf(last.date), usualDay(times)) : last.date;
        const dates = new Set(times.map((t) => t.date));
        const its = rows.filter((r) => dates.has(r.date));
        for (const r of its) taken.add(r.id);
        out.push({ bill: { id: match, name: nameOf(first), every, date, amount, isRough, kind: first.kind as BillNow['kind'], match, last: last.date }, rows: new Set(its.map((r) => r.id)) });
        return true;
      };
      const times = timesOf(rows);
      if (!take(times, key)) for (const some of byDayOfMonth(times.filter((t) => t.date >= addDays(newest.get(first.kind)!, -240)))) take(some, `${key}|${usualDay(some)}`);
    }
  };
  look(fullOf);
  look((t) => (isNumbered(t) ? fullOf(t) : payeeOf(t)));
  return out;
}

const NONE: BillChoices = { own: [], not: [] };
export const choicesOf = (book: Book): BillChoices => book.bills ?? NONE;

/** Every bill that counts: what was found, the way that you changed it, and your own. */
export function billsOf(book: Book, found = findBills(book)): BillNow[] {
  const { own, not } = choicesOf(book);
  const byMatch = new Map(own.flatMap((b) => (b.match ? [[b.match, b] as const] : [])));
  const seen = new Set(found.map((f) => f.bill.match));
  const its = found.filter((f) => !not.includes(f.bill.match!)).map(({ bill }): BillNow => {
    const mine = byMatch.get(bill.match!);
    return mine ? { ...bill, ...mine, amount: mine.amount ?? bill.amount, isRough: mine.amount === undefined && bill.isRough } : bill;
  });
  // One that was found once and changed by you stays when the rows stop, if it has an amount of its own.
  const others = own.filter((b) => !b.match || !seen.has(b.match)).flatMap((b): BillNow[] => (b.amount === undefined ? [] : [{ ...b, amount: b.amount, isRough: false, kind: b.match?.startsWith('card') ? 'card' : 'account' }]));
  return [...its, ...others];
}

/** The days that it is on, after one day and up to another. */
export function datesOf(b: Pick<Bill, 'every' | 'date'>, after: string, until: string): string[] {
  if (b.every === 'once') return b.date > after && b.date <= until ? [b.date] : [];
  const out: string[] = [];
  const months = MONTHS[b.every];
  if (months) {
    const from = monthOf(b.date);
    const steps = Math.floor(((Number(after.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(after.slice(5, 7)) - Number(from.slice(5, 7))) / months);
    for (let n = steps; ; n++) {
      const d = dayIn(addMonths(from, n * months), dayOf(b.date));
      if (d > until) return out;
      if (d > after) out.push(d);
    }
  }
  const days = EVERY[b.every];
  for (let d = addDays(b.date, Math.floor(daysBetween(b.date, after) / days) * days); d <= until; d = addDays(d, days)) if (d > after) out.push(d);
  return out;
}

export interface Coming {
  date: string;
  bill: BillNow;
  /** It should have been there already. */
  isLate?: true;
  /** What is in the account after it. Missing for what goes on the card. */
  balance?: number;
}

interface Balance {
  date: string;
  amount: number;
}

export interface Ahead {
  /** What was in the account, on which day, and who says so. */
  start: Balance & { from: 'statement' | 'you' | 'akahu' };
  coming: Coming[];
  /** What the account has at the end of each day, from the start on. */
  days: string[];
  balance: number[];
  lowest: { date: string; amount: number };
  /** What goes in and out in a month besides the bills. Less than 0 for more out than in. */
  others: number;
}

/** The balance to go on from, which is the newest there is: the bank's in the last statement, what you typed in, or what Akahu has. */
function startOf(book: Book, akahu: Balance | null): Ahead['start'] | null {
  const bank = checkAccount(book);
  const typed = choicesOf(book).balance;
  const all: Ahead['start'][] = [];
  if (bank) all.push({ date: bank.asOf, amount: bank.balance, from: 'statement' });
  if (akahu) all.push({ ...akahu, from: 'akahu' });
  if (typed) all.push({ ...typed, from: 'you' });
  // On one day, what you typed goes before the others.
  return all.reduce<Ahead['start'] | null>((best, x) => (!best || x.date >= best.date ? x : best), null);
}

const middle = (some: number[]) => {
  const s = [...some].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2 : 0;
};

/** What the account's other rows come to in a usual month: the middle one of the last six that are complete. */
function othersIn(book: Book, found: Found[], day: string): number {
  const { not } = choicesOf(book);
  const bills = new Set(found.filter((f) => !not.includes(f.bill.match!)).flatMap((f) => [...f.rows]));
  const months = new Map<string, number>();
  const last = monthOf(addDays(day, 1));
  for (let n = 1; n <= 6; n++) months.set(addMonths(last, -n), 0);
  let first = '9999';
  for (const r of inOnePiece(book.rows)) {
    if (r.kind !== 'account') continue;
    const m = monthOf(r.date);
    if (m < first) first = m;
    if (months.has(m) && !bills.has(r.id)) months.set(m, months.get(m)! + r.amount);
  }
  return cents(middle([...months].filter(([m]) => m >= first).map(([, n]) => n))) / 100;
}

/** What comes, day by day, up to a day. Null while there is no balance to go on from. `akahu` is what that has for the account. */
export function comingUp(book: Book, until: string, withOthers = true, akahu: Balance | null = null): Ahead | null {
  const start = startOf(book, akahu);
  if (!start) return null;
  const found = findBills(book);
  const others = othersIn(book, found, start.date);
  const coming = billsOf(book, found).flatMap((bill): Coming[] => {
    const period = EVERY[bill.every];
    // One that came a few days early or late is still the one of its day.
    const since = bill.last && Number.isFinite(period) ? addDays(bill.last, Math.min(10, Math.floor(period / 2))) : '';
    // A balance from after the last statement has everything up to its day in it.
    const missed = start.from === 'statement' && since && since < start.date ? datesOf(bill, since, start.date).slice(-1) : [];
    // Only when it is a few days late. Later than that, it was paid in another way.
    const late = missed.filter((d) => daysBetween(d, start.date) <= Math.min(10, period / 2)).map((): Coming => ({ date: addDays(start.date, 1), bill, isLate: true }));
    return [...late, ...datesOf(bill, since > start.date ? since : start.date, until).map((date) => ({ date, bill }))];
  });
  coming.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.bill.amount - b.bill.amount));
  const days: string[] = [];
  const balance: number[] = [];
  let has = start.amount;
  let next = 0;
  let lowest = { date: start.date, amount: start.amount };
  for (let d = start.date; d <= until; d = addDays(d, 1)) {
    if (d > start.date && withOthers) has += others / EVERY.month;
    for (; next < coming.length && coming[next].date === d; next++) {
      if (coming[next].bill.kind !== 'account') continue;
      has += coming[next].bill.amount;
      coming[next].balance = has;
    }
    days.push(d);
    balance.push(has);
    if (has < lowest.amount) lowest = { date: d, amount: has };
  }
  return { start, coming, days, balance, lowest, others };
}

export interface Paid {
  id: string;
  date: string;
  bill: BillNow;
  /** What it was then. */
  amount: number;
}

/** What was paid already of the bills in a month, from the bank rows. */
export function paidIn(book: Book, month: string): Paid[] {
  const found = findBills(book);
  const bills = new Map(billsOf(book, found).flatMap((b) => (b.match ? [[b.match, b] as const] : [])));
  const byRow = new Map(found.flatMap((f) => [...f.rows].map((id) => [id, bills.get(f.bill.match!)] as const)));
  return inOnePiece(book.rows).flatMap((r) => {
    const bill = byRow.get(r.id);
    return bill && monthOf(r.date) === month ? [{ id: r.id, date: r.date, bill, amount: into(r) }] : [];
  });
}

/** The weeks of a month, from Monday to Sunday. Days of the months around it are empty. */
export function weeksOf(month: string): (string | null)[][] {
  const last = dayIn(month, 31);
  const before = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const days = [...Array<null>(before).fill(null), ...Array.from({ length: dayOf(last) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}

// ---- what you say about them ----

const withChoices = (book: Book, c: BillChoices): Book => {
  const { bills: _, ...rest } = book;
  return c.own.length || c.not.length || c.balance ? { ...rest, bills: c } : rest;
};

/** Adds one, or changes the one with the same id. */
export function keepBill(book: Book, bill: Bill): Book {
  const c = choicesOf(book);
  const at = c.own.findIndex((b) => b.id === bill.id);
  return withChoices(book, { ...c, own: at < 0 ? [...c.own, bill] : c.own.map((b, i) => (i === at ? bill : b)), not: c.not.filter((m) => m !== bill.match) });
}

/** Takes one away. One that was found is remembered as something that isn't a bill. */
export function dropBill(book: Book, { id, match }: Pick<Bill, 'id' | 'match'>): Book {
  const c = choicesOf(book);
  return withChoices(book, { ...c, own: c.own.filter((b) => b.id !== id), not: match && !c.not.includes(match) ? [...c.not, match] : c.not });
}

/** Counts it again. */
export const takeBack = (book: Book, match: string) => withChoices(book, { ...choicesOf(book), not: choicesOf(book).not.filter((m) => m !== match) });

/** What is in the account on a day. Null goes by the bank's own figure again. */
export function typeBalance(book: Book, balance: BillChoices['balance'] | null): Book {
  const { balance: _, ...c } = choicesOf(book);
  return withChoices(book, balance ? { ...c, balance } : c);
}
