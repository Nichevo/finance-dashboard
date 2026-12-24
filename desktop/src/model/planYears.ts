/** Making the plan a year longer, with forecasts that go on the way they did in the year before. */
import type { Book, PlanColumn } from './book';
import { addMonths, monthRange } from './dates';
import type { Entry } from './entry';
import { figuresOf, type Figures } from './figures';
import { GROWTH } from './holdingEdit';
import { enter, isNewHere, isYear, type CellEntry } from './planEdit';
import { notesOf } from './shape';

const yearOf = (month: string) => month.slice(0, 4);

/** The year that comes next: the one after the last month, or what is left of the year that this one is in. */
export function nextYear(f: Figures): string {
  const last = f.months[f.months.length - 1];
  return last ? yearOf(addMonths(last, 1)) : '';
}

/** The months at the end of the plan that were added here. The sheet has nothing for them, though it can have a row. */
export function addedMonths(book: Book, f: Pick<Figures, 'months' | 'over'>): string[] {
  if (!book.until) return [];
  return f.months.slice(f.months.findLastIndex((m) => m <= f.over || !isNewHere(book, m)) + 1);
}

/** The last year, when it was added here and hasn't begun. Null when it can't go. */
export function lastAdded(book: Book, f: Figures): string | null {
  const last = addedMonths(book, f).at(-1);
  return last && `${yearOf(last)}-01` > f.over ? yearOf(last) : null;
}

/** Columns with costs that only come once, going by the notes beside them, and those notes. */
export const onceOnly = (plan: PlanColumn[]): ReadonlySet<string> =>
  new Set(plan.flatMap((c) => (c.holds === 'typed' ? (notesOf(plan, c.key) ?? []) : [])).flatMap((notes) => [plan[plan.indexOf(notes) - 1].key, notes.key]));

/**
 * For a figure that has no rule of its own, because the sheet works it out in another way: whether it is most like the
 * month before it, or like the same month a year ago.
 */
function likeBefore(f: Figures, key: string, months: string[]): Entry {
  const off = (back: number) => months.reduce((n, m) => n + Math.abs((f.at(m, key) ?? 0) - (f.at(addMonths(m, -back), key) ?? 0)), 0);
  return off(12) < off(1) ? 'last year' : 'last month';
}

/**
 * The book with one more year. Each month of it gets what the same month of the year before has: the same rule, the
 * same number and the same note. Costs with a note beside them only come once, so those stay empty.
 */
export function addYear(book: Book): Book {
  const f = figuresOf(book);
  const until = nextYear(f);
  if (!until) return book;
  const once = onceOnly(book.plan);
  const before = f.months.slice(-12);
  const months = monthRange(addMonths(before[before.length - 1], 1), `${until}-12`);
  const cells = book.plan.filter((c) => c.holds !== 'total' && !once.has(c.key)).flatMap(({ key, holds }) =>
    months.map((when): CellEntry => {
      const m = addMonths(when, -12);
      const own = holds === 'words' ? book.words[m]?.[key] : book.entered[m]?.[key];
      return { when, key, entry: own ?? (holds !== 'words' && f.at(m, key) ? likeBefore(f, key, before) : null) };
    }),
  );
  const next = enter({ ...book, until }, cells);
  const changed = { ...next.changed };
  for (const m of months) if (changed[m]) changed[m] = Object.fromEntries(Object.entries(changed[m]).map(([key, { was }]) => [key, { was, added: true }]));
  return { ...next, changed };
}

/** The book without the months of the last year that were added here, and without what is in them. */
export function dropYear(book: Book): Book {
  const f = figuresOf(book);
  const year = lastAdded(book, f);
  if (!year) return book;
  const added = addedMonths(book, f);
  const from = added.find((m) => yearOf(m) === year)!;
  // The year's budget goes along with it, unless the sheet has the first months of the year.
  const goes = (when: string) => (isYear(when) ? when === year && from.endsWith('-01') : when !== GROWTH && when >= from);
  const without = <T>(list: Record<string, T>) => Object.fromEntries(Object.entries(list).filter(([when]) => !goes(when)));
  const { until: _, ...rest } = book;
  const b: Book = { ...rest, entered: without(book.entered), forecast: without(book.forecast), words: without(book.words), expect: without(book.expect), changed: without(book.changed) };
  // The year before it can be one that was added here as well.
  return added[0] < from ? { ...b, until: String(Number(year) - 1) } : b;
}
