/** Changing the planning tab here: what is typed into its cells, and what of that isn't in Google yet. */
import type { Book, PlanColumn } from './book';
import { addMonths } from './dates';
import { looksBack, sameEntry, worth, type Entry } from './entry';
import { figuresOf, lastOver, withForecasts, type Figures } from './figures';
import { fullName } from './planColumns';
import { cents } from './text';

/** A year ("2027") stands for its budget. */
export const isYear = (when: string) => when.length === 4;

export interface CellEntry {
  /** The month, or the year for its budget. */
  when: string;
  key: string;
  /** Null empties the cell. For a column of words this is the text. */
  entry: Entry | null;
}

/** Whether this can be typed into. Totals add themselves up, except that a budget can be set for a whole group. */
export const canEnter = (c: PlanColumn, when: string) => (isYear(when) ? c.holds !== 'words' && !c.detail : c.holds !== 'total');

type Lists = Pick<Book, 'forecast' | 'typed' | 'entered' | 'words' | 'changed'>;

/** Which list of the book a cell is in. */
const listOf = (c: PlanColumn, when: string, over: string) => (c.holds === 'words' ? 'words' : isYear(when) || when > over || c.detail ? 'entered' : 'typed');

/** Whether two entries of a column say the same. A detail can be a price or a rate, and then a small difference matters. */
const isSame = (c: PlanColumn, a: Entry | null, b: Entry | null) => sameEntry(a, b, c.detail ? 1e-7 : undefined);

/** What is entered in a cell. Null when that is nothing, or a figure that comes from somewhere else. */
export const entryAt = (book: Book, c: PlanColumn, when: string, over = lastOver(book)): Entry | null => book[listOf(c, when, over)][when]?.[c.key] ?? null;

/** Whether nothing in this month came from the Google sheet, because it was added here. */
export const isNewHere = (book: Book, month: string) =>
  [book.entered, book.forecast, book.words].every((list) => Object.keys(list[month] ?? {}).every((key) => book.changed[month]?.[key]?.was === null));

/** The book with one cell of a list changed. Undefined takes the cell out. */
function put<N extends keyof Lists>(book: Book, name: N, when: string, key: string, v: Lists[N][string][string] | undefined): Book {
  const row = { ...book[name][when], [key]: v };
  if (v === undefined) delete row[key];
  const list = { ...book[name], [when]: row };
  if (!Object.keys(row).length) delete list[when];
  return { ...book, [name]: list };
}

/** Puts an entry in its cell, whatever was there. */
export function putEntry(book: Book, c: PlanColumn, when: string, over: string, entry: Entry | null): Book {
  const list = listOf(c, when, over);
  const next = put(book, list, when, c.key, (entry ?? undefined) as never);
  return list === 'entered' && entry === null ? put(next, 'forecast', when, c.key, undefined) : next;
}

/**
 * What an entry comes to for a whole year, where "last year" is everything in the year before it. Null when it looks
 * back at something else, such as last month.
 */
export function forYear(f: Figures, year: string, key: string, e: Entry): number | null {
  const total = (y: number, of: string) => f.sum(f.months.filter((m) => m.startsWith(String(y))), of);
  const n = worth(e, (back, of) => (back % 12 === 0 ? total(Number(year) - back / 12, of ?? key) : NaN));
  return Number.isFinite(n) ? cents(n) / 100 : null;
}

/** Types these into the cells, and works out the months ahead again. */
export function enter(book: Book, cells: CellEntry[]): Book {
  const over = lastOver(book);
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  let next = book;
  let figures: Figures | undefined;
  for (const { when, key, entry: typed } of cells) {
    const c = columns.get(key);
    if (!c || !canEnter(c, when)) continue;
    let entry = typed;
    if (typeof typed === 'string' && isYear(when) && looksBack(typed)) {
      // A budget stays what it was when it was made.
      entry = forYear((figures ??= figuresOf(book)), when, key, typed);
      if (entry === null) continue;
    } else if (typeof typed === 'string' && listOf(c, when, over) === 'typed') {
      // A month that is over keeps the figure and not how it was worked out.
      const f = (figures ??= figuresOf(book));
      const n = worth(typed, (back, of) => f.at(addMonths(when, -back), of ?? key));
      if (!Number.isFinite(n)) continue;
      entry = cents(n) / 100;
    }
    const was = entryAt(next, c, when, over);
    // A forecast that the sheet works out in a way of its own has no entry. Emptying it makes it nothing.
    const now = entry === null && was === null && listOf(c, when, over) === 'entered' && next.forecast[when]?.[key] ? 0 : entry;
    if (isSame(c, was, now)) continue;
    const before = next.changed[when]?.[key];
    if (!before) next = put(next, 'changed', when, key, { was });
    else if (before.added) next = put(next, 'changed', when, key, { was: before.was });
    else if (isSame(c, before.was, now)) next = put(next, 'changed', when, key, undefined);
    next = putEntry(next, c, when, over, now);
  }
  return next === book ? book : withForecasts(next);
}

/**
 * A total for a whole year, spread over the months of it that are still ahead in the same proportions as they have
 * now. Null when no month is ahead, or when the months that are over come to more already.
 */
export function spread(f: Figures, year: string, key: string, amount: number): CellEntry[] | null {
  const months = f.months.filter((m) => m.startsWith(year));
  const ahead = months.filter((m) => m > f.over);
  const rest = amount - f.sum(months.filter((m) => m <= f.over), key);
  if (!ahead.length || (Math.abs(rest) >= 0.005 && Math.sign(rest) !== Math.sign(amount))) return null;
  const now = ahead.map((m) => f.at(m, key) ?? 0);
  const all = now.reduce((a, b) => a + b, 0);
  const parts = Math.abs(all) >= 0.005 && now.every((n) => n * all >= 0) ? now.map((n) => n / all) : now.map(() => 1 / now.length);
  let left = cents(rest);
  return ahead.map((when, i) => {
    const n = i === ahead.length - 1 ? left : cents(rest * parts[i]);
    left -= n;
    return { when, key, entry: n / 100 };
  });
}

export interface Clash {
  when: string;
  key: string;
  name: string;
  mine: Entry | null;
  google: Entry | null;
}

/**
 * Takes the changes that were made here over to a book that was just read from a fresh copy of the sheet. One that
 * is in Google by now is done. Where Google was changed as well since, its version stays.
 *
 * A year that was added here can come into the sheet as well, as a copy of the rows of the year before. Then the
 * sheet's own rules count from there on, and what was typed into that year here is still a change to them.
 */
export function keepChanges(fresh: Book, mine: Book): { book: Book; clashes: Clash[] } {
  const [over, wasOver] = [lastOver(fresh), lastOver(mine)];
  const columns = new Map(fresh.plan.map((c) => [c.key, c]));
  const clashes: Clash[] = [];
  let book = fresh;
  for (const [when, cells] of Object.entries(mine.changed)) {
    const isNew = !isYear(when) && when > wasOver && isNewHere(mine, when);
    const isThere = Object.keys(fresh.entered[when] ?? {}).length > 0;
    for (const [key, change] of Object.entries(cells)) {
      const c = columns.get(key);
      // A forecast for a month that is over by now has done its work.
      if (!c || (!c.detail && listOf(c, when, wasOver) === 'entered' && !isYear(when) && when <= over)) continue;
      const entry = entryAt(mine, c, when, wasOver);
      const google = entryAt(fresh, c, when, over);
      const keep = (as: typeof change) => (book = put(putEntry(book, c, when, over, entry), 'changed', when, key, as));
      if (isNew && !isThere) {
        keep(change);
        continue;
      }
      if (change.added || isSame(c, entry, google)) continue;
      const isCopied = isNew && isSame(c, google, entryAt(fresh, c, addMonths(when, -12), over));
      if (isCopied || isSame(c, change.was, google)) keep({ was: google });
      else clashes.push({ when, key, name: fullName(fresh.plan, c), mine: entry, google });
    }
  }
  return { book, clashes };
}
