/**
 * Trying out a change in the plan, such as buying a car in June, without changing the plan. Each has a name and what is
 * typed for it, and can be switched on and off. They are kept in the master file, and never go to Google or to the app.
 */
import { addMonths } from './dates';
import type { Book, ByMonth } from './book';
import { looksAround, sameEntry, type Entry } from './entry';
import { figuresOf, goesRound, lastOver, type Figures } from './figures';
import { leftOverOf } from './planColumns';
import { enter, entryAt, isYear, type CellEntry } from './planEdit';
import { squash } from './text';

export interface PlanTry {
  id: string;
  name: string;
  /** What is typed for it, by month and by column. Null is a cell that is emptied. */
  cells: ByMonth<Entry | null>;
}

export const triesIn = (book: Book): PlanTry[] => book.tries ?? [];
export const sizeOfTry = (t: PlanTry) => Object.values(t.cells).reduce((n, row) => n + Object.keys(row).length, 0);

const withTries = (book: Book, tries: PlanTry[]): Book => {
  const { tries: _, ...rest } = book;
  return tries.length ? { ...rest, tries } : rest;
};
const changed = (book: Book, id: string, how: (t: PlanTry) => PlanTry) => withTries(book, triesIn(book).map((t) => (t.id === id ? how(t) : t)));

export function addTry(book: Book, id: string, name = ''): Book {
  const names = new Set(triesIn(book).map((t) => t.name));
  let usual = 'New idea';
  for (let n = 2; names.has(usual); n++) usual = `New idea ${n}`;
  return withTries(book, [...triesIn(book), { id, name: squash(name) || usual, cells: {} }]);
}

export const dropTry = (book: Book, id: string) => withTries(book, triesIn(book).filter((t) => t.id !== id));
export const nameTry = (book: Book, id: string, name: string) => (squash(name) ? changed(book, id, (t) => ({ ...t, name: squash(name) })) : book);

/** Whether something can be tried out here: what is over is over. */
export const canTry = (book: Book, when: string, over = lastOver(book)) => (isYear(when) ? when >= addMonths(over, 1).slice(0, 4) : when > over);

/** What is typed for it that still says something: its month isn't over, and its column is there. */
function cellsOf(book: Book, t: PlanTry, over = lastOver(book)): CellEntry[] {
  const columns = new Set(book.plan.map((c) => c.key));
  return Object.keys(t.cells).sort().filter((when) => canTry(book, when, over)).flatMap((when) => Object.entries(t.cells[when]).filter(([key]) => columns.has(key)).map(([key, entry]) => ({ when, key, entry })));
}

/** The book with these switched on, to look at. Where two of them have the same cell, the last one counts. */
export function withTried(book: Book, ids: string[]): Book {
  const cells = triesIn(book).filter((t) => ids.includes(t.id)).flatMap((t) => cellsOf(book, t));
  // What differs from Google stays what it was, because nothing of this goes there.
  return cells.length ? { ...enter(book, cells), changed: book.changed } : book;
}

/** The cells that say something else than the plan because of these, as "2027-03 car". */
export const triedCells = (book: Book, ids: string[]) => new Set(triesIn(book).filter((t) => ids.includes(t.id)).flatMap((t) => cellsOf(book, t)).map((c) => `${c.when} ${c.key}`));

/**
 * Types these for one of them. What the plan has there already isn't something to try out, so that goes from it. Says
 * why when it can't be done, with what else is switched on.
 */
export function typeInTry(book: Book, id: string, cells: CellEntry[], on: string[]): Book | string {
  const over = lastOver(book);
  if (cells.some((c) => !canTry(book, c.when, over))) return 'That month is over. Only what is ahead can be tried out.';
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const next = changed(book, id, (t) => {
    const all: PlanTry['cells'] = { ...t.cells };
    for (const { when, key, entry } of cells) {
      const c = columns.get(key);
      if (!c) continue;
      const row = { ...all[when], [key]: entry };
      if (sameEntry(entryAt(book, c, when, over), entry)) delete row[key];
      all[when] = row;
      if (!Object.keys(row).length) delete all[when];
    }
    return { ...t, cells: all };
  });
  const some = cells.filter(({ entry }) => entry !== null && looksAround(entry));
  if (some.length && goesRound(withTried(next, on), some) && !goesRound(withTried(book, on), some)) return 'That would go round in a circle, because the figure would need itself.';
  return next;
}

/** Puts it in the plan, as if it was typed there. From then on it goes to Google like everything else. */
export function keepTry(book: Book, id: string): Book {
  const t = triesIn(book).find((x) => x.id === id);
  return t ? dropTry(enter(book, cellsOf(book, t)), id) : book;
}

export interface TryEffect {
  /** How much more is left over in all of the months ahead, or less. */
  all: number;
  /** The years in which it makes a difference. */
  years: { year: string; was: number; now: number }[];
  /** Other months of the same columns that change along with them, because their rules look back. */
  follows: number;
}

/** What these do to what is left over. Null when the plan has no such total. */
export function effectOfTries(book: Book, ids: string[], plan: Figures = figuresOf(book)): TryEffect | null {
  const left = leftOverOf(book.plan);
  if (!left) return null;
  const tried = figuresOf(withTried(book, ids));
  const years = new Map<string, { was: number; now: number }>();
  let all = 0;
  for (const m of plan.months) {
    const [was, now] = [plan.at(m, left.key) ?? 0, tried.at(m, left.key) ?? 0];
    if (m > plan.over) all += now - was;
    const y = years.get(m.slice(0, 4)) ?? { was: 0, now: 0 };
    years.set(m.slice(0, 4), { was: y.was + was, now: y.now + now });
  }
  const typed = triedCells(book, ids);
  const keys = new Set([...typed].map((c) => c.slice(c.indexOf(' ') + 1)));
  const follows = plan.months.filter((m) => m > plan.over && [...keys].some((key) => !typed.has(`${m} ${key}`) && Math.abs((tried.at(m, key) ?? 0) - (plan.at(m, key) ?? 0)) >= 0.5)).length;
  return { all, follows, years: [...years].filter(([, y]) => Math.abs(y.now - y.was) >= 0.5).map(([year, y]) => ({ year, ...y })) };
}
