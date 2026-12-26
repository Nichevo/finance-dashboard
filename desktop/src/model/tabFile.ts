/**
 * Writes the other tabs into the master file and reads them back. Most formulas are the one above them or in front of
 * them, moved along, so only the first of those is written out.
 */
import type { Tab, TabCell } from './tabs';
import { shiftFormula, type CellValue } from './xlsx';

/** The same formula as in the cell above it, or as in the one to its left. */
const [ABOVE, LEFT] = ['^', '<'];
/** What the tool put in the table of a formula. */
const GROWN = '>';
/** What a cell has in the file: null for nothing, and a list for a formula with the last value that it had, or for what is in a table. */
type Written = CellValue | null | [formula: string, last: CellValue];

type Row = (TabCell | undefined)[];
/** Rows stay what they are until something in them changes, so they don't have to be written out again each time. */
const done = new WeakMap<Row, { above: Row | undefined; text: string }>();

function written(row: Row, above: Row | undefined): string {
  const had = done.get(row);
  if (had && had.above === above) return had.text;
  const cells = Array.from(row, (cell, i): Written => {
    if (!cell) return null;
    const { v, f } = cell;
    if (cell.grown && v !== undefined) return [GROWN, v];
    if (f === undefined) return typeof v === 'string' && /^[=^<']/.test(v) ? `'${v}` : (v ?? null);
    const [up, left] = [above?.[i]?.f, row[i - 1]?.f];
    const short = up !== undefined && shiftFormula(up, 1, 0) === f ? ABOVE : left !== undefined && shiftFormula(left, 0, 1) === f ? LEFT : `=${f}`;
    return v === undefined ? short : [short, v];
  });
  while (cells.at(-1) === null) cells.pop();
  const text = JSON.stringify([cells, looksIn(row)]);
  done.set(row, { above, text });
  return text;
}

/** "3 3 3 0 0 5" as "3*3 0*2 5" */
function looksIn(row: Row): string {
  const runs: [s: number, n: number][] = [];
  for (const cell of Array.from(row)) {
    const s = cell?.s ?? 0;
    const last = runs[runs.length - 1];
    if (last?.[0] === s) last[1]++;
    else runs.push([s, 1]);
  }
  while (runs.at(-1)?.[0] === 0) runs.pop();
  return runs.map(([s, n]) => (n > 1 ? `${s}*${n}` : s)).join(' ');
}

/** The tabs as text for the master file, with a line for each row. */
export const writeTabs = (tabs: Tab[]): string =>
  `[${tabs.map(({ cells, ...about }) => {
    const rows = cells.map((row, i) => written(row, cells[i - 1]));
    return `\n  ${JSON.stringify(about).slice(0, -1)},"rows":[${rows.map((r) => `\n   ${r}`).join(',')}\n  ]}`;
  }).join(',')}\n ]`;

type InFile = Omit<Tab, 'cells'> & { rows: [cells: Written[], looks: string][] };

/** What `writeTabs` wrote, once JSON.parse has been over it. */
export const readTabs = (tabs: unknown): Tab[] =>
  ((tabs as InFile[] | undefined) ?? []).map(({ rows, ...about }) => {
    const cells: Tab['cells'] = [];
    for (const [some, looks] of rows) {
      const above = cells[cells.length - 1];
      const row: Row = [];
      some.forEach((w, i) => {
        if (w === null) return;
        const [what, v] = Array.isArray(w) ? w : [w, undefined];
        if (what === GROWN && v !== undefined) return void (row[i] = { v, grown: true });
        if (typeof what !== 'string' || !/^[=^<']/.test(what)) row[i] = { v: what };
        else if (what[0] === "'") row[i] = { v: what.slice(1) };
        else row[i] = { ...(v === undefined ? {} : { v }), f: what === ABOVE ? shiftFormula(above[i]!.f!, 1, 0) : what === LEFT ? shiftFormula(row[i - 1]!.f!, 0, 1) : what.slice(1) };
      });
      let col = 0;
      for (const run of looks ? looks.split(' ') : []) {
        const [s, n = 1] = run.split('*').map(Number);
        for (const end = col + n; col < end; col++) if (s) row[col] = { ...row[col], s };
      }
      cells.push(row);
    }
    return { ...about, cells };
  });
