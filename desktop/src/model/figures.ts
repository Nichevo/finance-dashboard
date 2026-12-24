/** Every column's figure in every month: what happened in the months that are over, and the forecasts after them. */
import { rowMonth, type Book, type PlanColumn } from './book';
import { addDays, addMonths, monthOf, monthRange } from './dates';
import { result, worth, type Look } from './entry';
import { isHolding, valuesOf, type Values } from './holdingValues';
import { addUp, besides, total, type Totals } from './totals';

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

/** What is entered for a month comes to, or undefined where nothing is. */
type Entered = (c: PlanColumn, i: number, look: Look) => { v: number | undefined } | undefined;

interface CellOptions {
  /** For what is worked out again. Without it, the figures are the ones that the book has. */
  entered?: Entered;
  /** Told when a figure turns out to look at itself. It comes to nothing then. */
  onRound?: () => void;
}

/** Looks up any column in any month, by the month's number. Each figure is worked out once, when something asks for it. */
function cellsOf(book: Book, bank: Totals, months: string[], over: string, { entered, onRound }: CellOptions = {}) {
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const place = new Map(months.map((m, i) => [m, i]));
  /** By column. Null is one that is being worked out. */
  const done = new Map<string, (number | undefined | null)[]>();
  let holdings: Values | undefined;
  const find = (key: string, i: number): number | undefined => {
    const [c, m] = [columns.get(key), months[i]];
    if (!c) {
      if (!isHolding(key)) return m > over ? undefined : total(bank, { key, name: key, income: false }, m);
      holdings ??= valuesOf(book, (month, k) => at(k, place.get(month) ?? -1), over, months.at(-1) ?? '');
      return holdings.at(m, key);
    }
    if (c.holds === 'words') return undefined;
    // For some months that are over, the sheet has a total of its own that isn't what its parts come to.
    if (c.holds === 'total') return (m <= over ? book.typed[m]?.[key] : undefined) ?? addParts(c, (k) => at(k, i));
    const look: Look = (back, of) => at(of ?? key, i - back);
    const own = entered?.(c, i, look);
    if (own) return own.v;
    if (m > over || c.detail) return book.forecast[m]?.[key];
    return book.typed[m]?.[key] ?? (c.holds ? undefined : total(bank, c, m) + worth(besides(book, m, key), look));
  };
  const at = (key: string, i: number): number | undefined => {
    if (i < 0 || i >= months.length) return undefined;
    let s = done.get(key);
    if (!s) done.set(key, (s = []));
    if (!(i in s)) {
      s[i] = null;
      s[i] = find(key, i);
    }
    const v = s[i];
    if (v !== null) return v;
    onRound?.();
    return NaN;
  };
  return at;
}

export function figuresOf(book: Book, bank = addUp(book.rows)): Figures {
  const over = lastOver(book);
  const months = monthsOf(book, over);
  const place = new Map(months.map((m, i) => [m, i]));
  const cells = cellsOf(book, bank, months, over);
  const at = (month: string, key: string) => cells(key, place.get(month) ?? -1);
  return { months, over, at, sum: (some, key) => some.reduce((n, m) => n + (at(m, key) ?? 0), 0) };
}

/** What the planning tab adds to a category's bank rows in a month. Less than 0 when it takes something off. */
export const besidesAt = (book: Book, f: Pick<Figures, 'at'>, month: string, key: string) => worth(besides(book, month, key), (back, of) => f.at(addMonths(month, -back), of ?? key));

/** What a category has come to so far in a month, whether or not that is over: its bank rows, or what is typed there instead. */
export const soFar = (book: Book, f: Pick<Figures, 'at'>, bank: Totals, c: PlanColumn, month: string) => book.typed[month]?.[c.key] ?? total(bank, c, month) + besidesAt(book, f, month, c.key);

/** The budget for a year: what is entered for it, or for a total what its parts come to. */
export function budgetAt(book: Book, year: string, key: string): number | undefined {
  const e = book.entered[year]?.[key];
  if (e !== undefined) return worth(e, () => 0);
  const c = book.plan.find((x) => x.key === key);
  return c?.holds === 'total' ? addParts(c, (k) => budgetAt(book, year, k)) : undefined;
}

/** What is entered for the months ahead, and for details in every month, worked out from everything else. */
function workingOut(book: Book, months: string[], over: string): Entered {
  return (c, i, look) => {
    const e = months[i] > over || c.detail ? book.entered[months[i]]?.[c.key] : undefined;
    if (e === undefined) return undefined;
    const v = result(e, look);
    return { v: Number.isFinite(v) ? v : undefined };
  };
}

/**
 * Works out again what is entered. For everything but details, months that are over keep the forecast that they had, to
 * look back at.
 */
export function withForecasts(book: Book): Book {
  const over = lastOver(book);
  const months = monthsOf(book, over);
  const columns = book.plan.filter((c) => c.holds !== 'total' && c.holds !== 'words');
  const entered = workingOut(book, months, over);
  const forecast: Book['forecast'] = { ...book.forecast };
  const mine = new Set<string>();
  let isSame = true;
  const at = cellsOf(book, addUp(book.rows), months, over, {
    entered: (c, i, look) => {
      const [own, m] = [entered(c, i, look), months[i]];
      if (!own || forecast[m]?.[c.key] === own.v) return own;
      isSame = false;
      if (!mine.has(m)) forecast[m] = { ...forecast[m] };
      mine.add(m);
      if (own.v === undefined) delete forecast[m][c.key];
      else forecast[m][c.key] = own.v;
      return own;
    },
  });
  // Month by month, because what is entered looks back.
  months.forEach((_, i) => columns.forEach((c) => at(c.key, i)));
  return isSame ? book : { ...book, forecast };
}

/** Whether what is entered in one of these cells looks at itself in the end, by way of other columns. */
export function goesRound(book: Book, cells: { when: string; key: string }[]): boolean {
  const over = lastOver(book);
  const months = monthsOf(book, over);
  let isRound = false;
  const at = cellsOf(book, addUp(book.rows), months, over, { entered: workingOut(book, months, over), onRound: () => (isRound = true) });
  for (const { when, key } of cells) at(key, months.indexOf(when));
  return isRound;
}
