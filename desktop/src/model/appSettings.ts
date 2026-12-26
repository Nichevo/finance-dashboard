/**
 * What the app reads, by its settings as they are in the tool. Those are in a tab of the finance sheet, and the last copy
 * of Google says what the app found with them there. A change to them counts here straight away, and so does what they
 * name and what only the tool has.
 */
import { CONFIG_RANGE, CONFIG_TAB, headerRow, parseConfig, type AppConfig, type DatasetDef } from '../../../src/config/appConfig';
import { indexToCol, parseRange, quoteTab } from '../../../src/data/a1';
import { whyMissing } from '../../../src/data/load';
import { sliceGrid } from '../../../src/data/source';
import { asShown } from './asShown';
import { changedRows, columnFor, configPlaces, configRows, planHeadings, type ConfigRow, type Headings } from './appColumns';
import type { Book } from './book';
import type { AppPart } from './forApp';
import type { Calc } from './sheetCalc';
import { Fault } from './sheetFormula';
import { calcOf, textIn } from './tabCalc';
import { sizeOf, type Tab } from './tabs';
import { workbookIn } from './workbooks';

type Lists = Pick<Book, 'tabs' | 'behind' | 'google'>;

const read = new WeakMap<string[][], AppConfig>();
/** The settings in what was read of their tab. */
export function configOf(grid: string[][]): AppConfig {
  let config = read.get(grid);
  if (!config) read.set(grid, (config = parseConfig(grid)));
  return config;
}

const shown = new WeakMap<Tab, string[][]>();
/** What the app gets of the tab with its settings. */
function gridOf(tab: Tab, calc: () => Calc): string[][] {
  const had = shown.get(tab);
  if (had) return had;
  const hasFormulas = tab.cells.some((line) => line.some((c) => c?.f !== undefined));
  const grid = sliceGrid(textIn(tab, hasFormulas ? calc() : { value: () => null }), CONFIG_RANGE, 'ROWS');
  // What a formula comes to can change with any other tab.
  if (!hasFormulas) shown.set(tab, grid);
  return grid;
}

const NONE: string[][] = [];
/** What is in the tab with the app's settings, as the app gets it. It is empty without that tab. */
export function settingsGrid(book: Book, now = 0): string[][] {
  const tab = book.tabs.find((t) => t.name === CONFIG_TAB);
  return tab ? gridOf(tab, () => calcOf(book, now)) : NONE;
}

/** The app's settings as they are here. */
export const settingsIn = (book: Book): AppConfig => configOf(settingsGrid(book));

/** The tabs that the tool has figures of its own for. They aren't among the others. */
const isBehind = ({ behind }: Pick<Book, 'behind'>, tab: string) => behind.some((t) => t.name === tab);

/** What is in a row of a tab, up to the last cell with something in it. Null when there is nothing. */
function rowOf(book: Lists, name: string, row: number, calc: () => Calc): string[] | null {
  const tab = book.tabs.find((t) => t.name === name) ?? book.behind.find((t) => t.name === name);
  if (!tab?.cells[row - 1]) return null;
  const hasFormulas = tab.cells[row - 1].some((c) => c?.f !== undefined);
  const line = textIn(tab, hasFormulas ? calc() : { value: () => null }, { r0: row - 1, r1: row - 1 })[row - 1];
  const end = line.findLastIndex((t) => t !== '') + 1;
  return end ? line.slice(0, end) : null;
}

/** The rows that the settings of the app come from. When a key is there twice, the last one counts. */
export const rowsByKey = (rows: ConfigRow[], type: string): Map<string, ConfigRow> => new Map(rows.filter((r) => r.type === type).map((r) => [r.key, r]));

const sameSet = (a: DatasetDef | undefined, b: DatasetDef) => a?.tab === b.tab && a.range === b.range && a.workbook === b.workbook;

/** The headings that the app looks for its columns in, by tab. */
export function headingsFor(book: Book, { sheet }: AppPart, config: AppConfig, calc: () => Calc): (tab: string) => Headings | null {
  const theirs = configOf(sheet.configGrid);
  const done = new Map<string, Headings | null>();
  return (tab) => {
    if (!done.has(tab)) {
      const row = headerRow(config, tab);
      // What Google showed there is what the app goes by, for as long as it looks in the same row.
      const there = (isBehind(book, tab) && row === headerRow(theirs, tab) && sheet.headers[tab]) || rowOf(book, tab, row, calc);
      done.set(tab, there && (tab === book.google?.plan?.tab ? planHeadings(book, there) : { there, here: there }));
    }
    return done.get(tab)!;
  };
}

/** What a list has when nothing is known to be in it. */
export const nothingIn = (d: DatasetDef) => `nothing in ${d.tab}!${d.range} (check the tab name and range)`;
export const NOT_LOADED = 'the Finance Tool hasn’t read a copy of this workbook yet';

/** Whether something is in this part of a tab. */
function hasSomething(tab: Tab, range: string): boolean {
  const { c0 = 0, c1 = Infinity, r0 = 0, r1 = Infinity } = parseRange(`T!${range}`);
  return tab.cells.some((line, r) => r >= r0 && r <= r1 && line.some((c, i) => i >= c0 && i <= c1 && (c?.f !== undefined || (c?.v !== undefined && c.v !== ''))));
}

const last = new WeakMap<AppPart, { by: string; grid: string[][]; part: AppPart }>();

/**
 * What the app reads with the settings that are in the tool. What was read in Google stays what it was, for whoever puts
 * the tool's own figures in it, and columns that weren't read there have nothing yet. The very same comes back for as long
 * as nothing about it changes.
 */
export function partNow(book: Book, part: AppPart, now: number): AppPart {
  const tab = book.tabs.find((t) => t.name === CONFIG_TAB);
  if (!tab) return part;
  let made: Calc | undefined;
  const calc = () => (made ??= calcOf(book, now));
  const { sheet, from } = part;
  const theirs = configOf(sheet.configGrid);
  const grid = gridOf(tab, calc);
  const config = configOf(grid);
  const isChanged = changedRows(tab, configPlaces(grid));
  const rows = rowsByKey(configRows(grid), 'field');
  const headings = headingsFor(book, part, config, calc);

  const found: Record<string, string> = {};
  const missing: { key: string; reason: string }[] = [];
  for (const f of Object.values(config.fields)) {
    const at = headings(f.tab);
    const col = at ? columnFor(at, f.header, f.occurrence, isChanged(rows.get(f.key)?.row ?? 0)) : -1;
    if (col < 0) missing.push({ key: f.key, reason: whyMissing(config, f, at?.here) });
    else found[f.key] = `${quoteTab(f.tab)}!${indexToCol(col)}`;
  }
  const columns: Record<string, string[]> = {};
  const read = new Map(Object.entries(sheet.found).map(([key, at]) => [at, sheet.columns[key]]));
  for (const [key, at] of Object.entries(found)) if (isBehind(book, config.fields[key].tab) && read.has(at)) columns[key] = read.get(at)!;

  const had = new Map(theirs.datasets.map((d) => [d.key, d]));
  const datasets: AppPart['sheet']['datasets'] = {};
  const tabsOf = (key: string) => (key ? workbookIn(book, key)?.tabs : book.tabs);
  for (const d of config.datasets) {
    const [tabs, was] = [tabsOf(d.workbook), sheet.datasets[d.key]];
    const its = tabs?.find((t) => t.name === d.tab);
    const isKnown = !tabs || (d.workbook === '' && isBehind(book, d.tab));
    // Without the tab here, it is what was in Google, for as long as it is the same part of it.
    if (its ? hasSomething(its, d.range) : isKnown && was && sameSet(had.get(d.key), d)) datasets[d.key] = was && sameSet(had.get(d.key), d) ? was : [];
  }
  const sets = config.datasets.filter((d) => !datasets[d.key]).map((d) => ({ key: d.key, reason: from[d.workbook] ? nothingIn(d) : NOT_LOADED }));
  const headers = Object.fromEntries([...new Set(Object.values(config.fields).map((f) => f.tab))].map((t) => [t, headings(t)?.there ?? null]));

  const all = { headers, found, missing: [...missing, ...sets], datasets: Object.keys(datasets) };
  const by = JSON.stringify(all);
  const before = last.get(part);
  if (before?.by === by && (before.grid === grid || JSON.stringify(before.grid) === JSON.stringify(grid))) return before.part;
  const next = { from, sheet: { ...sheet, configGrid: grid, headers, columns, found, missing: all.missing, datasets } };
  last.set(part, { by, grid, part: next });
  return next;
}

/** A column of a tab as the app gets it, from the first row to the last one with something in it. */
export function columnIn(book: Book, tab: string, col: number, calc: Calc): string[] {
  const its = book.tabs.find((t) => t.name === tab);
  if (its) return textIn(its, calc, { c0: col - 1, c1: col - 1 }).map((line) => line[col - 1] ?? '');
  const behind = book.behind.find((t) => t.name === tab);
  const plan = book.google?.plan;
  const rows = Math.max(behind ? sizeOf(behind.cells).rows : 0, ...(plan?.tab === tab ? Object.values(plan.rows) : []));
  return Array.from({ length: rows }, (_, r) => {
    const v = calc.value(tab, r + 1, col);
    return v === null || v instanceof Fault ? '' : asShown(v, undefined);
  });
}
