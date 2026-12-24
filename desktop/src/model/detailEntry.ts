/** Typing into the columns that say more about others: what a text means there, and how well one from another sheet fits. */
import type { Detail } from './book';
import type { DetailColumn } from './detailTable';
import { readEntry, writeEntry, type Entry } from './entry';
import type { Figures } from './figures';
import { readGrowth, writeGrowth } from './holdingEdit';
import type { Names } from './names';
import { toAmount } from './text';

/** What was typed. In a column of percentages 3.5 is 3.5%. Null when it is blank, undefined when it can't be read. */
export function readDetail(text: string, { sign }: Detail, names: Names): Entry | null | undefined {
  const rate = sign === '%' ? readGrowth(text) : undefined;
  return rate === undefined ? readEntry(text, names.keyOf) : rate;
}

/** What it looks like in the box where it is typed. */
export const writeDetail = (e: Entry | null | undefined, { sign }: Detail, names: Names): string => (sign === '%' && typeof e === 'number' ? writeGrowth(e) : writeEntry(e, names.nameOf));

/** It can't go there. */
const NEVER = 10;
const isNumber = (text: string) => toAmount(text.replace(/%$/, '')) !== null;

/**
 * How badly a text from another sheet fits in a column: words where there are numbers, or a number that is nothing like
 * what the column had last.
 */
export function misfit(f: Figures, { key, words, detail }: DetailColumn, month: string, text: string, names: Names): number {
  if (!text.trim()) return 0;
  if (words) return isNumber(text) ? NEVER : 0;
  const e = detail ? readDetail(text, detail, names) : toAmount(text);
  if (typeof e !== 'number') return NEVER;
  const last = f.months.findLast((m) => m < month && (f.at(m, key) ?? 0) !== 0);
  const had = last === undefined ? 0 : f.at(last, key)!;
  return e && had && Math.sign(e) === Math.sign(had) ? Math.min(3, Math.abs(Math.log(e / had))) : 1;
}
