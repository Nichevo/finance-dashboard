/** What the cells of a column say that comes from another table: the figure itself, and how it came about over there. */
import { isBorrowed, type Borrowed } from '../model/borrowed';
import type { Book } from '../model/book';
import type { Figures } from '../model/figures';
import type { TableRow } from '../model/planTable';
import { detailSays } from './detailWords';
import { inDigits, money, percent } from './format';
import type { GridText } from './Grid';
import { figureText, holdingSays, timeText, type Said } from './holdingWords';

/** A figure as a table shows it, or with its cents. Nothing at all stays blank. */
export function borrowedText({ as }: Pick<Borrowed, 'as'>, n: number | undefined, withCents = false): string {
  if (n === undefined || (as === 'money' && Math.abs(n) < 0.005 && !withCents)) return '';
  return typeof as === 'string' ? figureText({ n, as }, withCents) : inDigits(n, as);
}

/** The same as a cell. What a total is below zero is red, as everywhere. */
export const borrowedCell = (b: Borrowed, n: number | undefined): GridText => ({ text: borrowedText(b, n), ...(b.total && n !== undefined && n < (b.as === 'percent' ? -0.0005 : -0.5) ? { className: 'minus' } : {}) });

/** The same for another program. */
export function borrowedCopy({ as }: Pick<Borrowed, 'as'>, n: number | undefined): string {
  if (n === undefined) return '';
  if (as === 'percent' || (typeof as !== 'string' && as.sign === '%')) return `${Number((n * 100).toFixed(4))}%`;
  return String(Number(n.toFixed(as === 'money' ? 2 : 6)));
}

/** What a cell means. A budget has nothing to say about another table. */
export function borrowedSays(book: Book, f: Figures, row: { is: string; when: string }, { its, at, as }: Borrowed): Said & { where?: string } {
  if (row.is !== 'month' && row.is !== 'year') return { figure: '', says: '', more: '' };
  // What counts as a forecast can be different there: values are typed in before the month is over.
  const over = its.is === 'holding' ? its.w.last : f.over;
  const there: TableRow = row.is === 'month' ? { is: 'month', when: row.when, ahead: row.when > over } : { is: 'year', when: row.when };
  if (its.is === 'holding') return { ...holdingSays(book, its.w, f, there, its.column), where: timeText(book, its.w, there) };
  if (its.is === 'detail' || !its.column.measure) return { figure: '', more: '', ...detailSays(book, f, there, its.column) };
  const n = at(there);
  return { figure: n === undefined ? '' : as === 'percent' ? percent(n) : money(n), says: 'Worked out in Planning', more: '' };
}

/** What is kept in view after choosing these from other tables: what is there stays in its place, and new ones come behind it. */
export function withBorrowed(kept: string[], chosen: string[]): string[] {
  const stays = kept.filter((k) => !isBorrowed(k) || chosen.includes(k));
  return [...stays, ...chosen.filter((k) => !stays.includes(k))];
}

export interface Lent {
  block: string;
  /** What each is about, with the figures there are of it. */
  ones: { about: string; figures: Borrowed[] }[];
}

/** The columns of a table in its blocks, as far as their names have this text in them. */
export function lentIn(columns: Borrowed[], text: string): Lent[] {
  const wanted = text.trim().toLowerCase().split(/\s+/);
  const blocks: Lent[] = [];
  for (const b of columns) {
    const name = `${b.name} ${b.block}`.toLowerCase();
    if (!wanted.every((w) => name.includes(w))) continue;
    let block = blocks.at(-1);
    if (block?.block !== b.block) blocks.push((block = { block: b.block, ones: [] }));
    const one = block.ones.at(-1);
    if (one?.about === b.about) one.figures.push(b);
    else block.ones.push({ about: b.about, figures: [b] });
  }
  return blocks;
}
