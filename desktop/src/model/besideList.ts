/** Where the list of what you bought ends, and the table beside it that says what was done to keep those things going. */
import { newLines } from './rowSteps';
import { cellIn, sizeOf, type Tab } from './tabs';
import type { Things } from './things';

export type JobField = 'id' | 'item' | 'what' | 'day' | 'cost' | 'by' | 'every';

/** What the headings can be called. A heading goes to the first of these that it fits, and that has none yet. */
const FITS: [JobField, RegExp][] = [
  ['id', /\bid$|id$/i],
  ['every', /every|again|interval|how often/i],
  ['cost', /spen[dt]|cost|paid|price|amount/i],
  ['day', /date|\bday\b|\bwhen\b|\bdone on\b|^done$/i],
  ['by', /company|\bwho\b|\bby\b|shop|store/i],
  ['what', /comment|\bwhat\b|\bwork\b|\bjob\b|note/i],
  ['item', /item|thing|\bname\b/i],
];
export interface TableBeside {
  /** The row with the headings, and the columns of the table, from 1. */
  head: number;
  first: number;
  last: number;
  columns: Partial<Record<JobField, number>>;
}

const headingAt = (tab: Tab, row: number, col: number) => String(cellIn(tab, row, col)?.v ?? '').trim();
/** What the list calls a column. */
export const nameAt = (tab: Tab, { head }: Things, col: number) => headingAt(tab, head, col);

/** Its headings are on the row of the list's own, or on the one above or below it. It starts with the thing, or with a number for it. */
export function tableBeside(tab: Tab, { head, columns: its }: Things): TableBeside | null {
  const width = sizeOf(tab.cells).cols;
  const fresh = newLines(tab.steps, true);
  const from = Math.max(...Object.values(its)) + 1;
  const fits = (field: JobField, name: string) => FITS.find(([, f]) => f.test(name))?.[0] === field;
  for (const row of [head, head - 1, head + 1]) {
    for (let item = from; item <= width; item++) {
      if (!fits('item', headingAt(tab, row, item))) continue;
      const isNumbered = item > from && fits('id', headingAt(tab, row, item - 1));
      const columns: TableBeside['columns'] = isNumbered ? { id: item - 1, item } : { item };
      let last = item;
      for (let col = item + 1, name; (name = headingAt(tab, row, col)) || fresh.has(col); col++) {
        // One that was put in just now has no name yet.
        if (!name) continue;
        const field = FITS.find(([f, fit]) => !columns[f] && fit.test(name))?.[0];
        if (field) columns[field] = col;
        last = col;
      }
      if (columns.day && columns.cost) return { head: row, first: isNumbered ? item - 1 : item, last, columns };
    }
  }
  return null;
}

/** The first column of the list and the last one. Past a column without a heading is something else, and so is the table beside it. */
export function widthOfList(tab: Tab, things: Things): [first: number, last: number] {
  const has = Object.values(things.columns);
  const end = (tableBeside(tab, things)?.first ?? Infinity) - 1;
  let [first, last] = [Math.min(...has), Math.max(...has)];
  while (nameAt(tab, things, first - 1)) first--;
  while (last < end && nameAt(tab, things, last + 1)) last++;
  return [first, last];
}
