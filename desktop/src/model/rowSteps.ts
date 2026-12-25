/** Rows and columns that are put into a tab or taken out of it, one step after the other, and what that does to a formula. So does moving cells. */
import { colLetters, colNumber } from './xlsx';

/** One of those steps. A line is a row or a column. */
export interface LineStep {
  /** The first of the lines, by its number at that moment. */
  at: number;
  n: number;
  /** They are columns, and not rows. */
  cols?: true;
  /** They were taken out. */
  isOut?: true;
  /** What the first of the lines that were taken out had in it, to find it in Google. */
  had?: string;
}

const count = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

/** Where a line is after a step in lines of its kind. Null when it was taken out. */
export function lineAfter(line: number, { at, n, isOut }: LineStep): number | null {
  if (line < at) return line;
  if (!isOut) return line + n;
  return line < at + n ? null : line - n;
}

/** Where a range is after a step. It gets shorter when lines at one of its ends are taken out. Null when nothing is left of it. */
export function rangeAfter(first: number, last: number, step: LineStep): [number, number] | null {
  const [a, b] = [lineAfter(first, step) ?? step.at, lineAfter(last, step) ?? step.at - 1];
  return a <= b ? [a, b] : null;
}

const [CELL, COL, ROW] = ['\\$?[A-Za-z]{1,3}\\$?\\d{1,7}', '\\$?[A-Za-z]{1,3}', '\\$?\\d{1,7}'];
/** Text in quotes, or a cell, a range or whole rows or columns, with the tab that they are in when it says so. */
const PLACES = new RegExp(`"[^"]*"|((?:'(?:[^']|'')+'|[A-Za-z_][\\w.]*)!)?(?<![\\w.$])(${CELL}(?::(?:${CELL}|${COL}|${ROW}))?|${COL}:(?:${CELL}|${COL})|${ROW}:(?:${CELL}|${ROW}))(?![\\w(.!$])|'(?:[^']|'')*'`, 'g');

/** One end of a place: "$B$4", "B" where it has every row, or "4" where it has every column. */
interface Corner {
  col?: number;
  row?: number;
  /** The way that it is written, in parts: a "$", the letters, and another "$". */
  as: [string, string, string];
}

function cornerOf(text: string): Corner {
  const [, fixed, letters, alsoFixed, digits] = text.match(/^(\$?)([A-Za-z]*)(\$?)(\d*)$/)!;
  return { as: [fixed, letters, alsoFixed], ...(letters ? { col: colNumber(letters.toUpperCase()) } : {}), ...(digits ? { row: Number(digits) } : {}) };
}

function written({ col, row, as: [fixed, letters, alsoFixed] }: Corner): string {
  const same = col === undefined || colNumber(letters.toUpperCase()) === col;
  return `${fixed}${same ? letters : colLetters(col)}${alsoFixed}${row ?? ''}`;
}

/** Writes the places of a formula that are in this tab again. `isIn` when the formula itself is in that tab. Null is a place that isn't there any more. */
function rewrite(f: string, tab: string, isIn: boolean, how: (ends: Corner[]) => Corner[] | null): string {
  const name = tab.toLowerCase();
  if (!isIn && !f.toLowerCase().includes(name.replace(/'/g, "''"))) return f;
  return f.replace(PLACES, (all, before: string | undefined, place?: string) => {
    if (place === undefined) return all;
    const its = before?.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase();
    if (its === undefined ? !isIn : its !== name) return all;
    const next = how(place.split(':').map(cornerOf));
    return next ? `${before ?? ''}${next.map(written).join(':')}` : '#REF!';
  });
}

/** A formula after a step in this tab. */
export function formulaAfter(f: string, tab: string, step: LineStep, isIn: boolean): string {
  const way = step.cols ? 'col' : 'row';
  return rewrite(f, tab, isIn, (ends) => {
    const [a, b] = ends.map((e) => e[way]);
    if (ends.length === 1) {
      const next = lineAfter(a!, step);
      return next === null ? null : [{ ...ends[0], [way]: next }];
    }
    // Without a last line there is always something left of it.
    if (a === undefined || b === undefined) return ends.map((e) => (e[way] === undefined ? e : { ...e, [way]: lineAfter(e[way], step) ?? step.at }));
    const next = rangeAfter(Math.min(a, b), Math.max(a, b), step);
    if (!next) return null;
    if (a > b) next.reverse();
    return ends.map((e, i) => ({ ...e, [way]: next[i] }));
  });
}

/** Cells that were moved, by the numbers of the rows and columns that they were in, with those that they are in now. */
export interface Move {
  rows: Map<number, number>;
  cols: Map<number, number>;
}

/** A formula once cells of this tab were moved. It goes on looking at them, unless they are only a part of a range. */
export const formulaMoved = (f: string, tab: string, { rows, cols }: Move, isIn: boolean): string =>
  rewrite(f, tab, isIn, (ends) => {
    const now = ends.map((e) => ({ ...e, col: cols.get(e.col ?? 0), row: rows.get(e.row ?? 0) }));
    return now.every((e) => e.col !== undefined && e.row !== undefined) ? now : ends;
  });

const putIn = (steps: LineStep[]) => steps.reduce((n, s) => n + (s.isOut ? 0 : s.n), 0);

/** The same for steps that are all in rows, or all in columns. */
function addTo(steps: LineStep[], step: LineStep): LineStep[] {
  const last = steps.at(-1);
  if (!last) return [step];
  const rest = steps.slice(0, -1);
  const [end, lastEnd] = [step.at + step.n, last.at + last.n];
  if (!step.isOut) return !last.isOut && step.at >= last.at && step.at <= lastEnd ? [...rest, { ...last, n: last.n + step.n }] : [...steps, step];
  if (last.isOut) return step.at <= last.at && end >= last.at ? [...rest, { ...(step.at < last.at ? step : last), at: step.at, n: last.n + step.n }] : [...steps, step];
  const both = Math.min(end, lastEnd) - Math.max(step.at, last.at);
  if (both > 0) return [...rest, ...(both < last.n ? [{ ...last, n: last.n - both }] : []), ...(both < step.n ? [{ ...step, n: step.n - both }] : [])];
  // It can be about nothing but lines that were put in before the last ones.
  const isBelow = step.at >= lastEnd;
  const earlier = addTo(rest, isBelow ? { ...step, at: step.at - last.n } : step);
  return putIn(earlier) === putIn(rest) - step.n ? [...earlier, isBelow ? last : { ...last, at: last.at - step.n }] : [...steps, step];
}

/** The steps in rows, or those in columns. */
export const stepsOf = (steps: LineStep[] = [], cols = false) => steps.filter((s) => !!s.cols === cols);

/**
 * These steps and one more. Lines that are put in and taken out again are no step at all, also when others were put in
 * since. Rows and columns don't get in each other's way, so the steps in rows all come first.
 */
export const addStep = (steps: LineStep[], step: LineStep): LineStep[] =>
  step.cols ? [...stepsOf(steps), ...addTo(stepsOf(steps, true), step)] : [...addTo(stepsOf(steps), step), ...stepsOf(steps, true)];

/** The rows or columns that these steps put in, by their numbers after them. */
export function newLines(steps: LineStep[] = [], cols = false): Set<number> {
  let lines: number[] = [];
  for (const s of stepsOf(steps, cols)) lines = [...lines.flatMap((l) => lineAfter(l, s) ?? []), ...(s.isOut ? [] : count(s.at, s.n))];
  return new Set(lines);
}
