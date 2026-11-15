/**
 * Loads only what the AppConfig tab asks for:
 *   1. the AppConfig tab;
 *   2. the header row of each tab it mentions;
 *   3. one whole column per field, found by header text and occurrence.
 */
import type { AppConfig } from '../config/appConfig';
import { CONFIG_RANGE, headerRow, parseConfig } from '../config/appConfig';
import { indexToCol, quoteTab } from './a1';
import type { SheetSource } from './source';

export interface SheetData {
  /** When this copy was read from the sheet (ISO time). */
  loadedAt: string;
  config: AppConfig;
  /** Field key -> that column's cells; index 0 is sheet row 1. */
  columns: Record<string, string[]>;
  /** Field key -> where it was found, such as 'Plan'!F (shown in sheet health). */
  found: Record<string, string>;
  /** Fields that could not be found. */
  missing: { key: string; reason: string }[];
}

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

export async function loadSheet(source: SheetSource, now: () => Date = () => new Date()): Promise<SheetData> {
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
  return { loadedAt: now().toISOString(), config, columns, found, missing };
}
