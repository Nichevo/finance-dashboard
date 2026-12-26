/** Works out the other tabs with the tool's own planning and bank figures, and checks that against a copy of the sheet. */
import type { Book } from './book';
import type { Figures } from './figures';
import type { Worths } from './holdings';
import { bankTables, ownCells } from './ownCells';
import { Calc, CantTell, type Cells, type Market } from './sheetCalc';
import { cellName, Fault, type One } from './sheetFormula';
import { asShown } from './asShown';
import { formatToRead } from './tabLooks';
import { cellIn, sizeOf, type Tab } from './tabs';
import type { Workbook } from './xlsx';

/** A day and time as a sheet has them, by the clock on this PC. */
export const sheetTime = (d: Date) => (d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000 + 25569;

/** Everything that the formulas of the other tabs can look at. `now` is what TODAY and NOW say. Without prices, the last ones that Google had stay. */
export function calcOf(book: Book, now: number, f?: Figures, w?: Worths, market?: Market): Calc {
  const { google } = book;
  const own = ownCells(book, f, w);
  const isBank = google ? bankTables(google.blocks, book.rows) : () => false;
  // Google finds a tab whatever its capitals.
  const tabs = new Map([...book.behind, ...book.tabs].map((tab) => [tab.name.toLowerCase(), { tab, size: sizeOf(tab.cells) }]));
  const plan = google?.plan;
  const more = new Map<string, { rows: number; cols: number }>();
  if (plan) more.set(plan.tab.toLowerCase(), { rows: Math.max(...Object.values(plan.rows)), cols: Math.max(...Object.values(plan.columns), ...Object.values(plan.ahead ?? {})) });
  if (google) more.set(google.tab.toLowerCase(), Object.values(google.blocks).reduce((n, b) => ({ rows: Math.max(n.rows, b.nextRow - 1), cols: Math.max(n.cols, b.first + b.roles.length - 1) }), { rows: 0, cols: 0 }));
  const cells: Cells = {
    at: (name, row, col) => {
      const tab = tabs.get(name.toLowerCase())?.tab;
      const v = own(tab?.name ?? name, row, col);
      if (v !== undefined) return v === null ? undefined : { v };
      const had = cellIn(tab, row, col);
      if (!had && google && name.toLowerCase() === google.tab.toLowerCase() && isBank(row, col)) throw new CantTell(`${google.tab}!${cellName(row, col)}`);
      return had;
    },
    size: (name) => {
      const [a, b] = [tabs.get(name.toLowerCase())?.size, more.get(name.toLowerCase())];
      return a || b ? { rows: Math.max(a?.rows ?? 0, b?.rows ?? 0), cols: Math.max(a?.cols ?? 0, b?.cols ?? 0) } : null;
    },
    isChanged: (name, row, col) => {
      const changed = tabs.get(name.toLowerCase())?.tab.changed;
      return !!changed && cellName(row, col) in changed;
    },
  };
  return new Calc(cells, now, market);
}

/** A part of a tab. All of it are counted from 0, with the last ones in it. */
export interface Area {
  r0?: number;
  r1?: number;
  c0?: number;
  c1?: number;
}

/** What a tab shows, the way that the app gets it, with nothing outside this part. */
export const textIn = (tab: Tab, calc: Pick<Calc, 'value'>, { r0 = 0, r1 = Infinity, c0 = 0, c1 = Infinity }: Area = {}): string[][] =>
  tab.cells.map((line, r) => (r < r0 || r > r1 ? [] : Array.from(line, (cell, c) => {
    if (!cell || c < c0 || c > c1) return '';
    const v = cell.f === undefined ? cell.v : calc.value(tab.name, r + 1, c + 1);
    return v === null || v instanceof Fault ? '' : asShown(v, formatToRead(tab, r + 1, c + 1));
  })));

/** A cell that the tool works out otherwise than Google. */
export interface TabDifference {
  tab: string;
  cell: string;
  google: One;
  tool: One;
}

export interface TabComparison {
  /** Formulas that were compared, those that only Google can work out, and those that are different on another day. */
  checked: number;
  kept: number;
  daily: number;
  differences: TabDifference[];
}

/** An export has ten digits of each number. */
const isSame = (google: One, tool: One) => {
  // Why something has no value can be said in more than one way.
  if (tool instanceof Fault) return google === null || (typeof google === 'string' && google.startsWith('#'));
  if (typeof google === 'number' && typeof tool !== 'string') return Math.abs(google - Number(tool ?? 0)) <= 1e-7 * Math.max(1, Math.abs(google));
  return (google ?? '') === (tool ?? '');
};

/** `book` has only what the copy has in it. `now` is when the copy was made, for what depends on the day. */
export function compareTabs(book: Book, wb: Workbook, now: number): TabComparison {
  const calc = calcOf(book, now);
  const out: TabComparison = { checked: 0, kept: 0, daily: 0, differences: [] };
  for (const tab of book.tabs) {
    const grid = wb.sheet(tab.name);
    tab.cells.forEach((line, r) => line.forEach((cell, c) => {
      if (cell?.f === undefined) return;
      const [row, col] = [r + 1, c + 1];
      if (calc.kept(tab.name, row, col)) return void out.kept++;
      const [google, tool] = [grid?.value(row, col) ?? null, calc.value(tab.name, row, col)];
      const isOff = !isSame(google, tool);
      // Google can have worked it out on an earlier day than the one on which the copy was made.
      if (isOff && calc.isDaily(tab.name, row, col)) return void out.daily++;
      out.checked++;
      if (isOff) out.differences.push({ tab: tab.name, cell: cellName(row, col), google, tool });
    }));
  }
  return out;
}

export type { Tab };
