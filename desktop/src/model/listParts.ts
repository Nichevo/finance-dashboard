/**
 * The lists in the tab of what you bought, each by itself: the things, what you mean to buy, and what was done for upkeep.
 * They stand in one sheet, under and beside each other. A list by itself has its own headings above its columns, and
 * nothing around it. What it shows are still the cells of the sheet, by their own rows and columns.
 */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { configPlaces, configRows } from './appColumns';
import { settingsGrid } from './appSettings';
import { roomTotals } from './atHome';
import { nameAt, tableBeside, widthOfList, type JobField } from './besideList';
import type { Book } from './book';
import { newLines } from './rowSteps';
import type { TabList } from './lists';
import { enterCells, type TabEntry } from './tabEdit';
import { removeRuns, type TakenOut } from './tabRows';
import { cellIn, lookIn, type Tab } from './tabs';
import type { Things } from './things';
import type { Upkeep } from './upkeep';
import { shiftFormula } from './xlsx';

export type PartName = 'things' | 'buy' | 'upkeep';

export interface ListPart {
  is: PartName;
  /** The row with its headings. */
  head: number;
  rows: ReadonlySet<number>;
  cols: ReadonlySet<number>;
  /** The last column that stays in view: the one with the names. */
  stays: number;
  /** What stands in its rows and isn't shown, because nothing says what its column is for. */
  aside: { row: number; col: number }[];
  /** What sorting and filtering are about. Missing when the tab has to say so itself. */
  list?: TabList;
}

export type ListParts = Partial<Record<PartName, ListPart>> & { things: ListPart };

/** Empty rows below a list, to type in. */
const FREE = 3;
/** So many cells make a column without a name worth its room. */
const SOME = 3;

const hasSome = (tab: Tab, row: number, col: number) => {
  const c = cellIn(tab, row, col);
  return !!c && (c.f !== undefined || (c.v !== undefined && c.v !== ''));
};
const count = (first: number, last: number) => Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);

export function listParts(tab: Tab, things: Things, upkeep: Upkeep | null): ListParts {
  const { head, last, columns, planned } = things;
  const [from, to] = widthOfList(tab, things);
  const width = Math.max(to, ...tab.cells.map((line) => line.length));
  const isBeside = (col: number) => !!upkeep && col >= upkeep.first && col <= upkeep.last;
  const fresh = newLines(tab.steps, true);
  /** Whether something of the list's side of the sheet is in this row. */
  const isUsed = (row: number) => count(1, width).some((col) => !isBeside(col) && hasSome(tab, row, col));
  /** The empty rows from this one on, up to the first one with something in it. */
  const freeFrom = (row: number, isTaken: (row: number) => boolean) => {
    const free: number[] = [];
    while (free.length < FREE && !isTaken(row + free.length)) free.push(row + free.length);
    return free;
  };
  /** Its own columns, and others with something in these rows. With only a cell or two in one of those, it says where they are. */
  const colsFor = (rows: number[]): Pick<ListPart, 'cols' | 'aside'> => {
    const cols = new Set<number>();
    const aside: ListPart['aside'] = [];
    for (const col of count(1, width).filter((c) => !isBeside(c))) {
      const has = rows.filter((row) => hasSome(tab, row, col));
      // Words that are alone in a row say what the rows below them are.
      const isLabel = (row: number) => !count(1, width).some((c) => c !== col && !isBeside(c) && hasSome(tab, row, c));
      if ((col >= from && col <= to) || has.length >= SOME || has.some(isLabel)) cols.add(col);
      else aside.push(...has.map((row) => ({ row, col })));
    }
    // A new column behind the last one has no heading yet.
    for (let col = to + 1; fresh.has(col) && !isBeside(col); col++) cols.add(col);
    return { cols, aside };
  };
  const its = count(head + 1, last);
  const stays = columns.item!;
  const parts: ListParts = { things: { is: 'things', head, rows: new Set([...its, ...freeFrom(last + 1, isUsed)]), ...colsFor(its), stays, list: { head, first: head + 1, last } } };
  if (planned.length) {
    const item = nameAt(tab, things, stays).toLowerCase();
    let top = planned[0].row - 1;
    while (top > last && String(cellIn(tab, top, stays)?.v ?? '').trim().toLowerCase() !== item) top--;
    const end = (roomTotals(tab, things)?.first ?? tab.cells.length + 1) - 1;
    const bottom = count(top + 1, end).findLast(isUsed) ?? top;
    const rows = count(top + 1, bottom);
    // It often has fewer columns than the list above it.
    const { cols, aside } = colsFor(rows);
    const used = [...cols].filter((col) => fresh.has(col) || [top, ...rows].some((row) => hasSome(tab, row, col)));
    parts.buy = { is: 'buy', head: top, rows: new Set([...rows, ...freeFrom(bottom + 1, isUsed)]), cols: new Set(used), aside, stays };
  }
  if (upkeep) {
    const cols = new Set(count(upkeep.first, upkeep.last));
    for (let col = upkeep.last + 1; fresh.has(col); col++) cols.add(col);
    const isTaken = (row: number) => [...cols].some((col) => hasSome(tab, row, col));
    // A row that is empty here is one of the list's, so it says nothing.
    const rows = count(upkeep.head + 1, tab.cells.length).filter(isTaken);
    const bottom = rows.at(-1) ?? upkeep.head;
    parts.upkeep = { is: 'upkeep', head: upkeep.head, rows: new Set([...rows, ...freeFrom(bottom + 1, isTaken)]), cols, aside: [], stays: upkeep.columns.item!, list: { head: upkeep.head, first: upkeep.head + 1, last: Math.max(bottom, upkeep.head + 1) } };
  }
  return parts;
}

// ---- rows ----

/**
 * Takes rows out of the list. What stands in them of the table beside it goes to the end of that table first, because it
 * can be about any other thing.
 */
export function removeThings(book: Book, tab: Tab, upkeep: Upkeep | null, runs: [first: number, last: number][]): TakenOut & { moved: number } {
  if (!upkeep) return { ...removeRuns(book, tab.name, runs), moved: 0 };
  const cols = count(upkeep.first, upkeep.last);
  const isTaken = (row: number) => cols.some((col) => hasSome(tab, row, col));
  const isOut = (row: number) => runs.some(([first, last]) => row >= first && row <= last);
  let free = Math.max(upkeep.head, ...count(1, tab.cells.length).filter(isTaken));
  const taken = runs.flatMap(([first, last]) => count(first, last)).filter(isTaken);
  const entries = taken.flatMap((row): TabEntry[] => {
    do free++;
    while (isOut(free));
    return cols.flatMap((col): TabEntry[] => {
      const c = cellIn(tab, row, col);
      if (!c) return [];
      const to = c.f !== undefined ? { f: shiftFormula(c.f, free - row, 0) } : c.v !== undefined ? { v: c.v } : null;
      return [{ row: free, col, to, look: lookIn(tab, row, col) }, { row, col, to: null }];
    });
  });
  return { ...removeRuns(enterCells(book, tab.name, entries), tab.name, runs), moved: taken.length };
}

// ---- what columns are called ----

/** The setting that says what the columns are called, such as "bought=Purchase Date". */
const settingFor = (book: Book): { row: number; col: number; text: string } | null => {
  const grid = settingsGrid(book);
  const rows = configRows(grid).filter((r) => r.type === 'setting' && r.key.toLowerCase() === 'asset_columns');
  const at = configPlaces(grid).value;
  return rows.length && at ? { row: rows[rows.length - 1].row, col: at, text: rows[rows.length - 1].value } : null;
};

/** The setting with another name for one of its columns. */
function withName(text: string, field: string, name: string): string {
  const its = text.split(';').map((p) => p.trim()).filter((p) => p && p.split('=')[0].trim().toLowerCase() !== field);
  return [...its, `${field}=${name}`].join('; ');
}

/** A word that the tool knows each column of the upkeep by. */
const KNOWN: Record<JobField, string> = { id: 'ID', item: 'Item', what: 'What', day: 'Date', cost: 'Cost', by: 'By', every: 'Again' };

/**
 * Gives a column of a list another name. The app and the tool find some of them by their name, so the app's settings go
 * along with that. When it can't be done, it says why.
 */
export function renameColumn(book: Book, tab: Tab, things: Things, parts: ListParts, is: PartName, col: number, name: string): Book | string {
  const part = parts[is]!;
  const said = name.replace(/\s+/g, ' ').trim();
  const at = (row: number, c = col, of = tab) => String(cellIn(of, row, c)?.v ?? '').trim();
  const old = at(part.head);
  if (said === old) return book;
  // What there is to buy has the same headings as the list.
  const twins = is === 'upkeep' ? [] : [parts.things, parts.buy].flatMap((p) => (p && p !== part && at(p.head) === old ? [p.head] : []));
  const cells = [part.head, ...twins].map((row) => ({ row, col }));
  const beside = tableBeside(tab, things);
  // The numbers of the things are under the same heading in both tables.
  if (beside?.columns.id && old) {
    const ids = [{ row: beside.head, col: beside.columns.id }, ...[...parts.things.cols].map((c) => ({ row: things.head, col: c }))].filter((c) => at(c.row, c.col) === old);
    if (ids.length === 2 && ids.some((c) => c.col === col)) cells.push(...ids.filter((c) => c.col !== col));
  }
  // One that is new looks like the heading before it.
  const like = (row: number) => (cellIn(tab, row, col) || !cellIn(tab, row, col - 1) ? {} : { look: lookIn(tab, row, col - 1) });
  let next = enterCells(book, tab.name, cells.map((c) => ({ ...c, to: said ? { v: said } : null, ...(c.col === col ? like(c.row) : {}) })));
  const field = cells.some((c) => c.row === things.head && c.col === col) ? Object.entries(things.columns).find(([, c]) => c === col)?.[0] : undefined;
  if (field) {
    if (!said) return 'The tool finds this column by its name, so it needs one.';
    if ([...parts.things.cols].some((c) => c !== col && at(things.head, c).toLowerCase() === said.toLowerCase())) return `Another column is called ${said} already, and the tool finds this one by its name.`;
    if (/[=;]/.test(said)) return 'This name goes in the app’s settings too, and there it can’t have = or ; in it.';
    const setting = settingFor(book);
    if (!setting) return 'The app finds this column by its name, and its settings have no row to change that in. AppConfig needs a setting asset_columns first.';
    next = enterCells(next, CONFIG_TAB, [{ row: setting.row, col: setting.col, to: { v: withName(setting.text, field, said) } }]);
  }
  const now = tableBeside(next.tabs.find((t) => t.name === tab.name)!, things);
  const isSame = beside ? now?.head === beside.head && now.first === beside.first && Object.entries(beside.columns).every(([is, c]) => now.columns[is as JobField] === c) : !now;
  if (!isSame) {
    const known = Object.entries(beside?.columns ?? {}).find(([, c]) => c === col)?.[0] as JobField | undefined;
    return is === 'upkeep' && known ? `The tool knows this column by a word in its name, such as “${KNOWN[known]}”. Keep that in it.` : `With ${said || 'no name'} here, the tool takes another column for a part of the upkeep.`;
  }
  return next;
}
