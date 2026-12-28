/**
 * Putting rows and columns into one of the other tabs, and taking them out. Every formula that looks there follows along,
 * as in a sheet, and so does what the app reads. Google gets the same rows and columns in the same places, one step after
 * the other, and until it has them they are put into every fresh copy again.
 */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import type { Book } from './book';
import { addStep, formulaAfter, lineAfter, rangeAfter, stepsOf, type LineStep } from './rowSteps';
import { cellName } from './sheetFormula';
import { asBefore, enterTab, placeOf, type TabEntry } from './tabEdit';
import { withShow } from './tabHidden';
import { cellIn, sameTyped, sizeOf, unknownIn, USUAL_WIDTH, widthOf, type Tab } from './tabs';
import { shiftFormula } from './xlsx';

type Cells = Tab['cells'];
const count = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

/** The rows of a tab after a step in it. A row in which nothing changes stays the same one. */
function cellsAfter(cells: Cells, { at, n, cols, isOut }: LineStep): Cells {
  if (!cols) return at > cells.length ? cells : [...cells.slice(0, at - 1), ...(isOut ? [] : count(0, n).map(() => [])), ...cells.slice(isOut ? at - 1 + n : at - 1)];
  return cells.map((line) => {
    if (line.length < at) return line;
    const next = [...line.slice(0, at - 1), ...(isOut ? [] : count(0, n).map(() => undefined)), ...line.slice(isOut ? at - 1 + n : at - 1)];
    while (next.length && !next.at(-1)) next.pop();
    return next;
  });
}

/** What a tab has by the number of a line, such as the widths of its columns, after a step in them. */
const byLine = <T>(all: Record<number, T>, step: LineStep): Record<number, T> =>
  Object.fromEntries(Object.entries(all).flatMap(([line, has]) => {
    const next = lineAfter(Number(line), step);
    return next === null ? [] : [[next, has]];
  }));

/** All tabs after a step in one of them. */
export function tabsAfter(tabs: Tab[], name: string, step: LineStep): Tab[] {
  const way = step.cols ? 'cols' : 'rows';
  return tabs.map((tab) => {
    const isIn = tab.name === name;
    const after = <T extends { f?: string }>(cell: T): T => {
      const f = cell.f && formulaAfter(cell.f, name, step, isIn);
      return f === cell.f ? cell : { ...cell, f };
    };
    // A row in which nothing changes stays the same one, so that it doesn't have to be written out again.
    const cells = tab.cells.map((line) => {
      const next = line.map((c) => c && after(c));
      return next.some((c, i) => c !== line[i]) ? next : line;
    });
    /** What the tab has by the name of a cell, once that moved. */
    const byCell = <T,>(all: Record<string, T>): [string, T][] => (!isIn ? Object.entries(all) : Object.entries(all).flatMap(([cell, has]) => {
      const { row, col } = placeOf(cell);
      const next = lineAfter(step.cols ? col : row, step);
      return next === null ? [] : [[cellName(step.cols ? row : next, step.cols ? next : col), has]];
    }));
    const { changed: was = {}, dressed: had = {}, ...rest } = tab;
    const [changed, dressed] = [byCell(was).map(([cell, typed]) => [cell, typed && after(typed)] as const), byCell(had)];
    const reach = (of: Tab['frozen']) => ({ ...of, [way]: rangeAfter(0, of[way], step)![1] });
    const next: Tab = {
      ...rest,
      cells: isIn ? cellsAfter(cells, step) : cells,
      ...(isIn
        ? {
            hidden: { ...tab.hidden, [way]: tab.hidden[way].flatMap((l) => lineAfter(l, step) ?? []) },
            frozen: reach(tab.frozen),
            ...(tab.stays ? { stays: reach(tab.stays) } : {}),
            ...(step.cols ? { widths: byLine(tab.widths, step), ...(tab.wide ? { wide: byLine(tab.wide, step) } : {}) } : {}),
          }
        : {}),
      ...(changed.length ? { changed: Object.fromEntries(changed) } : {}),
      ...(dressed.length ? { dressed: Object.fromEntries(dressed) } : {}),
    };
    return isIn && tab.show ? withShow(next, { ...tab.show, [way]: byLine(tab.show[way] ?? {}, step) }) : next;
  });
}

/** The app reads a part of some tabs, as its settings say. What that part is moves as well. `key` is the workbook that the tab is in. */
function settingsAfter(config: Tab, key: string, name: string, step: LineStep): Tab {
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
function doStep(book: Book, tab: Tab, step: LineStep): Book {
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
 * Puts empty rows or columns into a tab, from this one on, that look like the line `like`. A formula that the lines on
 * both sides of them have in common goes on in them, such as the years since something was bought, or a total.
 */
function insertLines(book: Book, name: string, at: number, n: number, like: number, cols: boolean): Book {
  const was = book.tabs.find((t) => t.name === name);
  const size = was && sizeOf(was.cells);
  // Past everything that there is, the lines are empty already.
  if (!size || at > (cols ? size.cols : size.rows)) return book;
  const next = doStep(book, was, { at, n, ...(cols ? { cols } : {}) });
  const tab = next.tabs.find((t) => t.name === name)!;
  /** `along` counts from one side of these lines to the other, and `across` along each of them. */
  const cell = (of: Tab, along: number, across: number) => (cols ? cellIn(of, across, along) : cellIn(of, along, across));
  const moved = (f: string, by: number) => (cols ? shiftFormula(f, 0, by) : shiftFormula(f, by, 0));
  const entries = count(1, cols ? size.rows : size.cols).flatMap((across): TabEntry[] => {
    const [before, behind] = [cell(tab, at - 1, across)?.f, cell(tab, at + n, across)?.f];
    const isShared = before !== undefined && behind === moved(before, n + 1) && !unknownIn(before)?.length;
    const s = cell(was, like, across)?.s;
    if (!isShared && !s) return [];
    return count(0, n).map((i) => ({ ...(cols ? { row: across, col: at + i } : { row: at + i, col: across }), to: isShared ? { f: moved(before, i + 1) } : null, look: was.looks[s ?? 0] }));
  });
  const width = widthOf(was, like);
  const wide = cols && width !== USUAL_WIDTH ? { wide: { ...tab.wide, ...Object.fromEntries(count(at, n).map((c) => [c, width])) } } : {};
  return { ...next, tabs: next.tabs.map((t) => (t === tab ? { ...enterTab(t, entries), ...wide } : t)) };
}

export const insertRows = (book: Book, name: string, at: number, n: number, like: number): Book => insertLines(book, name, at, n, like, false);
export const insertColumns = (book: Book, name: string, at: number, n: number, like: number): Book => insertLines(book, name, at, n, like, true);

const wordsOf = (cells: Cells[number]) => cells.flatMap((c) => (typeof c?.v === 'string' && c.f === undefined && c.v.trim() ? [c.v.trim().replace(/\s+/g, ' ')] : []));
const short = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

/** The first words in a row, to know it by. */
export const wordsIn = (tab: Tab, row: number): string => short(wordsOf(tab.cells[row - 1] ?? []).slice(0, 2).join(', '));

/** The first words in a column, which mostly are its heading. */
export const headingOf = (tab: Tab, col: number): string => short(wordsOf(tab.cells.map((line) => line[col - 1]))[0] ?? '');

/** What came of taking something out. `lost` are the cells whose formula looked at nothing else there, so that it has no answer now. */
export interface TakenOut {
  book: Book;
  lost: string[];
}

/** Lines from the first one of each run to its last. Every run is a step of its own, from the last one to the first, so that the others stay where they are until then. */
function removeLines(book: Book, name: string, runs: [first: number, last: number][], cols: boolean): TakenOut {
  let next = book;
  const steps: LineStep[] = [];
  for (const [at, last] of runs.toReversed()) {
    const tab = next.tabs.find((t) => t.name === name);
    const end = tab ? sizeOf(tab.cells)[cols ? 'cols' : 'rows'] : 0;
    if (!tab || at > end) continue;
    const had = cols ? headingOf(tab, at) : wordsIn(tab, at);
    const step: LineStep = { at, n: Math.min(last, end) - at + 1, ...(cols ? { cols } : {}), isOut: true, ...(had ? { had } : {}) };
    next = doStep(next, tab, step);
    steps.push(step);
  }
  if (!steps.length) return { book, lost: [] };
  const after = (line: number) => steps.reduce<number | null>((n, step) => n && lineAfter(n, step), line);
  const all = [...next.tabs, ...next.behind];
  const lost = [...book.tabs, ...book.behind].flatMap((t, i) => t.cells.flatMap((line, r) => line.flatMap((c, l) => {
    if (!c?.f || c.f.includes('#REF!')) return [];
    const isIn = t.name === name;
    const [row, col] = [isIn && !cols ? after(r + 1) : r + 1, isIn && cols ? after(l + 1) : l + 1];
    return row !== null && col !== null && cellIn(all[i], row, col)?.f?.includes('#REF!') ? [`${isIn ? '' : `${t.name} `}${cellName(row, col)}`] : [];
  })));
  return { book: next, lost };
}

export const removeRows = (book: Book, name: string, at: number, n: number): TakenOut => removeLines(book, name, [[at, at + n - 1]], false);
export const removeColumns = (book: Book, name: string, at: number, n: number): TakenOut => removeLines(book, name, [[at, at + n - 1]], true);
/** Takes out rows that aren't all next to each other, by the first and the last one of each run. */
export const removeRuns = (book: Book, name: string, runs: [first: number, last: number][]): TakenOut => removeLines(book, name, runs, false);

/** Makes columns of a tab this wide, in pixels. That is for the tool only, so a fresh copy doesn't change it. */
export const setWidths = (book: Book, name: string, widths: Record<number, number>): Book => ({ ...book, tabs: book.tabs.map((t) => (t.name === name ? { ...t, wide: { ...t.wide, ...widths } } : t)) });

/** How many cells of a tab are the same as here, with or without what was changed here. */
function alike(tab: Tab, mine: Tab, before: Tab): number {
  let n = 0;
  tab.cells.forEach((line, r) => line.forEach((c, i) => {
    if (c && (c.f !== undefined || c.v !== undefined) && [mine, before].some((t) => sameTyped(c, cellIn(t, r + 1, i + 1)))) n++;
  }));
  return n;
}

/** The steps that Google doesn't have yet. It has as many of them as make its cells the most like the ones here. */
function stepsLeft(theirs: Tab, mine: Tab): LineStep[] {
  const [rows, cols] = [stepsOf(mine.steps), stepsOf(mine.steps, true)];
  const before = asBefore(mine);
  let [best, most]: [LineStep[], number] = [[], -1];
  for (let r = rows.length; r >= 0; r--) {
    for (let c = cols.length; c >= 0; c--) {
      const left = [...rows.slice(r), ...cols.slice(c)];
      const same = alike(left.reduce((t, s) => tabsAfter([t], t.name, s)[0], theirs), mine, before);
      if (same > most) [best, most] = [left, same];
    }
  }
  return best;
}

/** The tabs of a fresh copy, with the rows and columns put in and taken out that Google doesn't have yet. What was in the new ones is for `keepTabs`. */
export function redoSteps({ tabs, behind }: Pick<Book, 'tabs' | 'behind'>, mine: Tab[]): Pick<Book, 'tabs' | 'behind'> {
  for (const tab of mine) {
    const theirs = tabs.find((t) => t.name === tab.name);
    const left = theirs && tab.steps && stepsLeft(theirs, tab);
    if (!left?.length) continue;
    for (const step of left) [tabs, behind] = [tabsAfter(tabs, tab.name, step), tabsAfter(behind, tab.name, step)];
    tabs = tabs.map((t) => (t.name === tab.name ? { ...t, steps: left } : t));
  }
  return { tabs, behind };
}
