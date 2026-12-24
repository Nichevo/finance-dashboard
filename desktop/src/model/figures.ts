/** Every column's figure in every month: what happened in the months that are over, and the forecasts after them. */
import { rowMonth, type Book, type PlanColumn } from './book';
import { addDays, addMonths, monthOf, monthRange } from './dates';
import { worth, type Entry } from './entry';
import { addUp, figure, total, type Totals } from './totals';

/** The banks whose statements have to be in before a month is over. */
const NEEDED = ['card', 'account'] as const;

/**
 * The last month that is over: Google has its totals, or the statements of both banks reach to its last day. The
 * months after it have forecasts, even when a few of their rows are here already.
 */
export function lastOver(book: Book): string {
  const reach = new Map<string, string>();
  const to = (kind: string, day: string | undefined) => day && day > (reach.get(kind) ?? '') && reach.set(kind, day);
  for (const r of book.rows) to(r.kind, r.date);
  for (const s of book.statements) to(s.kind, s.to);
  const day = NEEDED.flatMap((k) => reach.get(k) ?? []).sort()[0];
  const here = !day ? '' : monthOf(addDays(day, 1)) > monthOf(day) ? monthOf(day) : addMonths(monthOf(day), -1);
  // A master file from before the tool knew this starts its forecasts right after that month.
  const next = Object.keys(book.forecast).sort()[0];
  const there = book.google?.plan?.over ?? (next ? addMonths(next, -1) : '');
  return here > there ? here : there;
}

/** From the first month with anything in it to the last one with a forecast, or to the end of the last year that was added. */
export function monthsOf(book: Book, over = lastOver(book)): string[] {
  let first = over;
  let last = over;
  const see = (m: string) => {
    if (m < first || !first) first = m;
    if (m > last) last = m;
  };
  for (const r of book.rows) see(rowMonth(r));
  for (const m of Object.keys(book.typed)) see(m);
  for (const m of Object.keys(book.forecast)) see(m);
  if (book.until) see(`${book.until}-12`);
  return first ? monthRange(first, last) : [];
}

type Series = (number | undefined)[];

/** A column that isn't a total, month by month. */
function ownSeries(book: Book, bank: Totals, c: PlanColumn, months: string[], over: string): Series {
  return months.map((m) => (m > over ? book.forecast[m]?.[c.key] : c.holds ? book.typed[m]?.[c.key] : figure(book, bank, c, m)));
}

export interface Figures {
  months: string[];
  /** The last month that is over. */
  over: string;
  /** Undefined where there is nothing at all, which isn't the same as 0. A category without a column has its bank rows. */
  at(month: string, key: string): number | undefined;
  /** All of these months together. */
  sum(months: string[], key: string): number;
}

/** Adds up a total's parts. Undefined when none of them has anything. */
function addParts(c: PlanColumn, part: (key: string) => number | undefined): number | undefined {
  let sum: number | undefined;
  const add = (keys: string[] | undefined, n: number) => {
    for (const k of keys ?? []) {
      const v = part(k);
      if (v !== undefined) sum = (sum ?? 0) + v * n;
    }
  };
  add(c.adds, 1);
  add(c.takes, -1);
  return sum;
}

export function figuresOf(book: Book, bank = addUp(book.rows)): Figures {
  const over = lastOver(book);
  const months = monthsOf(book, over);
  const place = new Map(months.map((m, i) => [m, i]));
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const done = new Map<string, Series>();
  const series = (key: string): Series => {
    const had = done.get(key);
    if (had) return had;
    const c = columns.get(key);
    let s: Series = [];
    if (c?.holds === 'total') {
      const parts = new Map([...(c.adds ?? []), ...(c.takes ?? [])].map((k) => [k, series(k)]));
      // For some months that are over, the sheet has a total of its own that isn't what its parts come to.
      s = months.map((m, i) => (m <= over ? book.typed[m]?.[key] : undefined) ?? addParts(c, (k) => parts.get(k)![i]));
    } else if (!c) s = months.map((m) => (m > over ? undefined : total(bank, { key, name: key, income: false }, m)));
    else if (c.holds !== 'words') s = ownSeries(book, bank, c, months, over);
    done.set(key, s);
    return s;
  };
  const at = (month: string, key: string) => series(key)[place.get(month) ?? -1];
  return { months, over, at, sum: (some, key) => some.reduce((n, m) => n + (at(m, key) ?? 0), 0) };
}

/** The budget for a year: what is entered for it, or for a total what its parts come to. */
export function budgetAt(book: Book, year: string, key: string): number | undefined {
  const e = book.entered[year]?.[key];
  if (e !== undefined) return worth(e, () => 0);
  const c = book.plan.find((x) => x.key === key);
  return c?.holds === 'total' ? addParts(c, (k) => budgetAt(book, year, k)) : undefined;
}

/** Works out the months ahead again from what is entered for them. Months that are over keep the forecast they had. */
export function withForecasts(book: Book): Book {
  const over = lastOver(book);
  const months = monthsOf(book, over);
  const ahead = months.findIndex((m) => m > over);
  if (ahead < 0) return book;
  const bank = addUp(book.rows);
  const forecast: Book['forecast'] = {};
  for (const [m, had] of Object.entries(book.forecast)) forecast[m] = { ...had };
  for (const c of book.plan) {
    if (c.holds === 'total' || c.holds === 'words') continue;
    const entries = months.map((m, i): Entry | undefined => (i < ahead ? undefined : book.entered[m]?.[c.key]));
    if (entries.every((e) => e === undefined)) continue;
    const s = ownSeries(book, bank, c, months, over);
    entries.forEach((e, i) => {
      if (e === undefined) return;
      const v = worth(e, (what, n) => {
        if (what === 'ago') return s[i - n] ?? 0;
        const some = s.slice(Math.max(0, i - n), i).filter((x) => x !== undefined);
        return some.length ? some.reduce((a, b) => a + b, 0) / some.length : 0;
      });
      s[i] = v;
      (forecast[months[i]] ??= {})[c.key] = v;
    });
  }
  return { ...book, forecast };
}
