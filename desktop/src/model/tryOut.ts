/**
 * Trying things out with a plan by age. The plan's own formulas work out what comes of it, so there is nothing about it
 * that the sheet wouldn't say too. What was tried isn't in the plan until it is kept.
 */
import type { Book } from './book';
import { columnOf, type PlanByAge, type PlanPlace } from './graphs';
import { cellId } from './resets';
import { partsFor } from './sheetCalc';
import { partsOf } from './sheetFormula';
import { cellIn, sameTyped, sizeOf, type Tab, type TabCell } from './tabs';

/** Every cell of the tab that these ones look at, straight away or through others. */
export function reachOf(tab: Tab, from: { row: number; col: number }[]): Set<number> {
  const { rows, cols } = sizeOf(tab.cells);
  const seen = new Set<number>();
  const left = [...from];
  for (let at = left.pop(); at; at = left.pop()) {
    if (seen.has(cellId(at.row, at.col))) continue;
    seen.add(cellId(at.row, at.col));
    const f = cellIn(tab, at.row, at.col)?.f;
    const parts = f === undefined ? null : partsFor(f);
    if (!parts) continue;
    for (const p of partsOf(parts)) {
      if ((p.is !== 'cell' && p.is !== 'range') || (p.tab !== undefined && p.tab.toLowerCase() !== tab.name.toLowerCase())) continue;
      if (p.is === 'cell') left.push({ row: p.row, col: p.col });
      else for (let row = p.top; row <= Math.min(p.bottom, rows); row++) for (let col = p.left; col <= Math.min(p.right, cols); col++) left.push({ row, col });
    }
  }
  return seen;
}

/** How many cells have something else in them. */
export function differencesIn(was: Tab, now: Tab): number {
  const [a, b] = [sizeOf(was.cells), sizeOf(now.cells)];
  let n = 0;
  for (let row = 1; row <= Math.max(a.rows, b.rows); row++) for (let col = 1; col <= Math.max(a.cols, b.cols); col++) if (!sameTyped(cellIn(was, row, col), cellIn(now, row, col))) n++;
  return n;
}

/** The number in a formula that adds to or takes from what a cell comes to. */
export const inFormula = (n: number) => (n < 0 ? `(${n})` : String(n));

/** The plan with other formulas in one of its columns. They get what the cell comes to as `x`. Null leaves it as it is. */
export function withColumn(book: Book, name: string, col: number, rows: number[], how: (x: string, i: number) => string | null): Book {
  const at = new Map(rows.map((row, i) => [row, i]));
  const cells = (tab: Tab): Tab['cells'] => tab.cells.map((line, r) => {
    const i = at.get(r + 1);
    const cell: TabCell | undefined = line[col - 1];
    const f = i === undefined ? null : how(cell?.f !== undefined ? `(${cell.f})` : typeof cell?.v === 'number' ? inFormula(cell.v) : '0', i);
    if (f === null) return line;
    const next = Array.from(line);
    next[col - 1] = { f, ...(cell?.s !== undefined ? { s: cell.s } : {}) };
    return next;
  });
  return { ...book, tabs: book.tabs.map((t) => (t.name === name ? { ...t, cells: cells(t) } : t)) };
}

/** The column with what is spent in each year, or 0. `headers` are those of the app's settings. */
export const spendingIn = (tab: Tab, place: PlanPlace, headers: Record<string, string>) => columnOf(tab, place.head, headers.expenses ?? 'expenses');

/** The years ahead in which what is spent makes a difference to the plan. Until then it can come from forecasts. */
export function spendingRows(tab: Tab, plan: PlanByAge, col: number): number[] {
  const counts = reachOf(tab, plan.rows.map((row) => ({ row, col: plan.col })));
  return col ? plan.rows.slice(1).filter((row) => counts.has(cellId(row, col))) : [];
}

/** So much more spent in each of these years, or less. */
export const withSpending = (book: Book, name: string, col: number, rows: number[], more: number): Book => (more && col ? withColumn(book, name, col, rows, (x) => `${x}+${inFormula(more)}`) : book);
