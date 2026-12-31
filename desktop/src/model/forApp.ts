/**
 * What the finance app needs, in the way that it reads the Google sheet: which cells those are is in the sheet's own
 * settings tab. Everything that the tool works out itself is put in new. That is all there is, once it has a copy of each
 * workbook that the app reads. What is in one that it only knows from before stays as it was then.
 */
import { CONFIG_TAB, type AppConfig } from '../../../src/config/appConfig';
import { parseRange, quoteTab } from '../../../src/data/a1';
import { buildLedger, type Ledger } from '../../../src/data/ledger';
import { readHoldings } from '../../../src/model/invest';
import { readTable, readTopCompanies } from '../../../src/model/portfolio';
import { researchCompanies, type ResearchCompany } from '../../../src/model/watchlist';
import { fingerprint, loadSheet, type SheetData } from '../../../src/data/load';
import { sliceGrid, type SheetSource } from '../../../src/data/source';
import type { CopyOf, SheetCopy, ToolCopy } from '../../../src/data/toolCopy';
import { planHeaders, type Plan } from '../../../src/model/future';
import { keepPlan, KEPT_PLAN, onTrack, writeKept, type KeptPlan, type OnTrack } from '../../../src/model/onTrack';
import { planOf } from '../../../src/model/planOf';
import { withOwnColumns } from './appColumns';
import { columnIn, configOf, NOT_LOADED, nothingIn } from './appSettings';
import { asShown } from './asShown';
import { rowMonth, type Book, type Role, type Txn } from './book';
import { MONTH_NAMES } from './dates';
import { figuresOf } from './figures';
import { canEnterIn } from './fromPhone';
import { worthsOf } from './holdings';
import { planCells, planPlaces } from './ownCells';
import { googleNames } from './shape';
import { KINDS } from './statements';
import { pricesFor } from './googlePrices';
import { localDay, type Prices } from './prices';
import type { Calc } from './sheetCalc';
import { calcOf, sheetTime, textIn } from './tabCalc';
import type { Tab } from './tabs';
import { inside, workbookIn } from './workbooks';
import type { Workbook } from './xlsx';

/**
 * What the app reads, as it was in the last copies of the workbooks. With the settings that the tool has now it comes from
 * `partNow`, and that is what everything goes by that puts the tool's own figures in it.
 */
export interface AppPart {
  from: Record<string, CopyOf>;
  sheet: SheetCopy;
}

/** A workbook that the app reads. */
export interface AppWorkbook {
  /** '' is the finance sheet. The others go by the setting that has their link. */
  key: string;
  /** Tabs that the app reads there. */
  tabs: string[];
  from?: CopyOf;
}

/** Gives the app's own reading code the cells of a downloaded workbook, the way that Google shows them. */
export function sourceOf(wb: Workbook): SheetSource {
  const shown = new Map<string, string[][] | null>();
  const textOf = (tab: string) => {
    if (!shown.has(tab)) {
      const grid = wb.sheet(tab);
      const rows: string[][] | null = grid && Array.from({ length: grid.lastRow }, () => []);
      if (grid) for (const [r, c, cell] of grid.cells()) rows![r - 1][c - 1] = asShown(cell.v, grid.format(r, c));
      shown.set(tab, rows);
    }
    return shown.get(tab)!;
  };
  return {
    tabs: async () => wb.names,
    batchGet: async (ranges, dimension) =>
      ranges.map((range) => {
        const rows = textOf(parseRange(range).tab);
        return rows ? sliceGrid(rows, range, dimension) : [];
      }),
  };
}

const others = (config: AppConfig) => [...new Set(config.datasets.map((d) => d.workbook))].filter((w) => w !== '');

/** The workbooks that the app reads, and which of them the tool has seen a copy of. */
export function workbooksOf({ from, sheet }: AppPart): AppWorkbook[] {
  const config = configOf(sheet.configGrid);
  const tabsOf = (key: string) => [...new Set(config.datasets.filter((d) => d.workbook === key).map((d) => d.tab))];
  return ['', ...others(config)].map((key) => ({ key, tabs: tabsOf(key), from: from[key] }));
}

/** Which of the other workbooks this is, by its tabs. Undefined when it is none of them. */
export function workbookOf(part: AppPart | null, wb: Workbook): string | undefined {
  if (!part || wb.names.includes(CONFIG_TAB)) return undefined;
  const [best] = workbooksOf(part)
    .filter((w) => w.key !== '')
    .map((w) => ({ ...w, there: w.tabs.filter((t) => wb.names.includes(t)).length }))
    .sort((a, b) => b.there / b.tabs.length - a.there / a.tabs.length);
  // A tab that has another name now is reported as missing. With fewer than half of them it is some other workbook.
  return best && best.there * 2 >= best.tabs.length ? best.key : undefined;
}

const sealed = (sheet: Omit<SheetCopy, 'signature'>): SheetCopy => ({ ...sheet, signature: fingerprint(JSON.stringify([sheet.configGrid, sheet.columns, sheet.datasets, sheet.missing])) });

/** What is left out for the app's own list of what is missing. */
function withMissing(config: AppConfig, sheet: SheetCopy, from: AppPart['from']): SheetCopy {
  const sets = new Set(config.datasets.map((d) => d.key));
  const missing = [
    ...sheet.missing.filter((m) => !sets.has(m.key)),
    ...config.datasets.filter((d) => !sheet.datasets[d.key]).map((d) => ({ key: d.key, reason: from[d.workbook] ? nothingIn(d) : NOT_LOADED })),
  ];
  return sealed({ ...sheet, missing });
}

/**
 * Takes what the app needs out of a copy of one of its workbooks. Null when this isn't one of them. The finance sheet
 * comes first, because it says what the app reads in the others. `key` is the workbook that it is, when that is known
 * from settings that Google doesn't have yet.
 */
export async function readForApp(part: AppPart | null, wb: Workbook, of: CopyOf, key = workbookOf(part, wb)): Promise<AppPart | null> {
  const source = sourceOf(wb);
  if (wb.names.includes(CONFIG_TAB)) {
    const { config, configGrid, headers, columns, found, missing, datasets } = await loadSheet(source, () => new Date(of.at));
    // What came from the other workbooks is still there, as long as the app still reads it.
    const kept = config.datasets.flatMap((d) => (d.workbook && part?.from[d.workbook] && part.sheet.datasets[d.key] ? [[d.key, part.sheet.datasets[d.key]] as const] : []));
    const from = { ...part?.from, '': of };
    return { from, sheet: withMissing(config, { configGrid: configGrid!, headers: headers!, columns, found, missing, datasets: { ...datasets, ...Object.fromEntries(kept) }, signature: '' }, from) };
  }
  if (!part || !key) return null;
  const config = configOf(part.sheet.configGrid);
  const sets = config.datasets.filter((d) => d.workbook === key);
  const grids = await source.batchGet(sets.map((d) => `${quoteTab(d.tab)}!${d.range}`), 'ROWS');
  const datasets = { ...part.sheet.datasets };
  sets.forEach((d, i) => {
    if (grids[i].length) datasets[d.key] = grids[i];
    else delete datasets[d.key];
  });
  const from = { ...part.from, [key]: of };
  return { from, sheet: withMissing(config, { ...part.sheet, datasets }, from) };
}

/** A number for the app to read. Never with an "e" in it, which it doesn't know. */
const written = (n: number | undefined) => (n === undefined || !Number.isFinite(n) ? '' : n.toFixed(6).replace(/\.?0+$/, '').replace(/^-0$/, '0'));
/** "Oct/2026" */
const monthText = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1].slice(0, 3)}/${month.slice(0, 4)}`;

/** A row of the planning tab as the app gets it. `was` is the row that it has in the copy of the sheet. */
interface Row {
  is: 'month' | 'year' | 'budget' | 'other';
  when: string;
  was?: number;
}

interface Column {
  field: string;
  /** Counted from 1. */
  col: number;
}

/** The app's columns that are in this tab. */
function columnsIn(tab: string, { found }: SheetCopy): Column[] {
  return Object.entries(found).flatMap(([field, at]) => {
    const p = parseRange(at);
    return p.tab === tab && p.c0 !== undefined ? [{ field, col: p.c0 + 1 }] : [];
  });
}

/** The months, years and budgets that the sheet has, and those that were added here. */
function rowsOf(config: AppConfig, sheet: SheetCopy, months: string[], budgets: string[]): Row[] | null {
  const ledger = buildLedger({ ...sheet, config, loadedAt: '' } as SheetData);
  const labels = sheet.columns[config.settings.month_field] ?? [];
  if (!ledger.months.length) return null;
  const were = new Map(ledger.months.map((m) => [`${m.year}-${String(m.month).padStart(2, '0')}`, m.row]));
  const all = [...new Set([...were.keys(), ...months])].sort();
  const years = new Map(ledger.years.map((y) => [String(y.year), y.row]));
  const goals = new Map(ledger.goals.map((y) => [String(y.year), y.row]));
  const marker = (text: string): Row[] => {
    const at = labels.findIndex((l) => text && (l ?? '').trim().toLowerCase() === text.trim().toLowerCase());
    return at < 0 ? [] : [{ is: 'other', when: '', was: at }];
  };
  const listed = (is: Row['is'], had: Map<string, number>, more: string[]) => [...new Set([...had.keys(), ...more])].sort().map((when): Row => ({ is, when, was: had.get(when) }));
  return [
    ...Array.from({ length: Math.min(...were.values()) }, (_, was): Row => ({ is: 'other', when: '', was })),
    ...all.map((when): Row => ({ is: 'month', when, was: were.get(when) })),
    ...marker(config.settings.years_marker),
    ...(years.size ? listed('year', years, all.map((m) => m.slice(0, 4))) : []),
    ...marker(config.settings.goals_marker),
    ...(goals.size ? listed('budget', goals, budgets) : []),
  ];
}

/** The app's columns of the planning tab, with the tool's own figures. */
function planning(book: Book, config: AppConfig, sheet: SheetCopy): SheetCopy['columns'] {
  const place = book.google?.plan;
  if (!place) return {};
  const f = figuresOf(book);
  const w = worthsOf(book, f);
  const rows = rowsOf(config, sheet, f.months, Object.keys(book.entered).filter((k) => k.length === 4));
  if (!rows) return {};
  const plan = new Map(book.plan.map((c) => [c.key, c]));
  const { keyIn } = planPlaces(place);
  const figure = planCells(book, f, w);

  /** What the tool has for a cell. Undefined when it is something that only the sheet knows. */
  const own = (col: number, { is, when }: Row): string | undefined => {
    const v = is === 'other' ? undefined : figure(col, is, when);
    return typeof v === 'number' ? written(v) : v === null ? '' : v;
  };
  const label = ({ is, when }: Row) => (is === 'month' ? monthText(when) : when);
  const columns = columnsIn(place.tab, sheet);
  const isLabel = (field: string) => field === config.settings.month_field;
  const had = (field: string, { was }: Row) => (was === undefined ? '' : (sheet.columns[field][was] ?? ''));
  // The sheet can have a month at its end that nothing is planned for yet. It is as empty here, until something is.
  const empty = new Set(rows.filter((r) => r.is === 'month' && r.was !== undefined && !Object.keys(book.entered[r.when] ?? {}).length && columns.every(({ field }) => isLabel(field) || !had(field, r))));
  return Object.fromEntries(columns.map(({ field, col }) => {
    const key = keyIn.get(col);
    // Some totals start later than the figures that they add up. They start here where they do in the sheet.
    const from = plan.get(key ?? '')?.holds === 'total' ? rows.find((r) => r.is === 'month' && had(field, r))?.when : undefined;
    const before = ({ is, when }: Row) => from !== undefined && ((is === 'month' && when < from) || (is === 'year' && when < from.slice(0, 4)));
    return [field, rows.map((r) => {
      if (isLabel(field)) return had(field, r) || label(r);
      return (empty.has(r) || before(r) ? undefined : own(col, r)) ?? had(field, r);
    })];
  }));
}

/** The app's columns of the bank tab, with every row that the tool has. New ones come after those that are in the sheet. */
function bank(book: Book, sheet: SheetCopy): SheetCopy['columns'] {
  const google = book.google;
  if (!google) return {};
  const nameOf = googleNames(book.shape);
  const textOf = (role: Role, t: Txn): string | undefined => {
    if (role.startsWith('raw:')) return t.raw[Number(role.slice(4))] ?? '';
    if (role === 'category') return t.category ? nameOf(t.category) : '';
    if (role === 'month') return monthText(rowMonth(t));
    if (role === 'year') return rowMonth(t).slice(0, 4);
    if (role === 'nzd') return t.category ? written(t.nzd) : '0';
    return undefined;
  };
  const out: SheetCopy['columns'] = {};
  for (const kind of KINDS) {
    const block = google.blocks[kind];
    if (!block) continue;
    const columns = columnsIn(google.tab, sheet).filter((c) => c.col >= block.first && c.col < block.first + block.roles.length);
    const mine = book.rows.filter((r) => r.kind === kind);
    let next = block.nextRow;
    const rowOf = new Map(mine.map((t) => [t, t.sheetRow ?? next++]));
    for (const { field, col } of columns) {
      const before = sheet.columns[field];
      const role = block.roles[col - block.first];
      // What else is in the column stays, such as its name, and rows that the tool passes over.
      const cells = Array.from({ length: Math.max(before.length, next - 1) }, (_, i) => before[i] ?? '');
      for (const [t, row] of rowOf) cells[row - 1] = textOf(role, t) ?? (t.sheetRow ? (before[row - 1] ?? '') : '');
      out[field] = cells;
    }
  }
  return out;
}

/** What the app reads in the other tabs, and in the other workbooks, worked out again with the figures that there are now. */
function otherTabs(book: Book, config: AppConfig, now: number, { only, prices = null }: { only?: string[]; prices?: Prices | null } = {}): SheetCopy['datasets'] {
  const calcs = new Map<string, { tabs: Tab[]; calc: Calc } | undefined>([['', { tabs: book.tabs, calc: calcOf(book, now) }]]);
  const of = (key: string) => {
    const its = inside(book, key);
    if (its && !calcs.has(key)) calcs.set(key, { tabs: its.tabs, calc: calcOf(its, now, undefined, undefined, pricesFor(workbookIn(book, key)!, prices)) });
    return calcs.get(key);
  };
  return Object.fromEntries(config.datasets.flatMap((d) => {
    const its = !only || only.includes(d.key) ? of(d.workbook) : undefined;
    const tab = its?.tabs.find((t) => t.name === d.tab);
    if (!its || !tab) return [];
    const range = `${quoteTab(d.tab)}!${d.range}`;
    const cells = sliceGrid(textIn(tab, its.calc, parseRange(range)), range, 'ROWS');
    return cells.length ? [[d.key, cells]] : [];
  }));
}

/** The app's columns, with the tool's own figures in them. */
function columnsOf(book: Book, config: AppConfig, sheet: SheetCopy, now: number): SheetCopy['columns'] {
  // Columns that Google doesn't have yet get a place there, so that they are like any other.
  const all = withOwnColumns(book, sheet.headers[book.google?.plan?.tab ?? ''] ?? []);
  const fresh = Object.keys(sheet.found).filter((field) => !sheet.columns[field]);
  const calc = fresh.length ? calcOf(all, now) : undefined;
  const read = Object.fromEntries(fresh.map((field) => {
    const { tab, c0 = 0 } = parseRange(sheet.found[field]);
    return [field, columnIn(all, tab, c0 + 1, calc!)];
  }));
  const columns = { ...sheet.columns, ...read };
  const full = { ...sheet, columns };
  return { ...columns, ...bank(all, full), ...planning(all, config, full) };
}

/** Google leaves out the empty cells at the end of a column. */
const trimmed = (columns: SheetCopy['columns']) => Object.fromEntries(Object.entries(columns).map(([field, cells]) => [field, cells.slice(0, cells.findLastIndex((c) => c !== '') + 1)]));

/** What the settings of the app call the columns of the plan by age. */
export const planHeadersIn = (part: AppPart | null) => (part ? planHeaders(configOf(part.sheet.configGrid)) : {});

/** The tab that the app's settings name for something. Undefined when they name none in the finance sheet. */
const tabFor = (part: AppPart | null, key: string) => (part ? configOf(part.sheet.configGrid).datasets.findLast((d) => d.key === key && d.workbook === '')?.tab : undefined);
/** The tab with the plan by age that the app goes by. */
export const planTabIn = (part: AppPart | null) => tabFor(part, 'plan');
/** The tab with what you bought for your home. */
export const thingsTabIn = (part: AppPart | null) => tabFor(part, 'assets');

/** What the app reads for the plan by age, with the tool's own figures. Null when the sheet has no such plan. */
export function planFor(book: Book, { sheet }: AppPart, now: Date): { ledger: Ledger; plan: Plan } | null {
  const config = configOf(sheet.configGrid);
  const time = sheetTime(now);
  const columns = columnsOf(book, config, sheet, time);
  // Besides the plan, only what wasn't read in Google.
  const only = ['plan', ...Object.keys(sheet.datasets).filter((key) => !sheet.datasets[key].length)];
  const datasets = { ...sheet.datasets, ...otherTabs(book, config, time, { only }) };
  const ledger = buildLedger({ ...sheet, columns, datasets, config, loadedAt: now.toISOString() });
  const plan = planOf(ledger, now);
  return plan && { ledger, plan };
}

/** The app's "On track?": what the investments are worth this year, against the plan as it was last reset, or else as it is now. Null without a plan. */
export function onTrackIn(book: Book, part: AppPart, now: Date): OnTrack | null {
  const has = planFor(book, part, now);
  return has && onTrack(has.ledger, has.plan, book.resets.at(-1));
}

/** The plan as it is now, for the app to go by from here on. */
export function planToKeep(book: Book, part: AppPart, now: Date, on: string): KeptPlan | null {
  const has = planFor(book, part, now);
  return has && keepPlan(has.ledger, has.plan, on);
}

/** The companies that the app shows, with what the tool has now. */
export function companiesFor(book: Book, { sheet }: AppPart, now: Date): ResearchCompany[] {
  const config = configOf(sheet.configGrid);
  const of = { ...sheet.datasets, ...otherTabs(book, config, sheetTime(now), { only: ['topcos', 'watchlist', 'holdings'] }) };
  return researchCompanies(readTopCompanies(readTable(of.topcos)), of.watchlist, readHoldings(of.holdings), config);
}

/** What the app gets. */
export function copyForApp(book: Book, { from, sheet }: AppPart, made: string, prices: Prices | null = null): ToolCopy {
  const config = configOf(sheet.configGrid);
  const time = sheetTime(new Date(made));
  const columns = trimmed(columnsOf(book, config, sheet, time));
  const read = { ...sheet.datasets, ...otherTabs(book, config, time, { prices }) };
  const its = withMissing(config, { ...sheet, columns, datasets: Object.fromEntries(Object.entries(read).filter(([, cells]) => cells.length)) }, from);
  const kept = book.resets.at(-1);
  const used = ['', ...others(config)];
  return {
    app: 'Finance Tool', version: 1, made, from: Object.fromEntries(Object.entries(from).filter(([key]) => used.includes(key))),
    can: canEnterIn(book, localDay(made)),
    sheet: kept ? sealed({ ...its, datasets: { ...its.datasets, [KEPT_PLAN]: writeKept(kept) } }) : its,
  };
}
