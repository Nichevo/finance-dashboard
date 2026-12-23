/** Checks the tool against the Google sheet: every planning total that adds up bank rows, next to the tool's own figure. */
import { rowMonth, spent, type Book, type Txn } from './book';
import type { GoogleCopy, SheetTotal } from './googleCopy';
import { addUp, bankTotal, figure } from './totals';
import { catKey } from './text';

export interface Difference {
  /** The planning cell, such as "EG201". */
  cell: string;
  name: string;
  month: string;
  /** Null when the cell is empty. */
  google: number | null;
  tool: number;
  /** Google rows counted twice, when they are the whole difference. */
  doubledRows?: number[];
  /** Set when the whole difference is money paid by card, which the sheet counts as money in. */
  paidByCard?: boolean;
}

export interface MonthCheck {
  month: string;
  checked: number;
  differences: Difference[];
}

export interface Comparison {
  /** Newest month first. */
  months: MonthCheck[];
  /** Cells with a formula the tool can't follow, so they weren't compared. */
  unread: string[];
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** The rows Google counts a second time, by category and month. */
function doubledRows(copy: GoogleCopy, book: Book): Map<string, Txn[]> {
  const byId = new Map(book.rows.map((r) => [r.id, r]));
  const out = new Map<string, Txn[]>();
  for (const d of copy.doubles) {
    const r = byId.get(d.id);
    if (!r?.category) continue;
    const k = `${catKey(r.category)}|${rowMonth(r)}`;
    out.set(k, [...(out.get(k) ?? []), { ...r, sheetRow: d.row }]);
  }
  return out;
}

export function compareWithGoogle(book: Book, copy: GoogleCopy): Comparison {
  const totals = addUp(book.rows);
  const doubled = doubledRows(copy, book);
  const columns = new Map(book.plan.map((c) => [catKey(c.name), c]));
  const months = new Map<string, MonthCheck>();
  const why = (t: SheetTotal, tool: number, income: boolean): Partial<Difference> => {
    if (t.value === null) return {};
    const twice = doubled.get(`${catKey(t.name)}|${t.month}`) ?? [];
    const more = twice.reduce((n, r) => n + spent(r), 0) * (income ? -1 : 1);
    if (twice.length && same(t.value - more, tool)) return { doubledRows: twice.map((r) => r.sheetRow!) };
    const paid = bankTotal(totals, t.name, t.month, 'card');
    return income && paid && same(t.value - 2 * paid, tool) ? { paidByCard: true } : {};
  };
  for (const t of copy.totals) {
    const column = columns.get(catKey(t.name))!;
    const tool = figure(book, totals, column, t.month);
    let check = months.get(t.month);
    if (!check) months.set(t.month, (check = { month: t.month, checked: 0, differences: [] }));
    check.checked++;
    if (!same(tool, t.value ?? 0)) check.differences.push({ cell: t.cell, name: t.name, month: t.month, google: t.value, tool, ...why(t, tool, column.income) });
  }
  return { months: [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)), unread: copy.unread };
}
