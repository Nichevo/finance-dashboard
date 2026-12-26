/**
 * What an investment is made of: shares, funds that are traded like them, and money in another currency, with how many of
 * each you have. With their prices, that is what the investment is worth.
 */
import type { Book } from './book';
import type { Holding } from './holdings';
import { catKey, squash } from './text';

export interface Share {
  /** The key of the holding that it is in. */
  in: string;
  name: string;
  /** What Yahoo calls it, such as "ZZZQ.NZ", or one of `FUNDS`. Money goes by its currency: "$USD". */
  symbol: string;
  units: number;
}

const SYMBOL = /^(\^?[A-Z\d][A-Z\d.=-]{0,19}|\$[A-Z]{3})$/;

/** A symbol as it was typed, tidied up. Null when it can't be one. */
export function readSymbol(text: string): string | null {
  const s = squash(text).toUpperCase().replace(/^\$ /, '$');
  return SYMBOL.test(s) ? s : null;
}

/** The currency, when it is money and not a share. */
export const moneyIn = (symbol: string) => (symbol.startsWith('$') ? symbol.slice(1) : undefined);

/** Whether something can be made of shares. Loans can't, and a rate is a price itself. */
export const canHold = (h: Holding) => h.is !== 'loan' && h.is !== 'rate';

export const sharesIn = (book: Pick<Book, 'shares'>, key: string) => (book.shares ?? []).filter((s) => s.in === key);

/** The same shares, in the order of the holdings that they are in. */
export function withShares(book: Book, shares: Share[]): Book {
  const { shares: _, ...rest } = book;
  const inOrder = book.holdings.filter(canHold).flatMap((h) => shares.filter((s) => s.in === h.key));
  return inOrder.length ? { ...rest, shares: inOrder.map((s) => ({ ...s, name: squash(s.name) })) } : rest;
}

const plain = (name: string) => catKey(name.replace(/\([^)]*\)/g, ' '));
/** The holding that somebody means with this name. Undefined when none fits, or more than one. */
export function holdingCalled(book: Pick<Book, 'holdings'>, name: string): Holding | undefined {
  const all = book.holdings.filter(canHold);
  const same = all.filter((h) => catKey(h.name) === catKey(name));
  if (same.length) return same[0];
  const alike = all.filter((h) => plain(h.name) === plain(name));
  return alike.length === 1 ? alike[0] : undefined;
}
