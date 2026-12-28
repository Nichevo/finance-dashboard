/**
 * The other tabs of the finance workbook, such as plans for later and what-ifs. They stay the way that they are in the
 * sheet: every cell in its place, with the formulas that they have there. The tool works those out itself.
 */
import type { LineStep } from './rowSteps';
import type { One, Part } from './sheetFormula';
import { Fault, partsOf } from './sheetFormula';
import { partsFor, type Input } from './sheetCalc';
import { FUNCTIONS } from './sheetFunctions';
import type { CellValue, Grid, Look } from './xlsx';

/** What is in a cell: a value, or a formula without its "=". A formula only has a value when the tool can't work it out. */
export interface TabCell extends Input {
  /** What it looks like, by the number in the tab's `looks`. Not set when it looks like any other cell. */
  s?: number;
  /** The tool put it in the table of a formula above it, which grows by itself in Google too. */
  grown?: true;
}

/** What was typed into a cell, or null for nothing. */
export type Typed = Pick<TabCell, 'v' | 'f'> | null;

export interface Tab {
  name: string;
  /** Row by row from the first one, each from its first column. */
  cells: (TabCell | undefined)[][];
  /** The first one is that of any other cell. */
  looks: Look[];
  /** By the number of the column, in pixels. Only those that aren't as wide as usual. */
  widths: Record<number, number>;
  /** What the sheet hides. */
  hidden: { rows: number[]; cols: number[] };
  /** How many rows and columns stay in view in Google. */
  frozen: { rows: number; cols: number };
  /** By cell, such as "B4", what Google has in those that were changed here and aren't in Google yet. */
  changed?: Record<string, Typed>;
  /** The rows and columns that were put in or taken out here and aren't like that in Google yet, in the order in which that was done. */
  steps?: LineStep[];
  /** By cell, the number of the look that Google has in those that were given another one here. */
  dressed?: Record<string, number>;
  /** Columns that were made wider or narrower here. That is for the tool only. */
  wide?: Record<number, number>;
  /** How many rows and columns stay in view here, when that isn't as in Google. For the tool only too. */
  stays?: { rows: number; cols: number };
  /** Rows and columns that are shown or hidden here, by their numbers, when that isn't as in Google. For the tool only too. */
  show?: { rows?: Record<number, boolean>; cols?: Record<number, boolean> };
  /** It is hidden in Google. */
  isHidden?: true;
  /** What Google still calls it, when it got another name here. */
  was?: string;
  /** Set when it was made here, `like` another tab when it is a copy of that one. `isThere` says that Google has it too. */
  made?: { like?: string; isThere?: true };
}

/** How wide a column is that nobody made wider. */
export const USUAL_WIDTH = 100;

/** How wide a column of a tab is here. */
export const widthOf = ({ wide, widths }: Pick<Tab, 'wide' | 'widths'>, col: number): number => wide?.[col] ?? widths[col] ?? USUAL_WIDTH;

/** How many rows and columns of a tab stay in view here. */
export const inView = ({ stays, frozen }: Pick<Tab, 'stays' | 'frozen'>) => stays ?? frozen;

/** Google writes what no other program can work out as text, with what it came to behind it. */
const GOOGLES_OWN = /^IFERROR\(__xludf\.DUMMYFUNCTION\("((?:[^"]|"")*)"\),[\s\S]*\)$/;

/** The formula as it is in Google. Undefined for a cell that only shows a part of what another one comes to. */
function formulaIn(f: string): string | undefined {
  const own = f.match(GOOGLES_OWN)?.[1].replace(/""/g, '"');
  return own === undefined ? f : /^"?COMPUTED_VALUE"?$/.test(own) ? undefined : own;
}

/** The names of the functions in a formula that the tool doesn't know. Null when it can't read the formula. */
export function unknownIn(f: string): string[] | null {
  const parts = partsFor(f);
  return parts && [...new Set([...partsOf(parts)].flatMap((p: Part) => (p.is === 'call' && !Object.hasOwn(FUNCTIONS, p.name) ? [p.name] : [])))];
}

const isUsual = (look: Look | undefined) => !look || !Object.keys(look).length;

/** Whether a formula looks at something in this tab. */
export function looksIn(f: string, tab: string): boolean {
  const parts = partsFor(f);
  return !!parts && [...partsOf(parts)].some((p) => (p.is === 'cell' || p.is === 'range') && p.tab?.toLowerCase() === tab.toLowerCase());
}

/**
 * Takes a tab out of a workbook. The tool doesn't have everything that is in the bank tab, so formulas that look there
 * keep what they came to.
 */
export function readTab(name: string, grid: Grid, bankTab: string): Tab {
  const looks: Look[] = [{}];
  const numbers = new Map<number, number>();
  const lookOf = (s = 0): { s?: number } => {
    if (isUsual(grid.looks[s])) return {};
    if (!numbers.has(s)) numbers.set(s, looks.push(grid.looks[s]) - 1);
    return { s: numbers.get(s)! };
  };
  const cells: Tab['cells'] = [];
  const put = (row: number, col: number, cell: TabCell) => ((cells[row - 1] ??= [])[col - 1] = cell);
  for (const [row, col, s] of grid.filled) put(row, col, lookOf(s));
  for (const [row, col, cell] of grid.cells()) put(row, col, { ...typedIn(cell, bankTab), ...lookOf(cell.s) });
  const { cols } = sizeOf(cells);
  return {
    name,
    cells: Array.from(cells, (row) => row ?? []),
    looks,
    widths: Object.fromEntries([...grid.widths].filter(([c, w]) => c <= cols && w !== USUAL_WIDTH)),
    hidden: { rows: [...grid.hiddenRows].filter((r) => r <= cells.length), cols: [...grid.hidden].filter((c) => c <= cols) },
    frozen: grid.frozen,
  };
}

/** What is in a cell of the sheet. What the tool works out itself, it doesn't have to keep. */
function typedIn({ v, f }: Input, bankTab: string): Input {
  const own = f && formulaIn(f);
  const isKept = !own || unknownIn(own)?.length !== 0 || looksIn(own, bankTab);
  return { ...(isKept && v !== undefined ? { v } : {}), ...(own ? { f: own } : {}) };
}

/** What a tab has besides the cells that the tool has figures of its own for. Nobody looks at it, only formulas do. */
export function readBehind(name: string, grid: Grid, isOwn: (row: number, col: number) => boolean, bankTab: string): Tab {
  const cells: Tab['cells'] = [];
  for (const [row, col, cell] of grid.cells()) if (!isOwn(row, col)) (cells[row - 1] ??= [])[col - 1] = typedIn(cell, bankTab);
  return { name, cells: Array.from(cells, (row) => row ?? []), looks: [{}], widths: {}, hidden: { rows: [], cols: [] }, frozen: { rows: 0, cols: 0 } };
}

/** The last row and column that have something. */
export const sizeOf = (cells: Tab['cells']) => ({ rows: cells.length, cols: cells.reduce((n, row) => Math.max(n, row?.length ?? 0), 0) });

export const cellIn = (tab: Tab | undefined, row: number, col: number): TabCell | undefined => tab?.cells[row - 1]?.[col - 1];

/** What there is to say about how a cell looks. */
export const LOOK_PARTS = ['bold', 'italic', 'fill', 'ink', 'side', 'format'] as const satisfies (keyof Look)[];
export const sameLook = (a: Look, b: Look) => LOOK_PARTS.every((p) => a[p] === b[p]);
/** What a cell looks like here. */
export const lookIn = (tab: Tab, row: number, col: number): Look => tab.looks[cellIn(tab, row, col)?.s ?? 0] ?? {};

/** What a cell shows: its value, or why it has none. */
export const valueOf = (v: One): CellValue | undefined => (v instanceof Fault ? v.name : (v ?? undefined));

export const sameTyped = (a: Typed | undefined, b: Typed | undefined) => (a?.f ?? '') === (b?.f ?? '') && (!!a?.f || (a?.v ?? '') === (b?.v ?? ''));
