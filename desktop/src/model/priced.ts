/**
 * Values that fill themselves in. Once the day of a month's values has come, what is made of shares gets what those are
 * worth then, and the exchange rates get theirs. What you typed always stays.
 */
import type { Book, ByMonth } from './book';
import { addMonths, monthOf, monthRange } from './dates';
import { enterWorth, worthAt, type WorthCell } from './holdingEdit';
import { valueDate, type Holding } from './holdings';
import { codeOf, isSettled, localDay, quoteOn, rateOn, type Prices } from './prices';
import { canHold, sharesIn, withShares, type Share } from './shares';
import { cents } from './text';
import { sameWorth } from './worthEntry';

/** What was filled in for a month. It stays when you type something else or empty the cell, so that it isn't filled in again. */
export interface Priced {
  n: number;
  /** Set while that day isn't over or the price of a fund for it isn't there yet, so that it can still change. */
  open?: true;
}

/** Whether it can have its values from prices. */
export const isPriced = (book: Book, h: Holding) => (h.is === 'rate' ? codeOf(h.name) !== undefined : canHold(h) && sharesIn(book, h.key).length > 0);

export interface Sum {
  /** Undefined when a price is missing. */
  n?: number;
  missing: Share[];
}

/** What some shares were worth on a day, in New Zealand dollars. Undefined when their price is missing. */
export function worthOn(prices: Prices, s: Pick<Share, 'symbol' | 'units'>, day: string): number | undefined {
  const q = quoteOn(prices, s.symbol, day);
  return q && (s.units * q.price) / q.rate;
}

/** What it comes to on a day, going by what is in it now. */
export function sumOn(book: Book, prices: Prices, h: Holding, day: string): Sum {
  if (h.is === 'rate') {
    const rate = rateOn(prices, codeOf(h.name) ?? '', day);
    return { missing: [], ...(rate === undefined ? {} : { n: Number(rate.toFixed(4)) }) };
  }
  const shares = sharesIn(book, h.key);
  const worth = shares.map((s) => worthOn(prices, s, day));
  const missing = shares.filter((_, i) => worth[i] === undefined);
  return { missing, ...(missing.length ? {} : { n: cents(worth.reduce<number>((n, v) => n + v!, 0)) / 100 }) };
}

/** Whether a cell has what was filled in for it. */
export function fromPrices(book: Book, month: string, key: string): Priced | undefined {
  const p = book.priced?.[month]?.[key];
  return p && sameWorth(worthAt(book, month, key), p.n) ? p : undefined;
}

/** The last month whose values can be known: the day that they are for has come. */
export const lastDue = (book: Book, today: string) => (valueDate(book, monthOf(today)) <= today ? monthOf(today) : addMonths(monthOf(today), -1));

/** What the prices say that something was worth in a month. Undefined when the day of its values hasn't come, or they don't go that far. */
export function pricedAt(book: Book, prices: Prices, h: Holding, month: string, today: string): number | undefined {
  const day = valueDate(book, month);
  return isPriced(book, h) && day <= today && day <= localDay(prices.saved) ? sumOn(book, prices, h, day).n : undefined;
}

export interface FilledIn {
  book: Book;
  /** The book to go back to. It remembers what was filled in, so that it isn't filled in again. */
  before: Book;
  /** The cells that were empty. Others can have got the last prices of their day. */
  filled: WorthCell[];
}

/** Fills these cells in, whatever is in them. The ones without a price stay as they are. */
export function putPrices(book: Book, prices: Prices, cells: { month: string; key: string }[], today: string): FilledIn {
  const holdings = new Map(book.holdings.map((h) => [h.key, h]));
  const [filled, others]: WorthCell[][] = [[], []];
  let [priced, before]: ByMonth<Priced>[] = [book.priced ?? {}, book.priced ?? {}];
  for (const { month, key } of cells) {
    const h = holdings.get(key);
    const n = h && pricedAt(book, prices, h, month, today);
    if (n === undefined) continue;
    const day = valueDate(book, month);
    const isOpen = localDay(prices.saved) <= day || sharesIn(book, key).some((s) => !isSettled(prices, s.symbol, day));
    const was = fromPrices(book, month, key);
    if (was?.n === n && !!was.open === isOpen) continue;
    const mark = (list: ByMonth<Priced>) => ({ ...list, [month]: { ...list[month], [key]: { n, ...(isOpen ? { open: true as const } : {}) } } });
    priced = mark(priced);
    const isEmpty = worthAt(book, month, key) === null;
    if (isEmpty) before = mark(before);
    (isEmpty ? filled : others).push({ when: month, key, entry: n });
  }
  const all = [...filled, ...others];
  return all.length ? { book: enterWorth({ ...book, priced }, all, today), before: { ...book, priced: before }, filled } : { book, before: book, filled };
}

/** Fills in every value that is due and that you didn't type, empty or see before. */
export function fillIn(book: Book, prices: Prices, today: string): FilledIn {
  const due = lastDue(book, today);
  const lately = addMonths(due, -11);
  const cells: { month: string; key: string }[] = [];
  for (const h of book.holdings.filter((x) => isPriced(book, x))) {
    const typed = Object.keys(book.worth).filter((m) => m <= due && book.worth[m][h.key] !== undefined).sort().at(-1);
    // A rate that hasn't been typed in for a year isn't kept any more, and shares can be in something new.
    const from = typed && typed >= lately ? addMonths(typed, 1) : h.is === 'rate' ? addMonths(due, 1) : due;
    for (const month of monthRange(from, due)) if (!book.priced?.[month]?.[h.key]) cells.push({ month, key: h.key });
    // What was filled in while the day wasn't over gets its last prices.
    for (const month of Object.keys(book.priced ?? {})) if (fromPrices(book, month, h.key)?.open) cells.push({ month, key: h.key });
  }
  return putPrices(book, prices, cells, today);
}

/**
 * The book with these shares. Where that changes what a holding is made of, its last value is worked out again, unless
 * you typed it.
 */
export function changeShares(book: Book, shares: Share[], prices: Prices | null, today: string): Pick<FilledIn, 'book' | 'filled'> {
  const due = lastDue(book, today);
  const madeOf = (b: Book, key: string) => JSON.stringify(sharesIn(b, key).map((s) => [s.symbol, s.units]));
  let next = withShares(book, shares);
  const again = book.holdings.map((h) => h.key).filter((key) => madeOf(book, key) !== madeOf(next, key) && (worthAt(book, due, key) === null || fromPrices(book, due, key)));
  next = enterWorth(next, again.map((key) => ({ when: due, key, entry: null })), today);
  const priced = Object.fromEntries(Object.entries(next.priced?.[due] ?? {}).filter(([key]) => !again.includes(key)));
  if (next.priced) next = { ...next, priced: { ...next.priced, [due]: priced } };
  return prices ? fillIn(next, prices, today) : { book: next, filled: [] };
}

/** An earlier version of the book, which still knows what was filled in since. So that isn't filled in again. */
export function wentBack(earlier: Book, from: Book): Book {
  if (!from.priced) return earlier;
  const months = [...new Set([...Object.keys(from.priced), ...Object.keys(earlier.priced ?? {})])];
  return { ...earlier, priced: Object.fromEntries(months.map((m) => [m, { ...from.priced?.[m], ...earlier.priced?.[m] }])) };
}
