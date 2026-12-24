/** What the tool says about formulas: the numbers behind a figure, what a cell is called, and why something can't be taken. */
import type { Book } from '../model/book';
import { addMonths, monthsApart } from '../model/dates';
import { describeEntry, unknownIn, type Entry } from '../model/entry';
import type { Figures } from '../model/figures';
import type { Names } from '../model/names';
import { inDigits, money } from './format';
import { nameFrom } from './refer';

/** A cell of a column, in a month or a whole year. */
interface Spot {
  when: string;
  key: string;
}

/** A column's figure the way its own table has it. */
function written({ plan, holdings }: Book, key: string, n: number | undefined): string {
  if (n === undefined) return 'nothing';
  const detail = plan.find((c) => c.key === key)?.detail;
  if (detail) return inDigits(n, detail);
  return holdings.find((h) => h.key === key)?.is === 'rate' ? inDigits(n, { digits: 4 }) : money(n);
}

/** How the figure of a month came about, with the numbers that it looks at: "512 × $0.2950". */
export const cameFrom = (book: Book, f: Figures, { when, key }: Spot, e: Entry) => describeEntry(e, (back, of) => written(book, of ?? key, f.at(addMonths(when, -back), of ?? key)));

/** What a cell is called in a formula in `from`. Null when that can't look at it. */
export function calledIn(from: Spot, to: Spot, { nameOf, keyOf }: Names): string | null {
  const isOwn = from.key === to.key;
  // Months look at months, and years at years.
  if (from.when.length !== to.when.length || (!isOwn && keyOf(nameOf(to.key)) !== to.key)) return null;
  return nameFrom(monthsApart(to.when, from.when), isOwn ? null : nameOf(to.key));
}

/** Why something can't be read. `help` says what can be typed there. */
export function whyNot(text: string, { keyOf }: Names, help: string): string {
  const name = unknownIn(text, keyOf);
  return name ? `There is no column called “${name}”. Click on one of its cells to put its name in.` : help;
}
