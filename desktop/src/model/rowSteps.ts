/** Rows that are put into a tab or taken out of it, one step after the other, and what that does to a formula. So does moving cells. */
import { colLetters, colNumber } from './xlsx';

/** One of those steps. */
export interface RowStep {
  /** The first of the rows, by its number at that moment. */
  at: number;
  n: number;
  /** They were taken out. */
  isOut?: true;
  /** What the first of the rows that were taken out had in it, to find it in Google. */
  had?: string;
}

const count = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

/** Where a row is after a step. Null when it was taken out. */
export function rowAfter(row: number, { at, n, isOut }: RowStep): number | null {
  if (row < at) return row;
  if (!isOut) return row + n;
  return row < at + n ? null : row - n;
}

/** Where a range is after a step. It gets shorter when rows at one of its ends are taken out. Null when nothing is left of it. */
export function rangeAfter(top: number, bottom: number, step: RowStep): [number, number] | null {
  const [a, b] = [rowAfter(top, step) ?? step.at, rowAfter(bottom, step) ?? step.at - 1];
  return a <= b ? [a, b] : null;
}

/** Text in quotes, or a cell, a range or whole rows, with the tab that they are in when it says so. */
const PLACES = /"[^"]*"|((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(?<![\w.$])(?:(\$?[A-Za-z]{1,3}\$?)(\d{1,7})(?::(?:(\$?[A-Za-z]{1,3}\$?)(\d{1,7})|(\$?[A-Za-z]{1,3})))?|(\$?)(\d{1,7}):(\$?)(\d{1,7}))(?![\w(.!$])|'(?:[^']|'')*'/g;

/** What a formula says of a place: the letters of its first and last column, with their "$", and the numbers of its rows. */
interface Place {
  /** Empty for whole rows. */
  col: string;
  row: number;
  toCol?: string;
  /** Not there for a cell. Without a last row, a range goes on to the end of the tab. */
  toRow?: number;
}

/** Writes the places of a formula that are in this tab again. `isIn` when the formula itself is in that tab. */
function rewrite(f: string, tab: string, isIn: boolean, how: (p: Place) => string): string {
  const name = tab.toLowerCase();
  if (!isIn && !f.toLowerCase().includes(name.replace(/'/g, "''"))) return f;
  return f.replace(PLACES, (all, before: string | undefined, col?: string, row?: string, toCol?: string, toRow?: string, open?: string, a?: string, top?: string, b?: string, bottom?: string) => {
    const [from, to] = [row ?? top, toRow ?? bottom];
    if (from === undefined) return all;
    const its = before?.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase();
    if (its === undefined ? !isIn : its !== name) return all;
    const next = how({ col: col ?? a!, row: Number(from), toCol: toCol ?? open ?? b, ...(to === undefined ? {} : { toRow: Number(to) }) });
    return next === '#REF!' ? next : `${before ?? ''}${next}`;
  });
}

/** A formula after a step in this tab. */
export const formulaAfter = (f: string, tab: string, step: RowStep, isIn: boolean): string =>
  rewrite(f, tab, isIn, ({ col, row, toCol, toRow }) => {
    const first = rowAfter(row, step);
    if (toCol === undefined) return first === null ? '#REF!' : `${col}${first}`;
    // Without a last row there is always something left of it.
    if (toRow === undefined) return `${col}${first ?? step.at}:${toCol}`;
    const next = rangeAfter(Math.min(row, toRow), Math.max(row, toRow), step);
    if (!next) return '#REF!';
    if (row > toRow) next.reverse();
    return `${col}${next[0]}:${toCol}${next[1]}`;
  });

/** Cells that were moved, by the numbers of the rows and columns that they were in, with those that they are in now. */
export interface Move {
  rows: Map<number, number>;
  cols: Map<number, number>;
}

/** A formula once cells of this tab were moved. It goes on looking at them, unless they are only a part of a range. */
export const formulaMoved = (f: string, tab: string, { rows, cols }: Move, isIn: boolean): string =>
  rewrite(f, tab, isIn, ({ col, row, toCol, toRow }) => {
    const corner = (c: string, r: number | undefined) => {
      const [now, line] = [cols.get(colNumber(c.replace(/\$/g, ''))), rows.get(r ?? 0)];
      return now === undefined || line === undefined ? undefined : `${c.replace(/[A-Za-z]+/, colLetters(now))}${line}`;
    };
    const [from, to] = [corner(col, row), toCol === undefined ? '' : corner(toCol, toRow)];
    if (from !== undefined && to !== undefined) return to ? `${from}:${to}` : from;
    return `${col}${row}${toCol === undefined ? '' : `:${toCol}${toRow ?? ''}`}`;
  });

const putIn = (steps: RowStep[]) => steps.reduce((n, s) => n + (s.isOut ? 0 : s.n), 0);

/** These steps and one more. Rows that are put in and taken out again are no step at all, also when others were put in since. */
export function addStep(steps: RowStep[], step: RowStep): RowStep[] {
  const last = steps.at(-1);
  if (!last) return [step];
  const rest = steps.slice(0, -1);
  const [end, lastEnd] = [step.at + step.n, last.at + last.n];
  if (!step.isOut) return !last.isOut && step.at >= last.at && step.at <= lastEnd ? [...rest, { ...last, n: last.n + step.n }] : [...steps, step];
  if (last.isOut) return step.at <= last.at && end >= last.at ? [...rest, { ...(step.at < last.at ? step : last), at: step.at, n: last.n + step.n }] : [...steps, step];
  const both = Math.min(end, lastEnd) - Math.max(step.at, last.at);
  if (both > 0) return [...rest, ...(both < last.n ? [{ ...last, n: last.n - both }] : []), ...(both < step.n ? [{ ...step, n: step.n - both }] : [])];
  // It can be about nothing but rows that were put in before the last ones.
  const isBelow = step.at >= lastEnd;
  const earlier = addStep(rest, isBelow ? { ...step, at: step.at - last.n } : step);
  return putIn(earlier) === putIn(rest) - step.n ? [...earlier, isBelow ? last : { ...last, at: last.at - step.n }] : [...steps, step];
}

/** The rows that these steps put in, by their numbers after them. */
export function newRows(steps: RowStep[] = []): Set<number> {
  let rows: number[] = [];
  for (const s of steps) rows = [...rows.flatMap((r) => rowAfter(r, s) ?? []), ...(s.isOut ? [] : count(s.at, s.n))];
  return new Set(rows);
}
