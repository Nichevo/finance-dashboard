/** Copying, pasting and filling cells in the other tabs. Formulas move along to where they go, as in a sheet. */
import type { TabEntry } from './tabEdit';
import { readTyped } from './tabEdit';
import { cellIn, type Tab, type Typed } from './tabs';
import { parseDelimited } from './text';
import { shiftFormula, type Look } from './xlsx';

/** The rows and columns of a tab, by their numbers there. Those that are hidden there aren't among them. */
export interface TabArea {
  rows: number[];
  cols: number[];
}

interface Clipped {
  row: number;
  col: number;
  is: Typed;
  look: Look;
}

/** What was copied last, so that pasting it here keeps its formulas and its looks. */
export interface TabClip {
  text: string;
  cells: Clipped[][];
  /** It was cut out, so its formulas go on looking at the same cells. */
  isCut: boolean;
}

const clipped = (tab: Tab, row: number, col: number): Clipped => {
  const c = cellIn(tab, row, col);
  return { row, col, is: c?.f !== undefined ? { f: c.f } : c?.v !== undefined ? { v: c.v } : null, look: tab.looks[c?.s ?? 0] ?? {} };
};

/** `text` says what a cell shows. */
export const copyArea = (tab: Tab, { rows, cols }: TabArea, text: (row: number, col: number) => string, isCut = false): TabClip => ({
  text: rows.map((r) => cols.map((c) => text(r, c).replace(/[\r\n\t]+/g, ' ')).join('\t')).join('\n'),
  cells: rows.map((r) => cols.map((c) => clipped(tab, r, c))),
  isCut,
});

/** What a cell gets from another one. */
function moved({ row, col, is, look }: Clipped, to: { row: number; col: number }, isCut = false): TabEntry {
  const next: Typed = is?.f !== undefined && !isCut ? { f: shiftFormula(is.f, to.row - row, to.col - col) } : is;
  return { ...to, to: next, look };
}

/** As many numbers as it takes, going on after these. Past the end of the tab too, where there is nothing yet. */
const onward = (from: number[], n: number) => [...from.slice(0, n), ...Array.from({ length: Math.max(0, n - from.length) }, (_, i) => (from.at(-1) ?? 0) + i + 1)];

/**
 * Puts a text in the selected cells, or as far from the first of them as it goes. `from` has every row and column from
 * the first selected one on, and `picked` says how many of them are selected. `bad` counts the cells that got nothing
 * because their formula can't be read.
 */
export function pasteArea(tab: Tab, from: TabArea, picked: { rows: number; cols: number }, text: string, clip: TabClip | null): { entries: TabEntry[]; bad: number } {
  const lines = parseDelimited(text, '\t');
  const mine = clip && clip.text === text.replace(/\r\n/g, '\n').replace(/\n$/, '') ? clip : null;
  const [h, w] = mine ? [mine.cells.length, mine.cells[0].length] : [lines.length, Math.max(0, ...lines.map((l) => l.length))];
  if (!h || !w) return { entries: [], bad: 0 };
  // What fits in the selection a whole number of times fills it.
  const [down, across] = [picked.rows % h ? h : Math.max(h, picked.rows), picked.cols % w ? w : Math.max(w, picked.cols)];
  const [rows, cols] = [onward(from.rows, down), onward(from.cols, across)];
  const entries: TabEntry[] = [];
  let bad = 0;
  rows.forEach((row, i) => cols.forEach((col, j) => {
    if (mine) return void entries.push(moved(mine.cells[i % h][j % w], { row, col }, mine.isCut));
    try {
      const { look, ...to } = readTyped(lines[i % h][j % w] ?? '', tab.looks[cellIn(tab, row, col)?.s ?? 0]);
      entries.push({ row, col, to: Object.keys(to).length ? to : null, ...(look ? { look } : {}) });
    } catch {
      bad++;
    }
  }));
  return { entries, bad };
}

/** Whether these numbers go on by the same step, such as years or months under each other. */
function stepOf(cells: Clipped[]): number | null {
  const numbers = cells.map((c) => c.is?.v);
  if (numbers.length < 2 || !numbers.every((n) => typeof n === 'number')) return null;
  const step = numbers[1] - numbers[0];
  return numbers.every((n, i) => Math.abs(n - numbers[0] - i * step) < 1e-9) ? step : null;
}

/** Fills cells with what is in the ones beside them. Two numbers or more that go up by the same step go on that way. */
export function fillArea(tab: Tab, from: TabArea, to: TabArea): TabEntry[] {
  const isDown = to.cols.length === from.cols.length && to.cols.every((c, i) => c === from.cols[i]);
  const [lines, along, target] = isDown ? [from.cols, from.rows, to.rows] : [from.rows, from.cols, to.cols];
  // Upwards and to the left, it counts back from the first one.
  const isBack = target[0] < along[0];
  return lines.flatMap((line) => {
    const cells = along.map((n) => (isDown ? clipped(tab, n, line) : clipped(tab, line, n)));
    const step = stepOf(cells);
    return target.map((n, i) => {
      const at = isBack ? i - target.length : along.length + i;
      const like = cells[((at % along.length) + along.length) % along.length];
      const place = isDown ? { row: n, col: line } : { row: line, col: n };
      return step === null ? moved(like, place) : { ...place, to: { v: Number(((cells[0].is!.v as number) + at * step).toPrecision(12)) }, look: like.look };
    });
  });
}
