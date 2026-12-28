/** How good the forecasts were: what the plan said about the months that are over, against what they came to. */
import type { Book, PlanColumn } from './book';
import type { Figures } from './figures';
import { monthRange } from './dates';
import { countsOf, moneyIn } from './planColumns';

export interface PastForecasts {
  name: string;
  year: string;
  /** All twelve of them. */
  months: string[];
  /** NaN where no forecast was kept, or where the month isn't over. */
  said: number[];
  came: number[];
  /** Over the months that have both. */
  all: { months: number; more: number; said: number; came: number };
  /** Set for money that comes in, of which more is better. */
  isIn: boolean;
}

export interface Off {
  key: string;
  name: string;
  /** How much more it came to than the forecasts. */
  by: number;
  isIn: boolean;
}

/** Less than this in all isn't worth a mention. */
const LITTLE = 20;

/** The column itself, or for one that says more about another, or that holds words, the one that it belongs to. */
function columnFor(plan: PlanColumn[], key: string): PlanColumn | undefined {
  const byKey = new Map(plan.map((c) => [c.key, c]));
  let c = byKey.get(key);
  while (c && (c.detail || c.holds === 'words')) c = byKey.get(c.under ?? '');
  return c;
}

/** What the forecast of a month was. Undefined when there wasn't one. A total had one when any of its parts did. */
function saidOf(book: Book, c: PlanColumn): (month: string) => number | undefined {
  const parts = c.holds === 'total' ? countsOf(book.plan, c) : new Map([[c.key, 1]]);
  return (month) => {
    let sum: number | undefined;
    for (const [key, n] of parts) {
      const v = book.forecast[month]?.[key];
      if (v !== undefined) sum = (sum ?? 0) + v * n;
    }
    return sum;
  };
}

/** The last year up to this one with months that are over and had a forecast, or else the first one after it. */
function yearWith(months: string[], year: string): string | undefined {
  const years = months.map((m) => m.slice(0, 4));
  return years.findLast((y) => y <= year) ?? years[0];
}

/** What a column came to in a year, month by month, beside what the plan had said. Null when no forecast was kept. */
export function pastForecasts(book: Book, f: Figures, key: string, year: string): PastForecasts | null {
  const c = columnFor(book.plan, key);
  if (!c) return null;
  const said = saidOf(book, c);
  const all = f.months.filter((m) => m <= f.over && said(m) !== undefined);
  const its = yearWith(all, year);
  if (!its) return null;
  const months = monthRange(`${its}-01`, `${its}-12`);
  const isOver = new Set(f.months.filter((m) => m <= f.over));
  const came = (m: string) => (isOver.has(m) ? (f.at(m, c.key) ?? 0) : NaN);
  const both = all.filter((m) => m.startsWith(its));
  return {
    name: c.name, year: its, months,
    said: months.map((m) => (isOver.has(m) ? (said(m) ?? NaN) : NaN)),
    came: months.map(came),
    all: { months: both.length, more: both.filter((m) => came(m) - said(m)! >= 0.5).length, said: both.reduce((n, m) => n + said(m)!, 0), came: both.reduce((n, m) => n + came(m), 0) },
    isIn: moneyIn(book.plan).has(c.key),
  };
}

/** The categories that were furthest off in a year, the furthest first. */
export function furthestOff(book: Book, f: Figures, year: string, most = 3): Off[] {
  const months = f.months.filter((m) => m.startsWith(year) && m <= f.over);
  const comesIn = moneyIn(book.plan);
  return book.plan
    .filter((c) => !c.holds && !c.detail)
    .map((c): Off => ({ key: c.key, name: c.name, isIn: comesIn.has(c.key), by: months.reduce((n, m) => (book.forecast[m]?.[c.key] === undefined ? n : n + (f.at(m, c.key) ?? 0) - book.forecast[m][c.key]), 0) }))
    .filter((o) => Math.abs(o.by) >= LITTLE)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
    .slice(0, most);
}
