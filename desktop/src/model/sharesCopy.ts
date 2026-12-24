/** The shares in the spreadsheet copy: how many there are of each, and what they are worth with the last prices. */
import type { Book } from './book';
import { NOTE } from './copyParts';
import { dateLabel } from './dates';
import type { OutCell, OutTab } from './makeXlsx';
import { localDay, quoteOn, type Prices } from './prices';

export const SHARES = 'Shares';

/** Undefined when nothing here is made of shares. */
export function sharesTab(book: Book, prices: Prices | null): OutTab | undefined {
  const { shares = [] } = book;
  if (!shares.length) return undefined;
  const day = prices ? localDay(prices.saved) : '';
  const nameOf = (key: string) => book.holdings.find((h) => h.key === key)?.name ?? key;
  const lines = shares.map((s, i) => {
    const row = i + 2;
    const quote = prices ? quoteOn(prices, s.symbol, day) : undefined;
    const worth = quote ? (s.units * quote.price) / quote.rate : undefined;
    const cells: (OutCell | undefined)[] = [{ v: nameOf(s.in) }, { v: s.name }, { v: s.symbol }, { v: s.units, look: 'typed', format: 'General' }];
    if (quote) cells.push({ v: quote.price, format: '0.00##' }, { v: quote.code }, { v: quote.rate, look: 'rate' }, { v: worth, f: `D${row}*E${row}/G${row}`, look: 'total' });
    return { in: s.in, worth, cells };
  });
  const last = lines.length + 1;
  const totals = [...new Set(shares.map((s) => s.in))].map((key, i): (OutCell | undefined)[] => {
    const v = lines.reduce((n, l) => (l.in === key ? n + (l.worth ?? 0) : n), 0);
    const gap = Array.from({ length: 6 }, () => undefined);
    return [{ v: nameOf(key), look: 'head' }, ...gap, { v, f: `SUMIF(A$2:A$${last},A${last + 2 + i},H$2:H$${last})`, look: 'sum' }];
  });
  const heads = ['In', 'Name', 'Symbol', 'Units', day ? `Price on ${dateLabel(day)}` : 'Price', 'Currency', 'One NZ$ buys', 'Worth (NZ$)'];
  return {
    name: SHARES,
    widths: [24, 36, 12, 12, 14, 10, 14, 14],
    freeze: { rows: 1, columns: 0 },
    rows: [heads.map((v): OutCell => ({ v, look: 'head', fill: NOTE })), ...lines.map((l) => l.cells), [], ...totals],
  };
}
