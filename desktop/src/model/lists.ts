/**
 * The lists in a tab, to sort them and to show only a part of them. That is about what is shown and nothing else: in the
 * sheet every row stays where it is, so no formula or total can go wrong. Rows and columns are counted from 1.
 */
import { asShown } from './asShown';
import { addMonths, MONTH_NAMES, toSerial } from './dates';
import { lineAfter, type LineStep } from './rowSteps';
import { partsFor, type Calc } from './sheetCalc';
import { Fault, partsOf, type One } from './sheetFormula';
import { numberIn } from './sheetValues';
import { kindOf } from './tabEdit';
import { hiddenHere } from './tabHidden';
import { cellIn, valueOf, type Tab } from './tabs';
import { colLetters, shiftFormula } from './xlsx';

/** Rows under each other without an empty one between them. */
export interface TabList {
  /** The row with the headings, or 0 when there is none. */
  head: number;
  /** The rows with something in the list. Totals above or below them don't count. */
  first: number;
  last: number;
}

/** What a column has to have for its row to be shown. All that is set here has to hold. */
export interface Rule {
  col: number;
  /** What was ticked, the way that cells show it. Capitals don't matter. */
  only?: string[];
  /** Words that are in it somewhere. */
  words?: string;
  /** The least and the most that it can be. */
  from?: number;
  to?: number;
}

export interface Sorting {
  col: number;
  /** From the last to the first, or from the most to the least. */
  isDown?: true;
}

/** How someone wants to see a list. */
export interface ListView {
  list: TabList;
  /** The headings, to find the list again once rows or columns came or went. */
  heads: string[];
  rules: Rule[];
  /** The last one that was chosen comes first. The others say what goes first when that is the same. */
  sorts: Sorting[];
}

/** A list the way that someone sees it. It stays like this while they type in it, until they choose something else. */
export interface Arranged extends ListView {
  /** The rows that are shown, in that order. */
  rows: number[];
  /** How many there are to show. */
  of: number;
}

type Reader = Pick<Calc, 'value'>;
type Said = { v: One; text: string };

/** What a cell shows. */
function sayIn(tab: Tab, calc: Reader, row: number, col: number): Said {
  const cell = cellIn(tab, row, col);
  const v = cell?.f === undefined ? (cell?.v ?? null) : calc.value(tab.name, row, col);
  return { v, text: v === null ? '' : asShown(valueOf(v), tab.looks[cell?.s ?? 0]?.format).trim() };
}

// ---- finding lists ----

/** The least rows that make a list. */
const LEAST = 2;

/** Whether the first or the last row adds up others of the list, in a column where the others don't do that. */
function isTotal(tab: Tab, row: number, first: number, last: number): boolean {
  const next = row === first ? row + 1 : row - 1;
  /** With a range that has at least two others in it, or with half of them by name. */
  const addsUp = (r: number, col: number) => {
    const f = cellIn(tab, r, col)?.f;
    const parts = f === undefined ? null : partsFor(f);
    const named = new Set<number>();
    for (const p of parts ? partsOf(parts) : []) {
      if ((p.is !== 'cell' && p.is !== 'range') || (p.tab && p.tab.toLowerCase() !== tab.name.toLowerCase())) continue;
      if (p.is === 'cell') {
        if (p.row !== r && p.row >= first && p.row <= last) named.add(p.row);
        continue;
      }
      const [top, bottom] = [Math.max(first, p.top), Math.min(last, p.bottom)];
      if (bottom - top + 1 - (r >= top && r <= bottom ? 1 : 0) >= LEAST) return true;
    }
    return named.size >= LEAST && named.size * 2 >= last - first;
  };
  return (tab.cells[row - 1] ?? []).some((c, i) => {
    if (c?.f === undefined || !addsUp(row, i + 1)) return false;
    // A running total goes on in the same way from the one beside it.
    const beside = cellIn(tab, next, i + 1)?.f;
    if (beside !== undefined && shiftFormula(beside, row - next, 0) === c.f) return false;
    let n = 0;
    for (let r = first; r <= last; r++) if (r !== row && addsUp(r, i + 1)) n++;
    return n * 2 < last - first;
  });
}

/** The lists of a tab, from top to bottom. When it is known already what the list is, that is the only one. */
export function listsIn(tab: Tab, calc: Reader, own?: TabList): TabList[] {
  if (own) return [own];
  const lines = tab.cells.map((line, r) => Array.from(line ?? [], (c, i) => (c ? sayIn(tab, calc, r + 1, i + 1) : null)));
  const used = lines.map((line) => line.flatMap((s, i) => (s?.text ? [i + 1] : [])));
  const lists: TabList[] = [];
  for (let from = 1; from <= used.length; from++) {
    if (!used[from - 1].length) continue;
    let to = from;
    while (used[to]?.length) to++;
    const list = listIn(tab, lines, used, from, to);
    if (list) lists.push(list);
    from = to;
  }
  return lists;
}

/** The list in these rows, which all have something in them. */
function listIn(tab: Tab, lines: (Said | null)[][], used: number[][], from: number, to: number): TabList | null {
  const isWords = (row: number) => used[row - 1].every((col) => typeof lines[row - 1][col - 1]!.v === 'string');
  /** The columns that have something from this row on. */
  const wide = (row: number) => new Set(used.slice(row - 1, to).flat()).size;
  const isHead = (row: number) => {
    const [n, all] = [used[row - 1].length, wide(row + 1)];
    if (!isWords(row)) return false;
    if (n >= 2) return n * 2 > all;
    // One word above a column of others is a heading when it looks like one.
    const [mine, next] = [row, row + 1].map((r) => tab.looks[cellIn(tab, r, used[row - 1][0])?.s ?? 0]);
    return all === 1 && used[row][0] === used[row - 1][0] && ((!!mine?.bold && !next?.bold) || mine?.fill !== next?.fill);
  };
  // Titles, totals and a few figures can stand above the headings. Those have less in them, and there are fewer of them.
  let [head, most] = [0, 0];
  for (let row = from; !head && row - from <= to - row - 1; row++) {
    if (used[row - 1].length > most && isHead(row)) head = row;
    most = Math.max(most, used[row - 1].length);
  }
  let [first, last] = [head ? head + 1 : from, to];
  // A title above a list without headings.
  while (!head && first < last && used[first - 1].length === 1 && isWords(first) && wide(first + 1) > 1 && used[first].length > 1) first++;
  while (last - first >= LEAST && isTotal(tab, last, first, last)) last--;
  while (last - first >= LEAST && isTotal(tab, first, first, last)) first++;
  return last - first + 1 >= LEAST ? { head, first, last } : null;
}

const topOf = (list: TabList) => list.head || list.first;

/** The list that a cell is about: the one that it is in, or the nearest one with something in that column. Without a row, the longest. */
export function listFor(tab: Tab, calc: Reader, lists: TabList[], row: number | null, col: number): TabList | null {
  const has = lists.filter((l) => {
    for (let r = topOf(l); r <= l.last; r++) if (cellIn(tab, r, col) && sayIn(tab, calc, r, col).text) return true;
    return false;
  });
  const isIn = lists.find((l) => row !== null && row >= topOf(l) && row <= l.last);
  if (isIn) return has.includes(isIn) ? isIn : null;
  const score = (l: TabList) => (row === null ? l.first - l.last : row < topOf(l) ? topOf(l) - row : row - l.last);
  return has.reduce<TabList | null>((best, l) => (!best || score(l) < score(best) ? l : best), null);
}

/** What a column of a list is called. A list without headings can go on below one that has them, with an empty row between them. */
export function columnName(tab: Tab, calc: Reader, lists: TabList[], list: TabList, col: number): string {
  const head = list.head || (lists.find((l) => l.last === list.first - 2)?.head ?? 0);
  return (head && sayIn(tab, calc, head, col).text.replace(/\s+/g, ' ')) || `Column ${colLetters(col)}`;
}

/** The headings of a list, by column. */
export const headsOf = (tab: Tab, calc: Reader, { head }: TabList): string[] => (head ? Array.from(tab.cells[head - 1] ?? [], (_, i) => sayIn(tab, calc, head, i + 1).text) : []);

// ---- what is in a column ----

export type ColumnKind = 'text' | ReturnType<typeof kindOf>;

export interface ListColumn {
  col: number;
  kind: ColumnKind;
  /** The format of most of its numbers. */
  format?: string;
  /** Everything in it once, in order, with how many rows have it. What is empty comes last, without a text. */
  values: { text: string; key: string; n: number }[];
}

export const keyOf = (text: string) => text.toLowerCase();

/** What a column of a list mostly has. */
function kindIn(tab: Tab, all: { row: number; is: Said }[], col: number): Pick<ListColumn, 'kind' | 'format'> {
  const formats = new Map<string, number>();
  let [numbers, others] = [0, 0];
  for (const { row, is } of all) {
    if (typeof is.v === 'number') {
      const format = tab.looks[cellIn(tab, row, col)?.s ?? 0]?.format ?? '';
      formats.set(format, (formats.get(format) ?? 0) + 1);
      numbers++;
    } else if (is.text && !(is.v instanceof Fault)) others++;
  }
  if (!numbers || others > numbers) return { kind: 'text' };
  const [format] = [...formats].reduce((a, b) => (b[1] > a[1] ? b : a));
  return { kind: kindOf(format), ...(format ? { format } : {}) };
}

const count = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
/** Without the rows that are out of sight anyway. */
const rowsIn = (tab: Tab, { first, last }: TabList) => {
  const hidden = hiddenHere(tab, 'rows');
  return count(first, last).filter((row) => !hidden.has(row));
};
const allIn = (tab: Tab, calc: Reader, list: TabList, col: number) => rowsIn(tab, list).map((row) => ({ row, is: sayIn(tab, calc, row, col) }));

export const kindOfColumn = (tab: Tab, calc: Reader, list: TabList, col: number) => kindIn(tab, allIn(tab, calc, list, col), col);

/** Says what goes first: what a column mostly has before the rest, then what can't be worked out, and what is empty last of all. */
function sorter(kind: ColumnKind, isDown: boolean) {
  const words = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const rank = ({ v, text }: Said) => (!text ? 3 : v instanceof Fault ? 2 : (typeof v === 'number') === (kind !== 'text') ? 0 : 1);
  return (a: Said, b: Said) => {
    const by = rank(a) - rank(b);
    if (by) return by;
    const is = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : words.compare(a.text, b.text);
    return isDown ? -is : is;
  };
}

/** What there is to choose from in a column. With rules for the other columns, only what is in the rows that those leave. */
export function columnIn(tab: Tab, calc: Reader, list: TabList, col: number, rules: Rule[] = []): ListColumn {
  const all = allIn(tab, calc, list, col);
  const { kind, format } = kindIn(tab, all, col);
  const left = new Set(rowsWith(tab, calc, list, rules.filter((r) => r.col !== col)));
  const seen = new Map<string, { is: Said; n: number }>();
  for (const { row, is } of all) {
    if (!left.has(row)) continue;
    const had = seen.get(keyOf(is.text));
    if (had) had.n++;
    else seen.set(keyOf(is.text), { is, n: 1 });
  }
  const by = sorter(kind, false);
  const values = [...seen].sort((a, b) => by(a[1].is, b[1].is)).map(([key, { is, n }]) => ({ text: is.text, key, n }));
  return { col, kind, ...(format ? { format } : {}), values };
}

// ---- only some of the rows ----

export const hasRule = ({ only, words, from, to }: Omit<Rule, 'col'>) => !!only || !!words?.trim() || from !== undefined || to !== undefined;

/** Whether a text has all of these words in it somewhere. */
export const hasWords = (text: string, words = '') => words.toLowerCase().split(/\s+/).every((w) => text.toLowerCase().includes(w));

/** The rows of a list that every rule lets through. */
function rowsWith(tab: Tab, calc: Reader, list: TabList, rules: Rule[]): number[] {
  const all = rules.filter(hasRule).map((r) => ({ ...r, ticked: r.only && new Set(r.only.map(keyOf)) }));
  return rowsIn(tab, list).filter((row) => all.every(({ col, ticked, words, from = -Infinity, to = Infinity }) => {
    const { v, text } = sayIn(tab, calc, row, col);
    if (ticked && !ticked.has(keyOf(text))) return false;
    if (words?.trim() && !hasWords(text, words.trim())) return false;
    if (from === -Infinity && to === Infinity) return true;
    if (typeof v !== 'number') return false;
    // A day with a time is still that day.
    const n = kindOf(tab.looks[cellIn(tab, row, col)?.s ?? 0]?.format) === 'date' ? Math.floor(v) : v;
    return n >= from && n <= to;
  }));
}

/** The rows of a list that are asked for, in the order that is asked for. */
export function arrange(tab: Tab, calc: Reader, view: ListView): Arranged {
  const { list, rules, sorts } = view;
  const rows = rowsWith(tab, calc, list, rules);
  const by = sorts.map(({ col, isDown }) => {
    const all = allIn(tab, calc, list, col);
    const [says, compare] = [new Map(all.map((x) => [x.row, x.is])), sorter(kindIn(tab, all, col).kind, !!isDown)];
    return (a: number, b: number) => compare(says.get(a)!, says.get(b)!);
  });
  if (by.length) rows.sort((a, b) => by.reduce((n, f) => n || f(a, b), 0) || a - b);
  return { ...view, rows, of: rowsIn(tab, list).length };
}

/** The rows of a tab with those of the list in their place, or without the ones that aren't asked for. */
export function shownWith(all: number[], { list: { first, last }, rows }: Pick<Arranged, 'list' | 'rows'>): number[] {
  const there = new Set(all);
  return [...all.filter((r) => r < first), ...rows.filter((r) => there.has(r)), ...all.filter((r) => r > last)];
}

/** Whether these rows are all next to each other in the sheet, in whatever order they are shown. */
export const areTogether = (rows: number[]) => Math.max(...rows) - Math.min(...rows) === rows.length - 1;

/** Rows as the runs that they make in the sheet, from the first one to the last. */
export function runsOf(rows: number[]): [first: number, last: number][] {
  const runs: [number, number][] = [];
  for (const row of [...rows].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run && row === run[1] + 1) run[1] = row;
    else runs.push([row, row]);
  }
  return runs;
}

// ---- when rows and columns come and go ----

/**
 * The same view after rows or columns were put in or taken out here. A new row is shown beside the one that it was put
 * next to, also when it doesn't have what is asked for. `beside` is that row, by its number before.
 */
export function arrangedAfter(view: Arranged, step: LineStep, beside?: { row: number; isBehind: boolean }): Arranged | null {
  if (step.cols) {
    const moved = <T extends { col: number }>(all: T[]) => all.flatMap((x) => (lineAfter(x.col, step) === null ? [] : [{ ...x, col: lineAfter(x.col, step)! }]));
    const heads = [...view.heads];
    if (heads.length >= step.at) heads.splice(step.at - 1, step.isOut ? step.n : 0, ...(step.isOut ? [] : Array<string>(step.n).fill('')));
    const [rules, sorts] = [moved(view.rules), moved(view.sorts)];
    return rules.length || sorts.length ? { ...view, heads, rules, sorts } : null;
  }
  const { head, first, last } = view.list;
  const isIn = !step.isOut && step.at >= first && step.at <= last + 1 && !!beside && view.rows.includes(beside.row);
  const top = isIn && step.at === first ? first : (lineAfter(first, step) ?? step.at);
  const end = isIn ? last + step.n : (lineAfter(last, step) ?? step.at - 1);
  if (end < top) return null;
  const came = isIn ? count(step.at, step.at + step.n - 1) : [];
  const rows = view.rows.flatMap((row) => {
    const now = lineAfter(row, step);
    const kept = now === null ? [] : [now];
    return beside?.row !== row ? kept : beside.isBehind ? [...kept, ...came] : [...came, ...kept];
  });
  const list = { head: head && (lineAfter(head, step) ?? 0), first: top, last: end };
  return { ...view, list, heads: list.head ? view.heads : [], rows, of: view.of + (end - top) - (last - first) };
}

/** Finds the list of a view in the tab as it is now, by its headings, and its columns too. Null when it isn't there any more. */
export function viewIn(tab: Tab, calc: Reader, view: ListView, own?: TabList): ListView | null {
  const lists = listsIn(tab, calc, own);
  const was = view.list;
  if (!view.heads.some(Boolean)) {
    const list = lists.find((l) => !l.head && l.first <= was.last && l.last >= was.first);
    return list ? { ...view, list } : null;
  }
  // The second column with the same heading is the second one again.
  const named = (heads: string[]) => {
    const seen = new Map<string, number>();
    return heads.map((h) => {
      const key = keyOf(h);
      seen.set(key, (seen.get(key) ?? 0) + 1);
      return key && `${key} ${seen.get(key)}`;
    });
  };
  const old = named(view.heads);
  const all = lists.filter((l) => l.head).map((list) => {
    const heads = headsOf(tab, calc, list);
    const now = named(heads);
    return { list, heads, now, same: old.filter((h) => h && now.includes(h)).length };
  });
  const best = all.reduce<(typeof all)[number] | null>((a, b) => (!a || b.same > a.same || (b.same === a.same && Math.abs(b.list.head - was.head) < Math.abs(a.list.head - was.head)) ? b : a), null);
  if (!best || best.same * 2 < old.filter(Boolean).length) return null;
  const isSame = best.list.head === was.head && old.every((h, i) => !h || best.now[i] === h || !best.now.includes(h));
  const moved = <T extends { col: number }>(some: T[]) => some.flatMap((x) => {
    const col = isSame ? x.col : best.now.indexOf(old[x.col - 1] || '-') + 1;
    return col ? [{ ...x, col }] : [];
  });
  const [rules, sorts] = [moved(view.rules), moved(view.sorts)];
  return rules.length || sorts.length ? { list: best.list, heads: best.heads, rules, sorts } : null;
}

// ---- days that are typed ----

/** What is typed as the first or the last day: a day, a month such as "Oct 2026", or a year. Null when it isn't one. */
export function dayIn(text: string, isLast: boolean): number | null {
  const t = text.trim();
  const [, word, digits, year] = t.match(/^(?:([a-z]{3,9})\.?\s+|(\d{1,2})\/)?((?:19|20)\d\d)$/i) ?? [];
  if (!year) return numberIn(t) !== null && /[/-]/.test(t) ? numberIn(t) : null;
  const n = word ? MONTH_NAMES.findIndex((m) => m.toLowerCase().startsWith(word.toLowerCase())) + 1 : Number(digits ?? 0);
  if ((word || digits) && (n < 1 || n > 12)) return null;
  const month = `${year}-${String(n || (isLast ? 12 : 1)).padStart(2, '0')}`;
  return isLast ? toSerial(`${addMonths(month, 1)}-01`) - 1 : toSerial(`${month}-01`);
}
