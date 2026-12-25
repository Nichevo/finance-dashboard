/**
 * The shares that one of your workbooks has a line for. How many there are is typed there, and Holdings goes by it, so
 * that it doesn't have to be typed twice.
 */
import type { Book } from './book';
import { changeShares } from './priced';
import type { Prices } from './prices';
import type { Share } from './shares';
import { placeShares, sharesInTabs } from './sharesTab';
import { calcOf } from './tabCalc';
import { inside } from './workbooks';

export interface LinkedShares {
  /** The workbook that they are in. */
  key: string;
  shares: Share[];
  /** What else is in there, by names that no holding has. */
  lost: string[];
}

/** Null when none of the workbooks has shares of a holding. `now` is what TODAY says. */
export function linkedShares(book: Book, now: number): LinkedShares | null {
  for (const { key } of book.workbooks) {
    const its = inside(book, key)!;
    const placed = placeShares(book, sharesInTabs(its.tabs, calcOf(its, now)));
    if (placed.shares.length) return { key, ...placed };
  }
  return null;
}

/** The book with what the workbooks say about your shares. The same one comes back when it has that already. */
export function followShares(book: Book, prices: Prices | null, today: string, now: number): Book {
  const linked = linkedShares(book, now);
  if (!linked) return book;
  const theirs = new Set(linked.shares.map((s) => s.in));
  const mine = book.shares ?? [];
  const isSame = (a: Share[], b: Share[]) => JSON.stringify(a.map((s) => [s.in, s.name, s.symbol, s.units]).sort()) === JSON.stringify(b.map((s) => [s.in, s.name, s.symbol, s.units]).sort());
  if (isSame(mine.filter((s) => theirs.has(s.in)), linked.shares)) return book;
  return changeShares(book, [...mine.filter((s) => !theirs.has(s.in)), ...linked.shares], prices, today).book;
}
