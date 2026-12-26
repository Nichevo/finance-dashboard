/** Putting something that you mean to buy in a month of the plan, on top of what is there. */
import type { Book, PlanColumn } from './book';
import { readEntry } from './entry';
import type { Figures } from './figures';
import { fullName, mainOf, moneyIn } from './planColumns';
import { enter, entryAt, type CellEntry } from './planEdit';
import { hiddenColumns } from './planHide';
import { notesOf } from './shape';

/** A column of the plan that a cost can go in. */
export interface CostColumn {
  key: string;
  name: string;
  /** The column beside it that says what a cost is for. */
  notes?: string;
}

const monthsAhead = (f: Figures) => f.months.filter((m) => m > f.over);

/** Those for one-off costs with notes beside them first, and of those the one that says the most about the months ahead. */
export function costColumns(book: Book, f: Figures): CostColumn[] {
  const plan = mainOf(book.plan);
  const [hidden, income] = [hiddenColumns(book, f), moneyIn(plan)];
  const months = monthsAhead(f);
  /** Bank rows add up to a category. The others are typed in by hand, and that is how one-off costs are planned. */
  const rank = ({ notes, isTyped }: { notes?: string; isTyped: boolean }) => (notes ? months.filter((m) => book.words[m]?.[notes]).length + (isTyped ? 1e4 : 1) : 0);
  return plan
    .filter((c) => c.holds !== 'total' && c.holds !== 'words' && !hidden.has(c.key) && !income.has(c.key))
    .map((c) => ({ key: c.key, name: fullName(plan, c), notes: notesOf(plan, c.key)?.key, isTyped: c.holds === 'typed' }))
    .sort((a, b) => rank(b) - rank(a))
    .map(({ isTyped: _, ...column }): CostColumn => column);
}

/** Adds a cost to what a month ahead has, and says what it is for where the plan has notes for that. */
export function putInPlan(book: Book, f: Figures, { key, notes }: CostColumn, month: string, amount: number, what: string): Book {
  const column = book.plan.find((c) => c.key === key)!;
  const has = entryAt(book, column, month, f.over) ?? f.at(month, key);
  const cells: CellEntry[] = [{ when: month, key, entry: has ? (readEntry(`=${has}+${amount}`, (k) => k) ?? amount) : amount }];
  const said = notes && book.words[month]?.[notes]?.trim();
  if (notes) cells.push({ when: month, key: notes, entry: said ? `${said}, ${what}` : what });
  return enter(book, cells);
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where the notes of the months ahead have this in them, and what is planned there. */
export function plannedAs(book: Book, f: Figures, what: string): { month: string; cost: number }[] {
  const is = new RegExp(`(^|[^\\p{L}\\d])${escaped(what.trim())}($|[^\\p{L}\\d])`, 'iu');
  const pairs = book.plan.flatMap((c: PlanColumn) => {
    const notes = c.holds === 'words' || c.detail ? undefined : notesOf(book.plan, c.key);
    return notes ? [[c.key, notes.key]] : [];
  });
  return !what.trim() ? [] : monthsAhead(f).flatMap((month) => pairs.flatMap(([key, notes]) => (is.test(book.words[month]?.[notes] ?? '') ? [{ month, cost: f.at(month, key) ?? 0 }] : [])));
}
