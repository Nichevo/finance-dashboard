/** Changing the other tabs here: what is typed into their cells, and what of that isn't in Google yet. */
import type { Book } from './book';
import { fromDmy, fromSerial, fromYmd } from './dates';
import { isFundList } from './funds';
import { newLines, type LineStep } from './rowSteps';
import { PRICE } from './sheetCalc';
import { NotAFormula, partsOf, readFormula, cellName } from './sheetFormula';
import { FUNCTIONS } from './sheetFunctions';
import { numberIn } from './sheetValues';
import { cellIn, sameLook, sameTyped, type Tab, type TabCell, type Typed } from './tabs';
import { colNumber, type Look } from './xlsx';

export interface TabEntry {
  row: number;
  col: number;
  /** Undefined leaves what is in the cell as it is. */
  to?: Typed;
  /** Undefined leaves what the cell looks like as it is. */
  look?: Look;
}

const isPercent = (format = '') => format.includes('%');
const isDate = (format = '') => /[dy]/i.test(format.replace(/"[^"]*"|\[[^\]]*\]/g, ''));
const plain = (n: number) => String(Number(n.toPrecision(15)));
/** What a number with this format is, to know which ones can be added up. */
export const kindOf = (format?: string) => (isPercent(format) ? 'percent' : isDate(format) ? 'date' : 'number');

/** What a cell starts with when it is edited, the way that it would be typed. */
export function typedText(cell: TabCell | undefined, look: Look | undefined): string {
  if (cell?.f !== undefined) return `=${cell.f}`;
  const v = cell?.v;
  if (typeof v === 'number') {
    if (isPercent(look?.format)) return `${plain(v * 100)}%`;
    if (isDate(look?.format) && v % 1 === 0 && v > 0) return fromSerial(v).split('-').reverse().map(Number).join('/');
    return plain(v);
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  // What would be taken for something else gets an apostrophe in front, as in Google.
  return v !== undefined && typeof readTyped(v).v !== 'string' ? `'${v}` : (v ?? '');
}

/** Text in quotes and the name of a tab, or else a cell, a column or the name of a function. */
const NAMES = /"[^"]*"|'(?:[^']|'')*'|[A-Za-z_][\w.]*!|(?<![\w.$])(?:\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}(?:\$?\d+)?)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})(?![\w(.!$])|[A-Za-z_][\w.]*(?=\()/g;

/** A formula the way that Google writes it: in capitals, and with the brackets closed that are still open at its end. */
function tidy(f: string): string {
  const bare = f.replace(/"[^"]*"|'[^']*'/g, '');
  const closed = f + ')'.repeat(Math.max(0, bare.split('(').length - bare.split(')').length));
  return closed.replace(NAMES, (all) => (/^["']|!$/.test(all) ? all : all.toUpperCase()));
}

/**
 * What was typed into a cell, and what it looks like then when that says more than the cell did. Throws `NotAFormula`
 * with what is wrong with a formula. `hasPrices` is for tabs where the tool has prices for Google's function.
 */
export function readTyped(text: string, look?: Look, hasPrices = false): { v?: Exclude<TabCell['v'], undefined>; f?: string; look?: Look } {
  const t = text.trim();
  if (t.startsWith('=') && t.length > 1) {
    const f = tidy(t.slice(1).trim());
    for (const p of partsOf(readFormula(f))) {
      if (p.is === 'call' && !Object.hasOwn(FUNCTIONS, p.name) && !(hasPrices && (p.name === PRICE || isFundList(p)))) throw new NotAFormula(`The tool can’t work out ${p.name}.`);
    }
    return { f };
  }
  if (!t) return {};
  if (t.startsWith("'")) return { v: t.slice(1) };
  if (/^(true|false)$/i.test(t)) return { v: /^true$/i.test(t) };
  const n = numberIn(t);
  if (n === null) return { v: text };
  // In a cell with percentages, 5 is 5%.
  if (isPercent(look?.format)) return { v: t.endsWith('%') ? n : n / 100 };
  if (look?.format) return { v: n };
  const format = t.endsWith('%') ? (/\./.test(t) ? '0.00%' : '0%') : t.includes('$') ? '"$"#,##0.00' : fromYmd(t) || fromDmy(t) ? 'd/mm/yyyy' : undefined;
  return { v: n, ...(format ? { look: { ...look, format } } : {}) };
}

/** What these come to is of the same kind as what goes in, so dollars stay dollars. */
const ALIKE = new Set(['SUM', 'MIN', 'MAX', 'AVERAGE', 'MEDIAN', 'ABS', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'IF', 'IFERROR', 'EDATE', 'EOMONTH']);

/** How a new formula writes its number, when nothing says so yet: like the first cell that it looks at. */
export function formatOf(f: string, tabs: Tab[], name: string): string | undefined {
  const all = [...partsOf(readFormula(f))];
  if (all.some((p) => p.is === 'call' && !ALIKE.has(p.name))) return undefined;
  for (const p of all) {
    if (p.is !== 'cell' && p.is !== 'range') continue;
    const tab = tabs.find((t) => t.name.toLowerCase() === (p.tab ?? name).toLowerCase());
    const cell = p.is === 'cell' ? cellIn(tab, p.row, p.col) : cellIn(tab, p.top, p.left);
    const format = tab?.looks[cell?.s ?? 0]?.format;
    // The time between two days is no day.
    if (format) return isDate(format) && all.some((x) => x.is === 'sign' && x.sign === '-') ? undefined : format;
  }
  return undefined;
}

/** Puts these in the cells of a tab. The same tab comes back when nothing changes. */
export function enterTab(tab: Tab, entries: TabEntry[]): Tab {
  const cells = [...tab.cells];
  const looks = [...tab.looks];
  const changed: NonNullable<Tab['changed']> = { ...tab.changed };
  const dressed: NonNullable<Tab['dressed']> = { ...tab.dressed };
  const fresh = new Set<number>();
  let isNew = false;
  for (const { row, col, to, look } of entries) {
    const was = cellIn(tab, row, col);
    const s = look === undefined ? was?.s : numberOf(looks, look) || undefined;
    const isSame = to === undefined || sameTyped(was, to);
    if (isSame && s === was?.s) continue;
    isNew = true;
    while (cells.length < row) cells.push([]);
    if (!fresh.has(row)) {
      cells[row - 1] = [...cells[row - 1]];
      fresh.add(row);
    }
    const { s: _s, ...had } = was ?? {};
    const next: TabCell = { ...(isSame ? had : { ...(to?.f !== undefined ? { f: to.f } : {}), ...(to?.v !== undefined ? { v: to.v } : {}) }), ...(s ? { s } : {}) };
    if (Object.keys(next).length) cells[row - 1][col - 1] = next;
    else delete cells[row - 1][col - 1];
    const at = cellName(row, col);
    if (s !== was?.s) {
      dressed[at] ??= was?.s ?? 0;
      // It looks as in Google again.
      if (sameLook(looks[dressed[at]], looks[s ?? 0])) delete dressed[at];
    }
    if (isSame) continue;
    if (!(at in changed)) changed[at] = was && (was.f !== undefined || was.v !== undefined) ? { ...(was.f !== undefined ? { f: was.f } : {}), ...(was.v !== undefined ? { v: was.v } : {}) } : null;
    // Back to what Google has, so there is nothing to take there.
    else if (sameTyped(changed[at], to)) delete changed[at];
  }
  if (!isNew) return tab;
  const { changed: _c, dressed: _d, ...rest } = tab;
  return { ...rest, cells, looks: looks.length === tab.looks.length ? tab.looks : looks, ...(Object.keys(changed).length ? { changed } : {}), ...(Object.keys(dressed).length ? { dressed } : {}) };
}

/** The tab as Google still has it. */
export const asBefore = (tab: Tab): Tab => (tab.changed ? enterTab(tab, Object.entries(tab.changed).map(([cell, was]) => ({ ...placeOf(cell), to: was }))) : tab);

/** The number of a look in the list, where it is put when it isn't there yet. */
export function numberOf(looks: Look[], look: Look): number {
  const at = looks.findIndex((l) => sameLook(l, look));
  return at < 0 ? looks.push(look) - 1 : at;
}

/** The book with these typed into one of its other tabs. */
export function enterCells(book: Book, name: string, entries: TabEntry[]): Book {
  const tabs = book.tabs.map((t) => (t.name === name ? enterTab(t, entries) : t));
  return tabs.some((t, i) => t !== book.tabs[i]) ? { ...book, tabs } : book;
}

/** "B4" as its row and column. */
export function placeOf(cell: string): { row: number; col: number } {
  const [, letters, row] = cell.match(/^([A-Z]+)(\d+)$/)!;
  return { row: Number(row), col: colNumber(letters) };
}

/** A cell that was changed here and in the sheet. */
export interface TabClash {
  tab: string;
  cell: string;
  mine: Typed;
  google: Typed;
}

const typedIn = (tab: Tab, cell: string): Typed => {
  const { row, col } = placeOf(cell);
  const c = cellIn(tab, row, col);
  return c?.f !== undefined ? { f: c.f } : c?.v !== undefined ? { v: c.v } : null;
};

/** The tabs of a fresh copy, with what was changed here and isn't in it yet. Where both changed a cell, the sheet wins. */
export function keepTabs(fresh: Tab[], mine: Tab[]): { tabs: Tab[]; clashes: TabClash[] } {
  const clashes: TabClash[] = [];
  const own = new Map(mine.filter((t) => t.changed).map((t) => [t.name, t]));
  const tabs = fresh.map((theirs) => {
    const had = own.get(theirs.name);
    own.delete(theirs.name);
    if (!had) return theirs;
    const entries: TabEntry[] = [];
    for (const [cell, was] of Object.entries(had.changed!)) {
      const [to, google] = [typedIn(had, cell), typedIn(theirs, cell)];
      if (sameTyped(to, google)) continue;
      const { row, col } = placeOf(cell);
      if (sameTyped(was, google)) entries.push({ row, col, to });
      else clashes.push({ tab: theirs.name, cell, mine: to, google });
    }
    return enterTab(theirs, entries);
  });
  // One that isn't in the copy any more only stays for what was changed in it.
  return { tabs: [...tabs, ...own.values()], clashes };
}

/** Cells next to each other that go to Google in one go. */
export interface TabBlock {
  tab: string;
  /** The first one, such as "B4", and the last. */
  from: string;
  to: string;
  cells: number;
  text: string;
}

/** Something to do in Google with a whole tab. */
export type TabToDo =
  /** `tab` is what Google calls it until then. */
  | { is: 'rename'; tab: string; to: string }
  | { is: 'add'; tab: string; like?: string }
  | { is: 'remove'; tab: string };

export interface TabPaste {
  /** Tabs to add, rename and remove before anything else. */
  tabs: TabToDo[];
  /** Rows and columns to put in and to take out before anything is pasted, by tab. */
  lines: { tab: string; steps: LineStep[] }[];
  blocks: TabBlock[];
  /** Cells that were emptied here, by tab. */
  empty: { tab: string; cells: string[] }[];
}

/** Google doesn't have it, not even another tab that it is a copy of. So all of it has to be pasted there. */
export const isBlankThere = ({ made }: Tab) => !!made && !made.isThere && made.like === undefined;

/** What to do in Google with whole tabs. A copy is made of a tab by the name that it has by then, and before that one is removed. */
function tabsToDo({ tabs, gone }: Pick<Book, 'tabs' | 'gone'>): TabToDo[] {
  return [
    ...tabs.flatMap((t): TabToDo[] => (t.was === undefined ? [] : [{ is: 'rename', tab: t.was, to: t.name }])),
    ...tabs.flatMap((t): TabToDo[] => (t.made && !t.made.isThere ? [{ is: 'add', tab: t.name, ...(t.made.like === undefined ? {} : { like: t.made.like }) }] : [])),
    ...gone.map((tab): TabToDo => ({ is: 'remove', tab })),
  ];
}

/** What was changed in the other tabs and isn't in Google yet. Null when there is nothing. */
export function tabsForGoogle(book: Book): TabPaste | null {
  const out: TabPaste = { tabs: tabsToDo(book), lines: [], blocks: [], empty: [] };
  for (const tab of book.tabs) {
    const isBlank = isBlankThere(tab);
    if (tab.steps && !isBlank) out.lines.push({ tab: tab.name, steps: tab.steps });
    if (!tab.changed) continue;
    const places = Object.keys(tab.changed).map((cell) => ({ cell, ...placeOf(cell), is: typedIn(tab, cell) }));
    const empty = places.filter((p) => !p.is).map((p) => p.cell);
    if (empty.length) out.empty.push({ tab: tab.name, cells: empty });
    const full = new Map(places.filter((p) => p.is).map((p) => [p.cell, { ...p, isBetween: false }]));
    // Nothing is in a new row, column or tab yet, so what is empty between its cells can go along.
    const between = (some: { row: number; col: number }[]) => {
      const [rows, cols] = [some.map((p) => p.row), some.map((p) => p.col)];
      for (let row = Math.min(...rows); row <= Math.max(...rows); row++) {
        for (let col = Math.min(...cols); col <= Math.max(...cols); col++) {
          const cell = cellName(row, col);
          if (!full.has(cell)) full.set(cell, { cell, row, col, is: null, isBetween: true });
        }
      }
    };
    const those = [...full.values()];
    if (isBlank) between(those);
    else {
      for (const row of newLines(tab.steps)) between(those.filter((p) => p.row === row));
      for (const col of newLines(tab.steps, true)) between(those.filter((p) => p.col === col));
    }
    // A block goes as far down as it can, and then to the right for as long as every cell is there.
    for (const p of [...full.values()].sort((a, b) => a.col - b.col || a.row - b.row)) {
      if (!full.has(p.cell)) continue;
      let [bottom, right] = [p.row, p.col];
      while (full.has(cellName(bottom + 1, p.col))) bottom++;
      const rows = Array.from({ length: bottom - p.row + 1 }, (_, i) => p.row + i);
      while (rows.every((r) => full.has(cellName(r, right + 1)))) right++;
      const cols = Array.from({ length: right - p.col + 1 }, (_, i) => p.col + i);
      const lines = rows.map((r) => cols.map((c) => forPaste(typedText(cellIn(tab, r, c), tab.looks[cellIn(tab, r, c)?.s ?? 0]))).join('\t'));
      const cells = rows.flatMap((r) => cols.map((c) => cellName(r, c)));
      const gaps = cells.filter((c) => full.get(c)!.isBetween).length;
      for (const c of cells) full.delete(c);
      // A block of nothing but empty cells has nothing to say.
      if (gaps < cells.length) out.blocks.push({ tab: tab.name, from: p.cell, to: cellName(bottom, right), cells: cells.length - gaps, text: lines.join('\n') });
    }
  }
  return out.tabs.length || out.lines.length || out.blocks.length || out.empty.length ? out : null;
}

/** On one line, because a new line or a tab starts another cell. Dates go year first, so that no setting can swap the day and the month. */
const forPaste = (text: string) => (text.startsWith('=') ? text.replace(/\s*[\r\n\t]+\s*/g, ' ') : (fromDmy(text)?.replace(/-/g, '/') ?? text.replace(/[\r\n\t]+/g, ' ')));

/** Cells beside or under each other as one: "A11 to G12". */
export function spans(cells: string[]): string[] {
  const out: { top: number; bottom: number; left: number; right: number }[] = [];
  for (const { row, col } of cells.map(placeOf).sort((a, b) => a.row - b.row || a.col - b.col)) {
    const last = out[out.length - 1];
    if (last?.top === row && last.right === col - 1) last.right = col;
    else out.push({ top: row, bottom: row, left: col, right: col });
  }
  const blocks: typeof out = [];
  for (const line of out) {
    const above = blocks.find((b) => b.bottom === line.top - 1 && b.left === line.left && b.right === line.right);
    if (above) above.bottom = line.bottom;
    else blocks.push(line);
  }
  return blocks.map((b) => (b.top === b.bottom && b.left === b.right ? cellName(b.top, b.left) : `${cellName(b.top, b.left)} to ${cellName(b.bottom, b.right)}`));
}
