/**
 * Putting rows into one of the other tabs, and taking them out. Every formula that looks there follows along, as in a
 * sheet, and so does what the app reads. Google gets the same rows in the same places, one step after the other, and
 * until it has them they are put into every fresh copy again.
 */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import type { Book } from './book';
import { addStep, formulaAfter, newRows, rangeAfter, rowAfter, type RowStep } from './rowSteps';
import { cellName } from './sheetFormula';
import { asBefore, enterTab, placeOf, type TabEntry } from './tabEdit';
import { cellIn, sameTyped, sizeOf, unknownIn, type Tab } from './tabs';
import { shiftFormula } from './xlsx';

const count = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

/** All tabs after a step in one of them. */
export function tabsAfter(tabs: Tab[], name: string, step: RowStep): Tab[] {
  return tabs.map((tab) => {
    const isIn = tab.name === name;
    const after = <T extends { f?: string }>(cell: T): T => {
      const f = cell.f && formulaAfter(cell.f, name, step, isIn);
      return f === cell.f ? cell : { ...cell, f };
    };
    // A row in which nothing changes stays the same one, so that it doesn't have to be written out again.
    let cells = tab.cells.map((line) => {
      const next = line.map((c) => c && after(c));
      return next.some((c, i) => c !== line[i]) ? next : line;
    });
    const { changed: was = {}, ...rest } = tab;
    const changed = Object.entries(was).flatMap(([cell, typed]) => {
      const { row, col } = placeOf(cell);
      const next = isIn ? rowAfter(row, step) : row;
      return next === null ? [] : [[cellName(next, col), typed && after(typed)] as const];
    });
    if (isIn && step.at <= cells.length) cells = step.isOut ? cells.filter((_, i) => rowAfter(i + 1, step) !== null) : [...cells.slice(0, step.at - 1), ...count(0, step.n).map(() => []), ...cells.slice(step.at - 1)];
    return {
      ...rest,
      cells,
      ...(isIn ? { hidden: { ...tab.hidden, rows: tab.hidden.rows.flatMap((r) => rowAfter(r, step) ?? []) }, frozen: { ...tab.frozen, rows: rangeAfter(0, tab.frozen.rows, step)![1] } } : {}),
      ...(changed.length ? { changed: Object.fromEntries(changed) } : {}),
    };
  });
}

/** The app reads some tabs from one row to another, as its settings say. Those rows move as well. `key` is the workbook that the tab is in. */
function settingsAfter(config: Tab, key: string, name: string, step: RowStep): Tab {
  const text = (row: number, col: number) => String(cellIn(config, row, col)?.v ?? '').trim();
  const head = Array.from(config.cells[0] ?? [], (_, i) => text(1, i + 1).toLowerCase());
  const [type, tab, range, workbook] = ['type', 'tab', 'header', 'value'].map((h) => head.indexOf(h) + 1);
  const entries = config.cells.flatMap((_, i): TabEntry[] => {
    const [row, was] = [i + 1, text(i + 1, range)];
    if (text(row, type).toLowerCase() !== 'dataset' || text(row, tab) !== name || text(row, workbook) !== key) return [];
    const next = formulaAfter(was, name, step, true);
    return next === was || next === '#REF!' ? [] : [{ row, col: range, to: { v: next } }];
  });
  return enterTab(config, entries);
}

/** Does a step in the whole book, and remembers it for Google. */
function doStep(book: Book, tab: Tab, step: RowStep): Book {
  const steps = addStep(tab.steps ?? [], step);
  const tabs = tabsAfter(book.tabs, tab.name, step).map(({ steps: had, ...t }): Tab => {
    const now = t.name === tab.name ? steps : had;
    return now?.length ? { ...t, steps: now } : t;
  });
  const next = { ...book, tabs, behind: tabsAfter(book.behind, tab.name, step) };
  const { within } = book;
  if (within) return within.settings ? { ...next, within: { ...within, settings: settingsAfter(within.settings, within.key, tab.name, step) } } : next;
  return { ...next, tabs: tabs.map((t) => (t.name === CONFIG_TAB && tab.name !== CONFIG_TAB ? settingsAfter(t, '', tab.name, step) : t)) };
}

/**
 * Puts empty rows into a tab, from this row on, that look like the row `like`. A formula that the row above them and the
 * row below have in common goes on in them, such as the years since something was bought.
 */
export function insertRows(book: Book, name: string, at: number, n: number, like: number): Book {
  const was = book.tabs.find((t) => t.name === name);
  // Below everything that there is, the rows are empty already.
  if (!was || at > was.cells.length) return book;
  const next = doStep(book, was, { at, n });
  const tab = next.tabs.find((t) => t.name === name)!;
  const entries = count(1, sizeOf(tab.cells).cols).flatMap((col): TabEntry[] => {
    const [above, below] = [cellIn(tab, at - 1, col)?.f, cellIn(tab, at + n, col)?.f];
    const isShared = above !== undefined && below === shiftFormula(above, n + 1, 0) && !unknownIn(above)?.length;
    const look = was.looks[cellIn(was, like, col)?.s ?? 0];
    return count(0, n).map((i) => ({ row: at + i, col, to: isShared ? { f: shiftFormula(above, i + 1, 0) } : null, look }));
  });
  return { ...next, tabs: next.tabs.map((t) => (t === tab ? enterTab(t, entries) : t)) };
}

/** The first words in a row, to know it by. */
export function wordsIn(tab: Tab, row: number): string {
  const words = (tab.cells[row - 1] ?? []).flatMap((c) => (typeof c?.v === 'string' && c.f === undefined && c.v.trim() ? [c.v.trim().replace(/\s+/g, ' ')] : []));
  const text = words.slice(0, 2).join(', ');
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/** Takes rows out of a tab. `lost` are the cells whose formula looked at nothing else there, so that it has no answer now. */
export function removeRows(book: Book, name: string, at: number, n: number): { book: Book; lost: string[] } {
  const tab = book.tabs.find((t) => t.name === name);
  if (!tab || at > tab.cells.length) return { book, lost: [] };
  const had = wordsIn(tab, at);
  const step: RowStep = { at, n: Math.min(n, tab.cells.length - at + 1), isOut: true, ...(had ? { had } : {}) };
  const next = doStep(book, tab, step);
  const all = [...next.tabs, ...next.behind];
  const lost = [...book.tabs, ...book.behind].flatMap((t, i) => t.cells.flatMap((line, r) => {
    const row = t.name === name ? rowAfter(r + 1, step) : r + 1;
    return row === null ? [] : line.flatMap((c, col) => (c?.f && !c.f.includes('#REF!') && cellIn(all[i], row, col + 1)?.f?.includes('#REF!') ? [`${t.name === name ? '' : `${t.name} `}${cellName(row, col + 1)}`] : []));
  }));
  return { book: next, lost };
}

/** How many cells of a tab are the same as here, with or without what was changed here. */
function alike(tab: Tab, mine: Tab, before: Tab): number {
  let n = 0;
  tab.cells.forEach((line, r) => line.forEach((c, i) => {
    if (c && (c.f !== undefined || c.v !== undefined) && [mine, before].some((t) => sameTyped(c, cellIn(t, r + 1, i + 1)))) n++;
  }));
  return n;
}

/** How many of the steps Google has by now: the number with which its rows are the most like the ones here. */
function stepsIn(theirs: Tab, mine: Tab): number {
  const steps = mine.steps ?? [];
  const before = asBefore(mine);
  let [best, most] = [steps.length, -1];
  for (let n = steps.length; n >= 0; n--) {
    const same = alike(steps.slice(n).reduce((t, s) => tabsAfter([t], t.name, s)[0], theirs), mine, before);
    if (same > most) [best, most] = [n, same];
  }
  return best;
}

/** The tabs of a fresh copy, with the rows put in and taken out that Google doesn't have yet. */
export function redoSteps({ tabs, behind }: Pick<Book, 'tabs' | 'behind'>, mine: Tab[]): Pick<Book, 'tabs' | 'behind'> {
  for (const tab of mine) {
    const theirs = tabs.find((t) => t.name === tab.name);
    const left = theirs && tab.steps?.slice(stepsIn(theirs, tab));
    if (!left?.length) continue;
    for (const step of left) [tabs, behind] = [tabsAfter(tabs, tab.name, step), tabsAfter(behind, tab.name, step)];
    // What is typed in the new rows is for `keepTabs`. This is what they look like.
    const looks = [...newRows(left)].flatMap((row) => Array.from(tab.cells[row - 1] ?? [], (c, i): TabEntry => ({ row, col: i + 1, to: null, look: tab.looks[c?.s ?? 0] })));
    tabs = tabs.map((t) => (t.name === tab.name ? { ...enterTab(t, looks), steps: left } : t));
  }
  return { tabs, behind };
}
