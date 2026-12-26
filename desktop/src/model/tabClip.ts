/** Copying, pasting and filling cells in the other tabs. Formulas move along to where they go, as in a sheet. */
import type { Book } from './book';
import { formulaAfter, formulaMoved, lineAfter, type Move, type LineStep } from './rowSteps';
import { enterCells, readTyped, type TabEntry } from './tabEdit';
import { cellIn, sizeOf, type Tab, type Typed } from './tabs';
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
  /** The tab that it was copied in. */
  tab: string;
  text: string;
  cells: Clipped[][];
  /** It was cut out, so it is moved: its formulas go on looking at the same cells, and others go on looking at it. In another tab it is only copied. */
  isCut: boolean;
  /** The rows that had been put in and taken out by then. With others, the cells aren't where they were. */
  steps?: LineStep[];
}

const clipped = (tab: Tab, row: number, col: number): Clipped => {
  const c = cellIn(tab, row, col);
  return { row, col, is: c?.f !== undefined ? { f: c.f } : c?.v !== undefined ? { v: c.v } : null, look: tab.looks[c?.s ?? 0] ?? {} };
};

/** `text` says what a cell shows. */
export const copyArea = (tab: Tab, { rows, cols }: TabArea, text: (row: number, col: number) => string, isCut = false): TabClip => ({
  tab: tab.name,
  text: rows.map((r) => cols.map((c) => text(r, c).replace(/[\r\n\t]+/g, ' ')).join('\t')).join('\n'),
  cells: rows.map((r) => cols.map((c) => clipped(tab, r, c))),
  isCut,
  steps: tab.steps,
});

/** What was copied, once rows or columns were put in or taken out. `now` is the tab after that. Null when some of it isn't there any more. */
export function clipAfter(clip: TabClip, now: Tab, step: LineStep): TabClip | null {
  if (clip.tab !== now.name) return clip;
  const cells = clip.cells.map((line) => line.flatMap((c): Clipped[] => {
    const [row, col] = step.cols ? [c.row, lineAfter(c.col, step)] : [lineAfter(c.row, step), c.col];
    return row === null || col === null ? [] : [{ ...c, row, col, is: c.is?.f === undefined ? c.is : { f: formulaAfter(c.is.f, now.name, step, true) } }];
  }));
  return cells.every((line, i) => line.length === clip.cells[i].length) ? { ...clip, cells, steps: now.steps } : null;
}

/** What a cell gets from another one. */
function moved({ row, col, is, look }: Clipped, to: { row: number; col: number }): TabEntry {
  const next: Typed = is?.f !== undefined ? { f: shiftFormula(is.f, to.row - row, to.col - col) } : is;
  return { ...to, to: next, look };
}

/** As many numbers as it takes, going on after these. Past the last one that is shown it goes on where there is nothing yet. */
const onward = (from: number[], n: number, end: number) => [...from.slice(0, n), ...Array.from({ length: Math.max(0, n - from.length) }, (_, i) => Math.max(end, ...from) + i + 1)];

/** The rows and columns that a block of this size goes in. When it fits in the selection a whole number of times, it fills that. */
const reached = (tab: Tab, from: TabArea, picked: { rows: number; cols: number }, h: number, w: number): TabArea => ({
  rows: onward(from.rows, picked.rows % h ? h : Math.max(h, picked.rows), sizeOf(tab.cells).rows),
  cols: onward(from.cols, picked.cols % w ? w : Math.max(w, picked.cols), sizeOf(tab.cells).cols),
});

/** Gives cells the look of what was copied, and nothing else of it. */
export function pasteLooks(tab: Tab, from: TabArea, picked: { rows: number; cols: number }, { cells }: TabClip): TabEntry[] {
  const { rows, cols } = reached(tab, from, picked, cells.length, cells[0].length);
  return rows.flatMap((row, i) => cols.map((col, j) => ({ row, col, look: cells[i % cells.length][j % cells[0].length].look })));
}

/**
 * Puts a text in the selected cells, or as far from the first of them as it goes. `from` has every row and column from
 * the first selected one on, and `picked` says how many of them are selected. `bad` counts the cells that got nothing
 * because their formula can't be read, and `move` says which ones were moved here.
 */
export function pasteArea(tab: Tab, from: TabArea, picked: { rows: number; cols: number }, text: string, clip: TabClip | null): { entries: TabEntry[]; bad: number; move?: Move } {
  const lines = parseDelimited(text, '\t');
  const isHere = clip?.tab === tab.name;
  const isAsThen = !isHere || JSON.stringify(clip.steps) === JSON.stringify(tab.steps);
  const mine = clip && isAsThen && clip.text === text.replace(/\r\n/g, '\n').replace(/\n$/, '') ? clip : null;
  const [h, w] = mine ? [mine.cells.length, mine.cells[0].length] : [lines.length, Math.max(0, ...lines.map((l) => l.length))];
  if (!h || !w) return { entries: [], bad: 0 };
  if (mine?.isCut && isHere) {
    const [rows, cols] = [onward(from.rows, h, sizeOf(tab.cells).rows), onward(from.cols, w, sizeOf(tab.cells).cols)];
    const move: Move = { rows: new Map(mine.cells.map((line, i) => [line[0].row, rows[i]])), cols: new Map(mine.cells[0].map((c, j) => [c.col, cols[j]])) };
    const entries = mine.cells.flatMap((line, i) => line.map(({ is, look }, j): TabEntry => ({ row: rows[i], col: cols[j], to: is?.f === undefined ? is : { f: formulaMoved(is.f, tab.name, move, true) }, look })));
    return { entries, bad: 0, move };
  }
  const { rows, cols } = reached(tab, from, picked, h, w);
  const entries: TabEntry[] = [];
  let bad = 0;
  rows.forEach((row, i) => cols.forEach((col, j) => {
    if (mine) return void entries.push(moved(mine.cells[i % h][j % w], { row, col }));
    try {
      const { look, ...to } = readTyped(lines[i % h][j % w] ?? '', tab.looks[cellIn(tab, row, col)?.s ?? 0]);
      entries.push({ row, col, to: Object.keys(to).length ? to : null, ...(look ? { look } : {}) });
    } catch {
      bad++;
    }
  }));
  return { entries, bad };
}

/** The book with what was pasted into this tab. Formulas that looked at cells which were moved look at where they are now. */
export function pasteInto(book: Book, name: string, { entries, move }: Pick<ReturnType<typeof pasteArea>, 'entries' | 'move'>): Book {
  const next = enterCells(book, name, entries);
  if (!move) return next;
  const done = new Set(entries.map((e) => `${e.row} ${e.col}`));
  return book.tabs.reduce((b, { name: other }) => {
    const isIn = other === name;
    const along = b.tabs.find((t) => t.name === other)!.cells.flatMap((line, r) => line.flatMap((c, i): TabEntry[] => {
      const f = c?.f && !(isIn && done.has(`${r + 1} ${i + 1}`)) ? formulaMoved(c.f, name, move, isIn) : c?.f;
      return f === c?.f ? [] : [{ row: r + 1, col: i + 1, to: { ...c, f } }];
    }));
    return enterCells(b, other, along);
  }, next);
}

/** Whether these numbers go on by the same step, such as years or months under each other. */
function stepOf(cells: Clipped[]): number | null {
  const numbers = cells.map((c) => c.is?.v);
  if (numbers.length < 2 || !numbers.every((n) => typeof n === 'number')) return null;
  const step = numbers[1] - numbers[0];
  return numbers.every((n, i) => Math.abs(n - numbers[0] - i * step) < 1e-9) ? step : null;
}

/**
 * Fills cells with what is in the ones beside them. Two numbers or more that go up by the same step go on that way.
 * `isBack` says that it goes up or to the left, and then it counts back from the first one.
 */
export function fillArea(tab: Tab, from: TabArea, to: TabArea, isBack = false): TabEntry[] {
  const isDown = to.cols.length === from.cols.length && to.cols.every((c, i) => c === from.cols[i]);
  const [lines, along, target] = isDown ? [from.cols, from.rows, to.rows] : [from.rows, from.cols, to.cols];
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
