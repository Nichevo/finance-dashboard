/**
 * What the cells of the other tabs look like, once that is changed here: bold, colours, on which side they stand and how
 * numbers are written. And the rows and columns that stay in view. That is for the tool, and Google doesn't have to have it.
 */
import type { Book } from './book';
import { linesIn } from './lineMatch';
import { newLines } from './rowSteps';
import { cellName } from './sheetFormula';
import { enterCells, enterTab, kindOf, placeOf, spans, type TabEntry } from './tabEdit';
import type { TabArea } from './tabClip';
import { cellIn, inView, LOOK_PARTS, lookIn, type Tab } from './tabs';
import type { Look } from './xlsx';

/** What changes about a look. Null is as usual again. */
export type Dress = { [P in keyof Look]?: Look[P] | null };

const isUsual = (format: string | undefined) => !format || /^general$/i.test(format);

/** Nothing says so when a cell is white with black text. */
const USUAL: Look = { fill: 'FFFFFF', ink: '000000' };

/** A look with this changed. */
export function dressed(look: Look, change: Dress): Look {
  const next = { ...look, ...change };
  return Object.fromEntries(LOOK_PARTS.flatMap((p) => (next[p] === undefined || next[p] === null || next[p] === USUAL[p] ? [] : [[p, next[p]]])));
}

/** Changes what these cells look like. What is in them stays. */
export function dressCells(book: Book, name: string, { rows, cols }: TabArea, how: Dress | ((look: Look, row: number, col: number) => Dress)): Book {
  const tab = book.tabs.find((t) => t.name === name);
  if (!tab) return book;
  return enterCells(book, name, rows.flatMap((row) => cols.map((col): TabEntry => {
    const look = lookIn(tab, row, col);
    return { row, col, look: dressed(look, typeof how === 'function' ? how(look, row, col) : how) };
  })));
}

/** The most digits behind the point. */
const MOST = 10;

/** The format with a digit more or less behind the point. `value` says how many there are when there is no format yet. */
export function withDigits(format: string | undefined, by: 1 | -1, value?: unknown): string | undefined {
  if (kindOf(format) === 'date' || /0E[+-]/i.test(format ?? '')) return format;
  const zeros = (n: number) => (n > 0 ? `.${'0'.repeat(Math.min(n, MOST))}` : '');
  if (!format || isUsual(format)) return `0${zeros((typeof value === 'number' ? (String(Number(value.toPrecision(10))).split('.')[1] ?? '').length : 0) + by)}`;
  return format.replace(/"[^"]*"|\[[^\]]*\]|\\.|([#0?][#0?,]*)(?:\.([#0?]+))?/g, (all, whole?: string, behind = '') => (whole === undefined ? all : `${whole}${zeros(behind.length + by)}`));
}

/** Keeps this many rows or columns of a tab in view. */
export function keepInView(book: Book, name: string, to: Partial<Tab['frozen']>): Book {
  return {
    ...book,
    tabs: book.tabs.map((t): Tab => {
      if (t.name !== name) return t;
      const { stays: _, ...rest } = t;
      const next = { ...inView(t), ...to };
      return next.rows === t.frozen.rows && next.cols === t.frozen.cols ? rest : { ...rest, stays: next };
    }),
  };
}

// ---- what Google has ----

/** What a cell looks like in Google. */
const lookThere = (tab: Tab, row: number, col: number): Look => tab.looks[tab.dressed?.[cellName(row, col)] ?? cellIn(tab, row, col)?.s ?? 0] ?? {};

/**
 * How the number in a cell is written for whoever goes by its text, such as the finance app: as Google has it. So
 * another look here, such as whole dollars, changes nothing there.
 */
export function formatToRead(tab: Tab, row: number, col: number): string | undefined {
  const [here, there] = [lookIn(tab, row, col).format, lookThere(tab, row, col).format];
  return kindOf(here) === kindOf(there) ? there : here;
}

/** A tab of a fresh copy with the looks that its cells have here. What Google changed about them since is as it is there. */
export function keepLooks(theirs: Tab, mine: Tab, to = linesIn(theirs, mine)): Tab {
  if (!mine.dressed) return theirs;
  return enterTab(theirs, Object.entries(mine.dressed).flatMap(([cell, s]): TabEntry[] => {
    const at = placeOf(cell);
    const [row, col] = [to.row(at.row), to.col(at.col)];
    if (row === null || col === null) return [];
    const [was, is, now] = [mine.looks[s] ?? {}, lookIn(mine, at.row, at.col), lookThere(theirs, row, col)];
    const mineStays = LOOK_PARTS.filter((p) => is[p] !== was[p] && (now[p] === was[p] || (p === 'format' && isUsual(now[p]) && isUsual(was[p]))));
    return [{ row, col, look: dressed(now, Object.fromEntries(mineStays.map((p) => [p, is[p] ?? null]))) }];
  }));
}

/**
 * A tab from a master file of before the tool knew which looks are its own. Those of cells that Google didn't have are.
 * Where it has something else to say about them by now, that counts.
 */
export function withOwnLooks(tab: Tab): Tab {
  const [rows, cols] = [newLines(tab.steps), newLines(tab.steps, true)];
  const own = tab.cells.flatMap((line, r) => Array.from(line ?? [], (c, i) => (c?.s && (tab.made || rows.has(r + 1) || cols.has(i + 1) || (tab.changed && cellName(r + 1, i + 1) in tab.changed)) ? [cellName(r + 1, i + 1)] : [])).flat());
  return own.length ? { ...tab, dressed: { ...Object.fromEntries(own.map((cell) => [cell, 0])), ...tab.dressed } } : tab;
}

/** What only looks another way here. */
export interface OwnLooks {
  tab: string;
  /** Cells that differ in the same way from what Google has. */
  cells: { spans: string[]; is: Dress }[];
  stays?: Partial<Tab['frozen']>;
}

/** What looks another way here than in Google, by tab. Rows and columns that Google doesn't have yet aren't among it. */
export function ownLooks({ tabs }: Pick<Book, 'tabs'>): OwnLooks[] {
  return tabs.flatMap((tab): OwnLooks[] => {
    const [rows, cols] = [newLines(tab.steps), newLines(tab.steps, true)];
    const by = new Map<string, { cells: string[]; is: Dress }>();
    for (const cell of Object.keys(tab.dressed ?? {})) {
      const { row, col } = placeOf(cell);
      if (rows.has(row) || cols.has(col)) continue;
      const [here, there] = [lookIn(tab, row, col), lookThere(tab, row, col)];
      const its = cellIn(tab, row, col);
      // Of an empty cell only the colour behind it shows, and a copy says nothing about the rest.
      const isEmpty = its?.v === undefined && its?.f === undefined;
      // Google sees by itself what kind of number is pasted.
      const isPasted = !!tab.changed && cell in tab.changed;
      const parts = LOOK_PARTS.filter((p) => here[p] !== there[p] && (isEmpty ? p === 'fill' : p !== 'format' || !isPasted));
      if (!parts.length) continue;
      const is: Dress = Object.fromEntries(parts.map((p) => [p, here[p] ?? null]));
      const key = JSON.stringify(is);
      const had = by.get(key);
      if (had) had.cells.push(cell);
      else by.set(key, { cells: [cell], is });
    }
    const { stays, frozen } = tab;
    const other = stays && { ...(stays.rows === frozen.rows ? {} : { rows: stays.rows }), ...(stays.cols === frozen.cols ? {} : { cols: stays.cols }) };
    if (!by.size && !(other && Object.keys(other).length)) return [];
    return [{ tab: tab.name, cells: [...by.values()].map(({ cells, is }) => ({ spans: spans(cells), is })), ...(other && Object.keys(other).length ? { stays: other } : {}) }];
  });
}

/** The colours in a tab, those with the most cells first. */
export function coloursIn(tab: Tab, part: 'fill' | 'ink'): string[] {
  const n = new Map<string, number>();
  for (const line of tab.cells) for (const c of line ?? []) {
    const colour = c?.s ? tab.looks[c.s]?.[part] : undefined;
    if (colour) n.set(colour, (n.get(colour) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([colour]) => colour);
}
