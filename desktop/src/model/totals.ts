/** Adds up the bank rows by category and month, in one pass. */
import { bankColumns, rowMonth, spent, type Book, type PlanColumn, type Txn } from './book';
import type { Entry } from './entry';
import type { Kind } from './statements';
import { catKey } from './text';

export interface Total {
  card: number;
  account: number;
  wise: number;
  rows: number;
}

export type Totals = Map<string, Total>;

const key = (category: string, month: string) => `${catKey(category)}|${month}`;

/** The amounts as the statements have them. Rows still to decide, or not counted, are left out. */
export function addUp(rows: Txn[]): Totals {
  const out: Totals = new Map();
  for (const r of rows) {
    if (!r.category) continue;
    const k = key(r.category, rowMonth(r));
    let t = out.get(k);
    if (!t) out.set(k, (t = { card: 0, account: 0, wise: 0, rows: 0 }));
    t[r.kind] += r.kind === 'wise' ? (r.nzd ?? 0) : r.amount;
    t.rows++;
  }
  return out;
}

export const bankTotal = (totals: Totals, category: string, month: string, kind: Kind) => totals.get(key(category, month))?.[kind] ?? 0;

/** What a category's bank rows come to in a month: money out, or money in for an income column. */
export function total(totals: Totals, column: PlanColumn, month: string): number {
  const t = totals.get(`${column.key}|${month}`);
  if (!t) return 0;
  const out = t.card - t.account - t.wise;
  return column.income && out ? -out : out;
}

/**
 * What the planning tab adds to a category's bank rows in a month. In months that are over here and not yet in the
 * sheet, what it does there in its last one goes on, when that looks at other columns.
 */
export function besides(book: Book, month: string, key: string): Entry {
  const own = book.extra[month]?.[key];
  const over = book.google?.plan?.over;
  if (own !== undefined || !over || month <= over) return own ?? 0;
  const last = book.extra[over]?.[key];
  return typeof last === 'string' ? last : 0;
}

export const rowCount = (totals: Totals, column: { key: string }, month: string) => totals.get(`${column.key}|${month}`)?.rows ?? 0;

/** Categories in use that the planning tab has no column for, so its totals leave them out. */
export function unplanned(book: Book, months: string[]): { name: string; spent: number; rows: number }[] {
  const planned = new Set(bankColumns(book).map((c) => c.key));
  const out = new Map<string, { name: string; spent: number; rows: number }>();
  for (const r of book.rows) {
    if (!r.category || planned.has(catKey(r.category)) || !months.includes(rowMonth(r))) continue;
    const had = out.get(catKey(r.category)) ?? { name: r.category, spent: 0, rows: 0 };
    had.spent += spent(r);
    had.rows++;
    out.set(catKey(r.category), had);
  }
  return [...out.values()].sort((a, b) => b.rows - a.rows);
}
