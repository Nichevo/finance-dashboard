/** What the cells of the breakdowns say: the figure itself, and in words what it is and how it came about. */
import type { Book, Detail } from '../model/book';
import { monthLabel } from '../model/dates';
import { detailAt, type DetailColumn } from '../model/detailTable';
import type { Figures } from '../model/figures';
import { entryAt } from '../model/planEdit';
import type { TableRow } from '../model/planTable';
import { dollars, inDigits, money, plural } from './format';
import { cameFrom } from './formulaWords';

/** What a whole year of a column has. */
export const YEAR: Record<Detail['year'], string> = { sum: 'Everything added up', average: 'The average of its months', last: 'The last one' };

/** A figure as the table shows it. The plan's own ones are in whole dollars there. */
export const detailText = (n: number | undefined, { detail }: Pick<DetailColumn, 'detail'>) => (n === undefined ? '' : detail ? inDigits(n, detail) : dollars(n));

interface Said {
  figure?: string;
  says: string;
}

const small = (text: string) => text[0].toLowerCase() + text.slice(1);

/** How the figure of a month came about. */
function inMonth(book: Book, f: Figures, when: string, c: DetailColumn, n: number | undefined): string {
  const plan = book.plan.find((x) => x.key === c.key)!;
  const isAhead = when > f.over;
  const e = entryAt(book, plan, when, f.over);
  if (e !== null) return cameFrom(book, f, { when, key: c.key }, e);
  if (c.detail) return n === undefined ? 'Nothing typed in' : 'Worked out in your Google sheet';
  if (plan.holds === 'total') return 'What is in it, added up';
  return !isAhead ? 'From your bank rows' : n === undefined ? 'No forecast' : 'Worked out in your Google sheet';
}

export function detailSays(book: Book, f: Figures, row: TableRow, c: DetailColumn): Said {
  if (row.is === 'now') return { says: '' };
  if (c.words) return { says: row.is === 'month' ? 'Your note' : '' };
  const n = detailAt(f, row, c);
  const figure = n === undefined ? {} : { figure: c.detail ? inDigits(n, c.detail) : money(n) };
  if (row.is === 'month') {
    const says = inMonth(book, f, row.when, c, n);
    return { ...figure, says: c.detail ? says : `In Planning: ${small(says)}` };
  }
  const months = f.months.filter((m) => m.startsWith(row.when) && f.at(m, c.key) !== undefined);
  if (!months.length) return { says: 'Nothing in it' };
  const year = c.detail?.year ?? 'sum';
  const over = months.filter((m) => m <= f.over).length;
  const some = !over ? plural(months.length, 'forecast') : over === months.length ? plural(over, 'month') : `${plural(over, 'month')} and ${plural(months.length - over, 'forecast')}`;
  return { ...figure, says: `${YEAR[year]}: ${year === 'last' ? monthLabel(months[months.length - 1]) : some}` };
}
