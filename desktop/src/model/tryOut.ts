/**
 * Trying things out with a plan by age. The plan's own formulas work out what comes of it, so there is nothing about it
 * that the sheet wouldn't say too. What was tried isn't in the plan until it is kept.
 */
import type { Book } from './book';
import { columnOf, type PlanByAge, type PlanPlace } from './graphs';
import { inputsIn } from './resets';
import { partsFor } from './sheetCalc';
import { partsOf, type Part } from './sheetFormula';
import { kindOf, placeOf } from './tabEdit';
import { cellIn, sameTyped, sizeOf, type Tab, type TabCell } from './tabs';

const id = (row: number, col: number) => row * 10_000 + col;

/** Every cell of the tab that these ones look at, straight away or through others. */
export function reachOf(tab: Tab, from: { row: number; col: number }[]): Set<number> {
  const { rows, cols } = sizeOf(tab.cells);
  const seen = new Set<number>();
  const left = [...from];
  for (let at = left.pop(); at; at = left.pop()) {
    if (seen.has(id(at.row, at.col))) continue;
    seen.add(id(at.row, at.col));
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

/** Something at the top of the plan that can be another way, such as the age to stop at. */
export interface Knob {
  /** Such as "B8". */
  cell: string;
  row: number;
  col: number;
  name: string;
  /** The way that it would be typed, such as "5%". */
  says: string;
  /** What a click on + adds, when it is a number. */
  step?: number;
  isPercent?: true;
  /** What it can be, when the formulas ask for certain words. */
  options?: string[];
  /** It is about one column of the plan, such as how much dearer food gets in a year. */
  isDetail?: true;
}

/** Steps that people think in: a year, half a percent, or about a twentieth of an amount. */
function stepOf(n: number, isPercent: boolean): number {
  const size = Math.abs(n);
  // A part of something can be there as 0.3 as well.
  if (isPercent || (size > 0 && size < 1)) return size >= 0.2 ? 0.05 : size >= 0.02 ? 0.005 : 0.001;
  if (size <= 120) return Number.isInteger(n) ? 1 : 0.1;
  const ten = 10 ** Math.floor(Math.log10(size / 20));
  const by = size / 20 / ten;
  return ten * (by >= 5 ? 5 : by >= 2 ? 2 : 1);
}

/** The words that formulas compare a cell with, by the cell. */
function wordsAsked(tab: Tab): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>();
  const take = (a: Part, b: Part) => {
    if (a.is !== 'cell' || a.tab !== undefined || b.is !== 'value' || typeof b.v !== 'string' || !b.v) return;
    const key = id(a.row, a.col);
    out.set(key, (out.get(key) ?? new Set()).add(b.v));
  };
  for (const line of tab.cells) {
    for (const c of line) {
      const parts = c?.f === undefined ? null : partsFor(c.f);
      if (!parts) continue;
      for (const p of partsOf(parts)) if (p.is === 'sign' && (p.sign === '=' || p.sign === '<>')) (take(p.a, p.b), take(p.b, p.a));
    }
  }
  return out;
}

/** What there is above the plan that makes a difference to it, from left to right. */
export function knobsIn(tab: Tab, place: PlanPlace, plan: PlanByAge): Knob[] {
  const counts = reachOf(tab, plan.rows.map((row) => ({ row, col: plan.col })));
  // How old someone is now isn't something to try out.
  const given = reachOf(tab, [{ row: plan.rows[0], col: place.age }]);
  const asked = wordsAsked(tab);
  return inputsIn(tab, place, () => null).flatMap(({ cell, name, says }): Knob[] => {
    const { row, col } = placeOf(cell);
    if (row >= place.head || !counts.has(id(row, col)) || given.has(id(row, col))) return [];
    const { v, s } = cellIn(tab, row, col)!;
    const format = tab.looks[s ?? 0]?.format;
    const at = { cell, row, col, name, says };
    if (typeof v === 'string') {
      const words = asked.get(id(row, col));
      if (!words) return [];
      // Yes or no is often only asked for as yes.
      const options = new Set([...words, ...(words.size === 1 && words.has('Y') ? ['N'] : []), v]);
      return options.size > 1 ? [{ ...at, options: [...options] }] : [];
    }
    if (typeof v !== 'number' || kindOf(format) === 'date') return [];
    const isPercent = kindOf(format) === 'percent';
    const heading = cellIn(tab, place.head, col)?.v;
    const isDetail = isPercent && typeof heading === 'string' && heading.trim().replace(/\s+/g, ' ') === name;
    return [{ ...at, step: stepOf(v, isPercent), ...(isPercent ? { isPercent } : {}), ...(isDetail ? { isDetail } : {}) }];
  }).sort((a, b) => a.col - b.col || a.row - b.row);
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
  return col ? plan.rows.slice(1).filter((row) => counts.has(id(row, col))) : [];
}

/** So much more spent in each of these years, or less. */
export const withSpending = (book: Book, name: string, col: number, rows: number[], more: number): Book => (more && col ? withColumn(book, name, col, rows, (x) => `${x}+${inFormula(more)}`) : book);
