/**
 * The way back to a normal spreadsheet: a copy of everything as an .xlsx file. It looks like the planning table, and
 * each figure in it is a simple formula. It is made again after every change, so it is there even when the tool isn't.
 */
import { strFromU8, unzipSync } from 'fflate';
import { rowMonth, spent, type Book, type PlanColumn, type Txn } from './book';
import { dateLabel, toSerial } from './dates';
import { formulaFor, reachOf } from './entry';
import { figuresOf, type Figures } from './figures';
import { makeXlsx, type Maker, type OutCell, type OutTab } from './makeXlsx';
import { monthsFor, type Measure } from './measures';
import { entryAt } from './planEdit';
import { hiddenColumns } from './planHide';
import { blocksOf, cellAt, colourOf, lastTwelve, nextTwelve, sumAt, yearsOf, type TableColumn, type TableRow } from './planTable';
import { COLUMNS, TABLE_NAMES } from './statements';
import { catKey } from './text';
import { colLetters } from './xlsx';

const PROGRAM = 'Finance Tool';
const PLANNING = 'Planning';
const ROWS = 'Bank rows';
/** What the category column says for a row that still needs one. Rows that don't count have nothing there. */
const UNDECIDED = 'To decide';
/** The first row below the names of the blocks and of the columns. */
const TOP = 3;

/** The planning table's colours: behind a block's name, its totals, and its other headings. */
const COLOURS: Record<string, [string, string, string]> = {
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
/** Behind the months and the years: over, still ahead, and for budgets. */
const PAST = 'FFE2C1';
const AHEAD = 'CFF3D5';
const BUDGET = 'ECEFF3';

/**
 * What a formula looks for: the heading of its column. A few signs mean something else there, such as "?" for any
 * letter, so a heading with one of those is written into the formula, where it can be marked as plain text.
 */
const lookFor = (name: string, heading: string) => (/[*?~]|^[<=>]/.test(name) ? `"=${name.replace(/[*?~]/g, '~$&').replace(/"/g, '""')}"` : heading);

const first = (month: string) => toSerial(`${month}-01`);

/** Every bank row, oldest first. */
function rowsTab(rows: Txn[], nameOf: (category: string) => string): OutTab {
  const byDate = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return {
    name: ROWS,
    widths: [12, 10, 11, 36, 36, 12, 9, 12, 24, 22],
    freeze: { rows: 1, columns: 0, start: Math.max(2, byDate.length - 28) },
    filter: true,
    rows: [
      ['Date', 'Month', 'Account', 'Paid to', 'Note', 'Amount', 'Currency', 'Spent (NZ$)', 'Category', 'Bank’s id'].map((v) => ({ v, look: 'head', fill: 'E6F2F6' })),
      ...byDate.map((r, i): (OutCell | undefined)[] => [
        { v: toSerial(r.date), look: 'day' },
        // A row that was moved to another month keeps the month it was given.
        { v: first(rowMonth(r)), f: r.month ? undefined : `DATE(YEAR(A${i + 2}),MONTH(A${i + 2}),1)`, look: 'month' },
        { v: TABLE_NAMES[r.kind] },
        { v: r.who },
        { v: r.note },
        { v: r.amount, look: 'money' },
        { v: r.currency },
        { v: spent(r), look: 'money' },
        { v: r.category === undefined ? UNDECIDED : r.category && nameOf(r.category) },
        { v: r.raw[COLUMNS[r.kind].indexOf(r.kind === 'wise' ? 'TransferWise ID' : 'Unique Id')] },
      ]),
    ],
  };
}

interface Column extends TableColumn {
  letter: string;
  /** Missing for categories that the plan has no column for, and for percentages and averages. */
  plan?: PlanColumn;
  /** The name over it, when it is the first of its block. */
  band?: string;
  fills: [string, string, string];
}

/** The planning table's columns, with everything open. The hidden ones are there as well, folded away. */
function columnsOf(book: Book, figures: Figures): Column[] {
  const byKey = new Map(book.plan.map((c) => [c.key, c]));
  const blocks = blocksOf(book, figures, { folded: new Set(), months: figures.months, hidden: hiddenColumns(book, figures), all: true });
  return blocks
    .flatMap((b, n) => b.columns.map((c, i) => ({ ...c, plan: byKey.get(c.key), fills: COLOURS[colourOf(blocks, n)], ...(i ? {} : { band: b.name }) })))
    .map((c, i) => ({ ...c, letter: colLetters(i + 2) }));
}

/** The two rows at the top of the tabs with a planning column in each column. */
const heads = (corner: string, columns: Column[]): OutCell[][] => [
  [{}, ...columns.map((c): OutCell => ({ v: c.band, look: 'band', fill: c.fills[0] }))],
  [{ v: corner, look: 'head' }, ...columns.map((c): OutCell => ({ v: c.heading, look: 'head', fill: c.fills[c.total ? 1 : 2] }))],
];

/** Adds up a total's parts in one row: SUM(D7:G7)-K7. */
function partsFormula(c: PlanColumn, columns: Column[], row: number): string {
  const runs = (keys: string[] = []) => {
    const out: [number, number][] = [];
    for (const i of columns.flatMap((x, n) => (keys.includes(x.key) ? [n] : []))) {
      if (out.length && out[out.length - 1][1] === i - 1) out[out.length - 1][1] = i;
      else out.push([i, i]);
    }
    return out.map(([a, b]) => (a === b ? `${columns[a].letter}${row}` : `SUM(${columns[a].letter}${row}:${columns[b].letter}${row})`));
  };
  const takes = runs(c.takes).map((r) => `-${r}`).join('');
  return runs(c.adds).join('+') + takes;
}

/**
 * A percentage or an average: over the months in these rows, or in one row that has a whole year or more in it. `months`
 * is how many there are.
 */
function measureCell(m: Measure & { income?: string }, columns: Column[], v: number | undefined, from: number, to: number, months: number): OutCell | undefined {
  if (v === undefined) return undefined;
  const all = (key: string | undefined) => {
    const { letter } = columns.find((c) => c.key === key)!;
    return from === to ? `${letter}${to}` : `SUM(${letter}${from}:${letter}${to})`;
  };
  return m.as === 'share' ? { v, f: `IFERROR(${all(m.of)}/${all(m.income)},"")`, look: 'share' } : { v, f: `${all(m.of)}/${months}`, look: 'sum' };
}

const layout = (columns: Column[], start: number): Pick<OutTab, 'widths' | 'folds' | 'hidden' | 'freeze'> => ({
  widths: [13, ...columns.map((c) => (c.words ? 30 : Math.max(9, ...c.heading.split(/\s/).map((w) => w.length + 2))))],
  folds: [0, ...columns.map((c) => c.depth + (c.hidden ? 1 : 0))],
  hidden: [false, ...columns.map((c) => !!c.hidden)],
  freeze: { rows: TOP - 1, columns: 1, start },
});

/** Every month going down: the bank rows added up for those that are over, and the forecasts as they were typed in. */
function planningTab(book: Book, figures: Figures, columns: Column[]): OutTab {
  const cell = (c: Column, m: string, row: number): OutCell | undefined => {
    const { plan, letter } = c;
    const ahead = m > figures.over;
    if (c.measure) {
      const line: TableRow = { is: 'month', when: m, ahead };
      const cell = measureCell(c.measure, columns, cellAt(book, figures, line, c), row + 1 - c.measure.months, row, monthsFor(c.measure, figures, line).length);
      return { ...cell, fill: c.fills[1] };
    }
    const v = figures.at(m, c.key);
    if (c.words) return { v: book.words[m]?.[c.key] };
    const e = plan && !(c.total && ahead) ? entryAt(book, plan, m, figures.over) : null;
    if (typeof e === 'string') return reachOf(e) > row - TOP ? { v, look: 'typed' } : { v, f: formulaFor(e, (n) => `${letter}${row - n}`).slice(1), look: 'total' };
    if (e !== null) return { v: e, look: 'typed', ...(c.total ? { fill: c.fills[1] } : {}) };
    if (c.total) return { v: v ?? 0, f: partsFormula(plan!, columns, row) || undefined, look: 'sum', fill: c.fills[1] };
    if (ahead || plan?.holds) return v === undefined ? undefined : { v, look: 'typed' };
    const extra = book.extra[m]?.[c.key] ?? 0;
    const more = extra ? `${extra < 0 ? '-' : '+'}${Math.abs(extra)}` : '';
    return { v, f: `${plan?.income ? '-' : ''}SUMIFS('${ROWS}'!$H:$H,'${ROWS}'!$I:$I,${lookFor(c.name, `${letter}$${TOP - 1}`)},'${ROWS}'!$B:$B,$A${row})${more}`, look: 'total' };
  };
  const over = figures.months.filter((m) => m <= figures.over).length;
  return {
    name: PLANNING,
    ...layout(columns, Math.max(TOP, TOP + over - 14)),
    rows: [
      ...heads('Month', columns),
      ...figures.months.map((m, i) => [{ v: first(m), look: 'month' as const, fill: m > figures.over ? AHEAD : PAST }, ...columns.map((c) => cell(c, m, TOP + i))]),
    ],
  };
}

/** A row for each year with its budget under it, in the same columns as the months. */
function yearsTab(book: Book, figures: Figures, columns: Column[]): OutTab {
  const rows: (OutCell | undefined)[][] = heads('Year', columns);
  const place = new Map(figures.months.map((m, i) => [m, TOP + i]));
  const add = (label: string, fill: string, cell: (c: Column, row: number) => OutCell | undefined) => {
    const row = rows.length + 1;
    rows.push([{ v: label, look: 'head', fill }, ...columns.map((c) => (c.words ? undefined : cell(c, row)))]);
    return row;
  };
  const sums = (label: string, months: string[], fill: string) => {
    const some = months.filter((m) => place.has(m));
    if (!some.length) return 0;
    const [from, to] = [place.get(some[0]), place.get(some[some.length - 1])];
    return add(label, fill, (c, row) => {
      if (c.measure) return { ...measureCell(c.measure, columns, sumAt(figures, some, c), row, row, some.length), fill: c.fills[1] };
      return { v: figures.sum(some, c.key), f: `SUM(${PLANNING}!${c.letter}${from}:${c.letter}${to})`, look: c.total ? 'sum' : 'total', ...(c.total ? { fill: c.fills[1] } : {}) };
    });
  };
  for (const y of yearsOf(figures)) {
    const year = sums(y, figures.months.filter((m) => m.startsWith(y)), `${y}-12` <= figures.over ? PAST : AHEAD);
    if (!book.entered[y]) continue;
    const at = (is: 'budget' | 'left', c: Column) => cellAt(book, figures, { is, when: y }, c);
    const budget = add(`Budget ${y}`, BUDGET, (c, row) => {
      if (c.measure) return measureCell(c.measure, columns, at('budget', c), row, row, 12);
      const e = book.entered[y][c.key];
      if (e !== undefined) return { v: at('budget', c), f: typeof e === 'string' ? e : undefined, look: 'typed' };
      return at('budget', c) === undefined ? undefined : { v: at('budget', c), f: partsFormula(c.plan!, columns, row), look: 'sum' };
    });
    add(`Left ${y}`, BUDGET, (c) => (at('left', c) === undefined ? undefined : { v: at('left', c), f: c.income ? `${c.letter}${year}-${c.letter}${budget}` : `${c.letter}${budget}-${c.letter}${year}`, look: 'total' }));
  }
  sums('Last 12 months', lastTwelve(figures), PAST);
  sums('Next 12 months', nextTwelve(figures), AHEAD);
  return { name: 'Years', ...layout(columns, TOP), rows };
}

function aboutTab(now: string): OutTab {
  const lines = [
    `A copy of everything in your Finance Tool, made on ${dateLabel(now.slice(0, 10))}.`,
    '',
    `${PLANNING} has the same groups and colours as the tool. Orange months are over: each figure adds up your bank rows with one formula. Green months are forecasts, with the same rules that you typed in. A number in blue was typed in.`,
    'Years adds up each year, with your budget for it and what is left of that.',
    'Columns that are hidden in the tool are folded away here. Click a + above the letters of the columns to see them.',
    `${ROWS} has every row from your statements. A row without a category isn’t counted, and “${UNDECIDED}” still needs one.`,
    '',
    'To carry on without the tool:',
    `1. Type or paste new rows at the bottom of ${ROWS}, and copy the Month formula down.`,
    `2. When a month is over, copy its row in ${PLANNING} from the month above it, except for the date. Then the bank rows count instead of the forecasts.`,
    '',
    'If you change this file, the tool leaves it alone and makes its next copy under another name.',
  ];
  return { name: 'About this copy', widths: [120], rows: lines.map((v, i) => [{ v, look: i ? 'plain' : 'head' }]) };
}

/** The whole book as an .xlsx file. `from` says which version of the master file it was made from. */
export function spreadsheetOf(book: Book, from: string, now: string): Uint8Array {
  const figures = figuresOf(book);
  const columns = columnsOf(book, figures);
  // Categories count as the same whatever their capitals, and the formulas match on the heading.
  const names = new Map(columns.filter((c) => !c.plan?.holds && !c.measure).map((c) => [catKey(c.name), c.name]));
  const maker: Maker = { program: PROGRAM, from };
  return makeXlsx([planningTab(book, figures, columns), yearsTab(book, figures, columns), rowsTab(book.rows, (c) => names.get(catKey(c)) ?? c), aboutTab(now)], maker);
}

/** Which version of the master file this copy was made from. Null when something other than the tool saved it last. */
export function madeFrom(bytes: Uint8Array): string | null {
  try {
    const files = unzipSync(bytes, { filter: (f) => f.name === 'docProps/app.xml' || f.name === 'docProps/core.xml' });
    if (!strFromU8(files['docProps/app.xml']).includes(`<Application>${PROGRAM}</Application>`)) return null;
    return strFromU8(files['docProps/core.xml']).match(/<dc:identifier>([^<]*)<\/dc:identifier>/)?.[1] ?? null;
  } catch {
    return null;
  }
}
