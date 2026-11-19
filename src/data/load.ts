/**
 * Loads only what the AppConfig tab asks for:
 *   1. the AppConfig tab;
 *   2. the header row of each tab it mentions;
 *   3. one whole column per field, found by header text and occurrence.
 */
import type { AppConfig } from '../config/appConfig';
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
}

/** Opens another workbook (for datasets kept outside the main sheet). */
export type OpenWorkbook = (spreadsheetId: string) => SheetSource;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Finds the nth (1-based) column whose header matches; -1 if there is none. */
export function findHeader(headers: string[], header: string, occurrence = 1): number {
  const want = norm(header);
  let seen = 0;
  for (let i = 0; i < headers.length; i++) {
    if (norm(headers[i] ?? '') === want && ++seen === occurrence) return i;
  }
  return -1;
}

export async function loadSheet(source: SheetSource, now: () => Date = () => new Date(), open?: OpenWorkbook): Promise<SheetData> {
  const [cfgGrid] = await source.batchGet([CONFIG_RANGE], 'ROWS');
  const config = parseConfig(cfgGrid);
  const fields = Object.values(config.fields);
  const tabs = [...new Set(fields.map((f) => f.tab))];
  const headerGrids = await source.batchGet(
    tabs.map((t) => `${quoteTab(t)}!${headerRow(config, t)}:${headerRow(config, t)}`),
    'ROWS',
  );
  const headersByTab = Object.fromEntries(tabs.map((t, i) => [t, headerGrids[i][0] ?? null]));

  const missing: SheetData['missing'] = [];
  const located: { key: string; tab: string; col: string }[] = [];
  for (const f of fields) {
    const headers = headersByTab[f.tab];
    if (!headers) {
      missing.push({ key: f.key, reason: `tab "${f.tab}" not found or its header row ${headerRow(config, f.tab)} is empty` });
      continue;
    }
    const idx = findHeader(headers, f.header, f.occurrence);
    if (idx < 0) {
      const count = headers.filter((h) => norm(h) === norm(f.header)).length;
      missing.push({
        key: f.key,
        reason: count
          ? `"${f.header}" appears ${count} time(s) in ${f.tab}, not ${f.occurrence}`
          : `no column headed "${f.header}" in ${f.tab}`,
      });
      continue;
    }
    located.push({ key: f.key, tab: f.tab, col: indexToCol(idx) });
  }

  const colGrids = await source.batchGet(
    located.map((l) => `${quoteTab(l.tab)}!${l.col}:${l.col}`),
    'COLUMNS',
  );
  const columns: Record<string, string[]> = {};
  const found: Record<string, string> = {};
  located.forEach((l, i) => {
    columns[l.key] = colGrids[i][0] ?? [];
    found[l.key] = `${quoteTab(l.tab)}!${l.col}`;
  });
  const datasets = await loadDatasets(source, config, missing, open);
  return { loadedAt: now().toISOString(), config, configGrid: cfgGrid, columns, found, missing, datasets };
}

async function loadDatasets(main: SheetSource, config: AppConfig, missing: SheetData['missing'], open?: OpenWorkbook) {
  const out: Record<string, string[][]> = {};
  const groups = new Map<string, typeof config.datasets>();
  for (const d of config.datasets) groups.set(d.workbook, [...(groups.get(d.workbook) ?? []), d]);
  for (const [workbook, defs] of groups) {
    let src: SheetSource | null = main;
    if (workbook) {
      const id = parseSpreadsheetId(config.settings[workbook] ?? '');
      src = id && open ? open(id) : null;
      if (!src) {
        for (const d of defs) missing.push({ key: d.key, reason: `setting "${workbook}" doesn't hold a sheet link or ID` });
        continue;
      }
    }
    try {
      const grids = await src.batchGet(defs.map((d) => `${quoteTab(d.tab)}!${d.range}`), 'ROWS');
      defs.forEach((d, i) => {
        if (grids[i].length) out[d.key] = grids[i];
        else missing.push({ key: d.key, reason: `nothing in ${d.tab}!${d.range} (check the tab name and range)` });
      });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      for (const d of defs) missing.push({ key: d.key, reason: `couldn't read the other workbook: ${why}` });
    }
  }
  return out;
}
