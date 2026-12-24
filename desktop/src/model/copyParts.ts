/** What the tabs of the spreadsheet copy have in common. */
import { toSerial } from './dates';
import type { Entry } from './entry';
import type { OutCell, OutTab } from './makeXlsx';
import type { TableColumn } from './planTable';
import { colLetters } from './xlsx';

export const PLANNING = 'Planning';
export const BREAKDOWNS = 'Breakdowns';
export const ROWS = 'Bank rows';
/** The first row of months, below the names of the blocks and of the columns. */
export const TOP = 3;

/** The planning table's colours: behind a block's name, its totals, and its other headings. */
export const COLOURS: Record<string, [string, string, string]> = {
  grey: ['5A646F', 'E8ECF0', 'EDF0F4'],
  income: ['2F7442', 'DCF2DF', 'E3F6E6'],
  c0: ['37649E', 'DCEDFF', 'E3F2FF'],
  c1: ['8E5318', 'FDE6D5', 'FFECDD'],
  c2: ['765190', 'F2E5FD', 'F6EBFF'],
  c3: ['007576', 'D2F3F2', 'DAF7F6'],
  c4: ['96484A', 'FFE3E2', 'FFE9E8'],
  c5: ['566D22', 'E6F0D7', 'EBF4DE'],
  c6: ['5E599C', 'E8E9FF', 'EDEEFF'],
  c7: ['7E5D00', 'F6EAD2', 'F9EFDA'],
  c8: ['006D93', 'D5F0FE', 'DDF5FF'],
  c9: ['8F486C', 'FEE2EE', 'FFE8F3'],
  c10: ['00765A', 'D6F3E8', 'DDF7ED'],
};
/** Behind the months and the years: over, still ahead, and for what is said about them, such as a budget. */
export const PAST = 'FFE2C1';
export const AHEAD = 'CFF3D5';
export const NOTE = 'ECEFF3';

/**
 * What a formula looks for: the heading of its column. A few signs mean something else there, such as "?" for any
 * letter, so a heading with one of those is written into the formula, where it can be marked as plain text.
 */
const lookFor = (name: string, heading: string) => (/[*?~]|^[<=>]/.test(name) ? `"=${name.replace(/[*?~]/g, '~$&').replace(/"/g, '""')}"` : heading);

/** Adds up the bank rows of a category. `heading` is the cell with its name, and `when` says which rows, as SUMIFS wants that. */
export const bankSum = (name: string, heading: string, when: string) => `SUMIFS('${ROWS}'!$H:$H,'${ROWS}'!$I:$I,${lookFor(name, heading)},${when})`;

export const first = (month: string) => toSerial(`${month}-01`);

/** A column of the tabs that have the same months in the same rows. */
export type Placed<C> = C & {
  letter: string;
  /** The name over it, when it is the first of its block. */
  band?: string;
  fills: [string, string, string];
};

/** The columns of a table one after another, behind the months. */
export const placed = <C>(blocks: { name: string; columns: C[] }[], colourOf: (block: number) => string): Placed<C>[] =>
  blocks
    .flatMap((b, n) => b.columns.map((c, i) => ({ ...c, fills: COLOURS[colourOf(n)], ...(i ? {} : { band: b.name }) })))
    .map((c, i) => ({ ...c, letter: colLetters(i + 2) }));

/** The two rows at the top. */
export const heads = (corner: string, columns: Placed<TableColumn>[]): OutCell[][] => [
  [{}, ...columns.map((c): OutCell => ({ v: c.band, look: 'band', fill: c.fills[0] }))],
  [{ v: corner, look: 'head' }, ...columns.map((c): OutCell => ({ v: c.heading, look: 'head', fill: c.fills[c.total ? 1 : 2] }))],
];

/** How wide the columns are, which of them fold away, and what stays in view. `depthOf` says how far down one is folded. */
export const layout = <C extends TableColumn>(columns: C[], start: number, depthOf = (c: C) => c.depth): Pick<OutTab, 'widths' | 'folds' | 'hidden' | 'freeze'> => ({
  widths: [13, ...columns.map((c) => (c.words ? 30 : Math.max(9, ...c.heading.split(/\s/).map((w) => w.length + 2))))],
  folds: [0, ...columns.map((c) => depthOf(c) + (c.hidden ? 1 : 0))],
  hidden: [false, ...columns.map((c) => !!c.hidden)],
  freeze: { rows: TOP - 1, columns: 1, start },
});

/** Behind the names of the months, from the first one on. */
export const monthCell = (month: string, over: string): OutCell => ({ v: first(month), look: 'month', fill: month > over ? AHEAD : PAST });
/** The row that a tab starts at when it is opened, so that the last months that are over are in view. */
export const startOf = (months: string[], over: string) => Math.max(TOP, TOP + months.filter((m) => m <= over).length - 14);

/**
 * The formula that a tab needs for what is entered in a month, or for what a month adds to the bank rows. Undefined when
 * it looks at something that isn't in the copy, or further back than that goes.
 */
export type FormulaOf = (tab: string, key: string, month: string, entry: Entry) => string | undefined;
