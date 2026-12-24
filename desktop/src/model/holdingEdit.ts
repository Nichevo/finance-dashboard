/** Changing what you own and owe: values, what each of them is expected to grow, and which ones there are. */
import type { Book, ByMonth } from './book';
import { addMonths, monthOf } from './dates';
import type { Entry } from './entry';
import type { Holding, Worths } from './holdings';
import { isHolding } from './holdingValues';
import type { Clash } from './planEdit';
import type { Hidden, Why } from './planHide';
import { withShares } from './shares';
import { catKey, squash, toAmount } from './text';
import { sameWorth } from './worthEntry';

export { isHolding } from './holdingValues';

/** The row with how much each of them is expected to grow in a year. In `changed` it stands where others have a month. */
export const GROWTH = 'growth';

export interface WorthCell {
  /** A month, or GROWTH. */
  when: string;
  key: string;
  /** Null empties the cell. */
  entry: Entry | null;
}

/** A value for a month that hasn't begun is what you expect. */
const isAhead = (month: string, today: string) => month > monthOf(today);

/** Whether something can be typed here. A loan doesn't grow, and exchange rates have no forecasts. */
export function canType(h: Holding, when: string, today: string): boolean {
  if (when === GROWTH) return h.is !== 'loan' && h.is !== 'rate';
  return h.is !== 'rate' || !isAhead(when, today);
}

/** What was typed in a cell, or null. */
export const worthAt = (book: Book, when: string, key: string): Entry | null =>
  (when === GROWTH ? book.holdings.find((h) => h.key === key)?.rate : (book.worth[when]?.[key] ?? book.expect[when]?.[key])) ?? null;

/** Whether a month lacks a value where one is typed in as a rule, going by the three months before it. */
export const isMissed = (book: Book, month: string, key: string) => worthAt(book, month, key) === null && [1, 2, 3].some((n) => worthAt(book, addMonths(month, -n), key) !== null);

/** Growth as it is typed: "6" and "6%" are both 6% a year. Null when it is blank, undefined when it can't be read. */
export function readGrowth(text: string): number | null | undefined {
  const t = squash(text).replace(/\s?%$/, '');
  if (!t) return null;
  const n = toAmount(t);
  return n === null ? undefined : Number((n / 100).toPrecision(10));
}

/** What growth looks like in the box where it is typed: "6%". */
export const writeGrowth = (rate: number | null) => (rate === null ? '' : `${Number((rate * 100).toPrecision(10))}%`);

function put<T>(list: ByMonth<T>, when: string, key: string, v: T | undefined): ByMonth<T> {
  if (v === undefined && list[when]?.[key] === undefined) return list;
  const row = { ...list[when], [key]: v } as Record<string, T>;
  if (v === undefined) delete row[key];
  const next = { ...list, [when]: row };
  if (!Object.keys(row).length) delete next[when];
  return next;
}

function withGrowth(book: Book, key: string, rate: number | undefined): Book {
  return {
    ...book,
    holdings: book.holdings.map((h) => {
      if (h.key !== key) return h;
      const { rate: _, ...rest } = h;
      return rate === undefined ? rest : { ...rest, rate };
    }),
  };
}

function putEntry(book: Book, { when, key, entry }: WorthCell, list: 'worth' | 'expect'): Book {
  if (when === GROWTH) return withGrowth(book, key, typeof entry === 'number' ? entry : undefined);
  const v = entry ?? undefined;
  return { ...book, worth: put(book.worth, when, key, list === 'worth' ? v : undefined), expect: put(book.expect, when, key, list === 'expect' ? v : undefined) };
}

/** Types these into the cells. */
export function enterWorth(book: Book, cells: WorthCell[], today: string): Book {
  const holdings = new Map(book.holdings.map((h) => [h.key, h]));
  let next = book;
  for (const cell of cells) {
    const { when, key, entry } = cell;
    const h = holdings.get(key);
    if (!h || !canType(h, when, today)) continue;
    const was = worthAt(next, when, key);
    if (sameWorth(was, entry)) continue;
    const before = next.changed[when]?.[key];
    next = putEntry(next, cell, isAhead(when, today) ? 'expect' : 'worth');
    next = { ...next, changed: put(next.changed, when, key, !before ? { was } : sameWorth(before.was, entry) ? undefined : before) };
  }
  return next;
}

// ---- which ones there are ----

/** What can be said about a holding. Growth is typed in the table. */
export type Setup = Omit<Holding, 'key' | 'rate' | 'mine'>;

/** A holding with nothing in it yet, behind the others of its kind. */
export function addHolding(book: Book, setup: Setup): { book: Book; key: string } {
  const taken = new Set(book.holdings.map((h) => h.key));
  const base = `$ ${catKey(setup.name)}`;
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base} ${n}`;
  return { book: { ...book, holdings: [...book.holdings, { ...setup, key, name: squash(setup.name), mine: true }] }, key };
}

export function changeHolding(book: Book, key: string, setup: Setup): Book {
  return { ...book, holdings: book.holdings.map((h) => (h.key === key ? { ...setup, key, name: squash(setup.name), ...(h.rate === undefined ? {} : { rate: h.rate }), mine: true } : h)) };
}

/** Whether the sheet has a column for it. One that only is here can go again. */
export const isInSheet = (book: Book, key: string) => !!book.google?.plan?.columns[key];

export function removeHolding(book: Book, key: string): Book {
  if (isInSheet(book, key)) return book;
  const without = <T>(list: ByMonth<T>) => Object.keys(list).reduce((all, when) => put(all, when, key, undefined), list);
  const { show: had, ...rest } = book;
  const { [key]: _, ...show } = had ?? {};
  const left = { ...rest, holdings: book.holdings.filter((h) => h.key !== key), worth: without(book.worth), expect: without(book.expect), changed: without(book.changed), ...(book.priced ? { priced: without(book.priced) } : {}), ...(Object.keys(show).length ? { show } : {}) };
  return withShares(left, book.shares ?? []);
}

/** Why a name can't be used, or null when it can. */
export function holdingNameProblem(book: Book, name: string, key?: string): string | null {
  if (!squash(name)) return 'Give it a name.';
  return book.holdings.some((h) => h.key !== key && catKey(h.name) === catKey(name)) ? 'There is one with this name already.' : null;
}

// ---- the ones that are out of the way ----

/** The ones that you hid, and the ones with nothing in the last twelve months and nothing ahead. */
export function hiddenHoldings(book: Book, w: Worths): Hidden {
  const out = new Map<string, Why>();
  const { show = {} } = book;
  const since = addMonths(w.last, -11);
  const months = w.months.filter((m) => m >= since);
  for (const h of book.holdings) {
    const isNew = !isInSheet(book, h.key) && !w.months.some((m) => worthAt(book, m, h.key) !== null);
    const isUsed = isNew || months.some((m) => Math.abs(w.at(m, h.key) ?? 0) >= 0.005);
    const why = show[h.key] === false ? 'you' : show[h.key] || isUsed ? undefined : 'old';
    if (why) out.set(h.key, why);
  }
  return out;
}

/** The book with one of them shown or hidden. Only what isn't so by itself is remembered. */
export function withHoldingShown(book: Book, w: Worths, key: string, isShown: boolean): Book {
  if (hiddenHoldings(book, w).has(key) !== isShown) return book;
  const { show: had, ...rest } = book;
  const { [key]: _, ...show } = had ?? {};
  const without: Book = { ...rest, ...(Object.keys(show).length ? { show } : {}) };
  return hiddenHoldings(without, w).has(key) !== isShown ? without : { ...rest, show: { ...show, [key]: isShown } };
}

// ---- a fresh copy of the sheet ----

/**
 * Takes what was changed here over to a book that was just read from a fresh copy of the sheet: how holdings were set
 * up, the ones that the sheet doesn't have, and the values that aren't in it yet. Where the sheet was changed as well
 * since, its version stays.
 */
export function keepHoldings(fresh: Book, mine: Book): { book: Book; clashes: Clash[] } {
  const own = new Map(mine.holdings.map((h) => [h.key, h]));
  const theirs = new Set(fresh.holdings.map((h) => h.key));
  const added = mine.holdings.filter((h) => h.mine && !theirs.has(h.key) && !isInSheet(mine, h.key));
  const clashes: Clash[] = [];
  let book: Book = {
    ...fresh,
    holdings: [
      ...fresh.holdings.map((h) => {
        const had = own.get(h.key);
        if (!had?.mine) return h;
        const { rate: _, ...setup } = had;
        return h.rate === undefined ? setup : { ...setup, rate: h.rate };
      }),
      ...added,
    ],
  };
  const listOf = (when: string, key: string) => (mine.worth[when]?.[key] === undefined && mine.expect[when]?.[key] !== undefined ? 'expect' : 'worth');
  for (const { key } of added) {
    for (const when of new Set([...Object.keys(mine.worth), ...Object.keys(mine.expect)])) {
      const entry = worthAt(mine, when, key);
      if (entry !== null) book = putEntry(book, { when, key, entry }, listOf(when, key));
    }
  }
  const isAdded = new Set(added.map((h) => h.key));
  for (const [when, cells] of Object.entries(mine.changed)) {
    for (const [key, change] of Object.entries(cells)) {
      if (!isHolding(key) || !(theirs.has(key) || isAdded.has(key))) continue;
      const entry = worthAt(mine, when, key);
      const google = isAdded.has(key) ? change.was : worthAt(fresh, when, key);
      if (sameWorth(entry, google)) continue;
      if (sameWorth(change.was, google)) {
        book = putEntry(book, { when, key, entry }, listOf(when, key));
        book = { ...book, changed: put(book.changed, when, key, { was: google }) };
      } else if ((listOf(when, key) === 'worth' || fresh.worth[when]?.[key] === undefined) && !sameWorth(entry, mine.priced?.[when]?.[key]?.n ?? null)) {
        // What you expected of a month has done its work once the sheet has what it came to, and so has what was filled in
        // from prices.
        clashes.push({ when, key, name: own.get(key)!.name, mine: entry, google });
      }
    }
  }
  return { book: withShares(book, mine.shares ?? []), clashes };
}
