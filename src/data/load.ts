/**
 * Loads only what the AppConfig tab asks for:
 *   1. the AppConfig tab;
 *   2. the header row of each tab it mentions (and, at the same time, the datasets);
 *   3. one whole column per field, found by header text and occurrence.
 *
 * Those steps depend on each other, so a first read takes three round trips to
 * Google. Most of the sheet rarely changes shape, though, so when an earlier
 * copy is on the device the app asks for everything in one go, using the
 * columns found last time, and checks that the AppConfig tab and the header
 * rows are still the same. Only if they changed does it read again step by step.
 */
import type { CanEnter } from './entries';
import type { AppConfig, FieldDef } from '../config/appConfig';
import { CONFIG_RANGE, headerRow, parseConfig } from '../config/appConfig';
import { parseSpreadsheetId } from '../google/sheets';
import { indexToCol, quoteTab } from './a1';
import type { SheetSource } from './source';

export interface SheetData {
  /** When this copy was read from the sheet (ISO time). */
  loadedAt: string;
  config: AppConfig;
  /**
   * The AppConfig tab as read, so an offline copy can be re-read with a newer
   * version of the app's rules instead of being thrown away after an update.
   */
  configGrid?: string[][];
  /** Field key -> that column's cells; index 0 is sheet row 1. */
  columns: Record<string, string[]>;
  /** Field key -> where it was found, such as 'Plan'!F (shown in sheet health). */
  found: Record<string, string>;
  /** Fields that could not be found. */
  missing: { key: string; reason: string }[];
  /** Dataset key -> its cells, row by row (first row = column names). */
  datasets: Record<string, string[][]>;
  /** Header row of each tab read (null: tab missing or row empty), for the quick re-read. */
  headers?: Record<string, string[] | null>;
  /** Fingerprint of everything read, so an unchanged sheet doesn't redraw the screens. */
  signature?: string;
  /** What can be typed here for the Finance Tool, when this is its copy. */
  can?: CanEnter;
  /** How the last read went (shown in More). */
  stats?: LoadStats;
}

export interface LoadStats {
  /** Milliseconds the read took. */
  ms: number;
  /** True when the quick re-read (one round trip) was enough. */
  quick: boolean;
}

/** Opens another workbook (for datasets kept outside the main sheet). */
export type OpenWorkbook = (spreadsheetId: string) => SheetSource;

/** Headers are the same when they only differ in spaces, new lines and capitals. */
export const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Finds the nth (1-based) column whose header matches; -1 if there is none. */
export function findHeader(headers: string[], header: string, occurrence = 1): number {
  const want = norm(header);
  let seen = 0;
  for (let i = 0; i < headers.length; i++) {
    if (norm(headers[i] ?? '') === want && ++seen === occurrence) return i;
  }
  return -1;
}

export async function loadSheet(
  source: SheetSource,
  now: () => Date = () => new Date(),
  open?: OpenWorkbook,
  previous?: SheetData | null,
): Promise<SheetData> {
  const t0 = Date.now();
  const quick = previous ? await quickLoad(source, previous, open) : null;
  const parts = quick ?? (await fullLoad(source, open));
  return finish(parts, now, { ms: Date.now() - t0, quick: !!quick });
}

type Parts = Omit<SheetData, 'loadedAt' | 'signature' | 'stats' | 'configGrid'> & { configGrid: string[][] };

const headerRange = (config: AppConfig, tab: string) => `${quoteTab(tab)}!${headerRow(config, tab)}:${headerRow(config, tab)}`;
const fieldTabs = (config: AppConfig) => [...new Set(Object.values(config.fields).map((f) => f.tab))];

/** Why a field has no column in the header row of its tab. */
export function whyMissing(config: AppConfig, f: FieldDef, headers: string[] | null | undefined): string {
  if (!headers) return `tab "${f.tab}" not found or its header row ${headerRow(config, f.tab)} is empty`;
  const count = headers.filter((h) => norm(h ?? '') === norm(f.header)).length;
  return count ? `"${f.header}" appears ${count} time(s) in ${f.tab}, not ${f.occurrence}` : `no column headed "${f.header}" in ${f.tab}`;
}

/** Finds each field's column in the header rows. */
function locate(config: AppConfig, headersByTab: Record<string, string[] | null>) {
  const missing: SheetData['missing'] = [];
  const located: { key: string; tab: string; col: string }[] = [];
  for (const f of Object.values(config.fields)) {
    const headers = headersByTab[f.tab];
    const idx = headers ? findHeader(headers, f.header, f.occurrence) : -1;
    if (idx < 0) {
      missing.push({ key: f.key, reason: whyMissing(config, f, headers) });
      continue;
    }
    located.push({ key: f.key, tab: f.tab, col: indexToCol(idx) });
  }
  return { located, missing };
}

async function readColumns(source: SheetSource, located: { key: string; tab: string; col: string }[]) {
  const grids = await source.batchGet(located.map((l) => `${quoteTab(l.tab)}!${l.col}:${l.col}`), 'COLUMNS');
  const columns: Record<string, string[]> = {};
  const found: Record<string, string> = {};
  located.forEach((l, i) => {
    columns[l.key] = grids[i][0] ?? [];
    found[l.key] = `${quoteTab(l.tab)}!${l.col}`;
  });
  return { columns, found };
}

/** Step by step: AppConfig, then header rows and datasets, then columns. */
async function fullLoad(source: SheetSource, open?: OpenWorkbook): Promise<Parts> {
  const [configGrid] = await source.batchGet([CONFIG_RANGE], 'ROWS');
  const config = parseConfig(configGrid);
  const tabs = fieldTabs(config);
  const [headerGrids, ds] = await Promise.all([
    source.batchGet(tabs.map((t) => headerRange(config, t)), 'ROWS'),
    loadDatasets(source, config, open),
  ]);
  const headers = Object.fromEntries(tabs.map((t, i) => [t, headerGrids[i][0] ?? null]));
  const { located, missing } = locate(config, headers);
  const { columns, found } = await readColumns(source, located);
  return { config, configGrid, headers, columns, found, missing: [...missing, ...ds.missing], datasets: ds.datasets };
}

/**
 * One round trip: AppConfig, header rows, the columns found last time and the
 * datasets, all at once. Returns null (read step by step instead) when the
 * AppConfig tab or a header row changed since the previous copy.
 */
async function quickLoad(source: SheetSource, previous: SheetData, open?: OpenWorkbook): Promise<Parts | null> {
  const prevGrid = previous.configGrid;
  const prevHeaders = previous.headers;
  if (!prevGrid || !prevHeaders) return null;
  const config = parseConfig(prevGrid);
  const tabs = fieldTabs(config);
  if (!tabs.every((t) => t in prevHeaders)) return null;
  const { located, missing } = locate(config, prevHeaders);
  const [[configGrid, ...headerGrids], cols, ds] = await Promise.all([
    source.batchGet([CONFIG_RANGE, ...tabs.map((t) => headerRange(config, t))], 'ROWS'),
    readColumns(source, located),
    loadDatasets(source, config, open),
  ]);
  if (!sameGrid(configGrid, prevGrid)) return null;
  const headers = Object.fromEntries(tabs.map((t, i) => [t, headerGrids[i][0] ?? null]));
  if (!tabs.every((t) => sameRow(headers[t], prevHeaders[t]))) return null;
  return { config, configGrid, headers, ...cols, missing: [...missing, ...ds.missing], datasets: ds.datasets };
}

const sameRow = (a: string[] | null | undefined, b: string[] | null | undefined) =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
const sameGrid = (a: string[][], b: string[][]) => a.length === b.length && a.every((r, i) => sameRow(r, b[i]));

function finish(parts: Parts, now: () => Date, stats: LoadStats): SheetData {
  const signature = fingerprint(JSON.stringify([parts.configGrid, parts.columns, parts.datasets, parts.missing]));
  return { loadedAt: now().toISOString(), ...parts, signature, stats };
}

/** A short FNV-1a fingerprint (not for security: only to tell "same as before"). */
export function fingerprint(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}-${text.length.toString(36)}`;
}

/** Reads every dataset, each workbook at the same time. */
async function loadDatasets(main: SheetSource, config: AppConfig, open?: OpenWorkbook) {
  const datasets: Record<string, string[][]> = {};
  const missing: SheetData['missing'] = [];
  const groups = new Map<string, typeof config.datasets>();
  for (const d of config.datasets) groups.set(d.workbook, [...(groups.get(d.workbook) ?? []), d]);
  const results = await Promise.all([...groups].map(async ([workbook, defs]) => {
    const miss: SheetData['missing'] = [];
    const got: Record<string, string[][]> = {};
    let src: SheetSource | null = main;
    if (workbook) {
      const id = parseSpreadsheetId(config.settings[workbook] ?? '');
      src = id && open ? open(id) : null;
      if (!src) {
        for (const d of defs) miss.push({ key: d.key, reason: `setting "${workbook}" doesn't hold a sheet link or ID` });
        return { got, miss };
      }
    }
    try {
      const grids = await src.batchGet(defs.map((d) => `${quoteTab(d.tab)}!${d.range}`), 'ROWS');
      defs.forEach((d, i) => {
        if (grids[i].length) got[d.key] = grids[i];
        else miss.push({ key: d.key, reason: `nothing in ${d.tab}!${d.range} (check the tab name and range)` });
      });
    } catch (e) {
      // Trouble with the main sheet (such as expired sign-in) stops the read;
      // another workbook only loses its own datasets.
      if (!workbook) throw e;
      const why = e instanceof Error ? e.message : String(e);
      for (const d of defs) miss.push({ key: d.key, reason: `couldn't read the other workbook: ${why}` });
    }
    return { got, miss };
  }));
  for (const r of results) {
    Object.assign(datasets, r.got);
    missing.push(...r.miss);
  }
  return { datasets, missing };
}
