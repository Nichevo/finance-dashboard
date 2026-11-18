/**
 * Reference figures kept in a tab of the sheet (dataset "reference"): rows
 * with Key, Figure, Value, As at, Source and Group columns. The app reads a few
 * of them by key (CPI by year, payroll contribution rate, pension ages, stress
 * figures) and shows them all in More.
 */
import { toNumber } from '../data/types';

type Grid = string[][];

export interface RefRow {
  key: string;
  figure: string;
  value: string;
  asAt: string;
  source: string;
  group: string;
}

export interface Reference {
  rows: RefRow[];
  /** A figure as a number (percentages as fractions), or NaN. */
  num(key: string): number;
  text(key: string): string;
}

export function readReference(grid: Grid | undefined): Reference {
  const rows: RefRow[] = [];
  if (grid?.length) {
    const hi = grid.findIndex((r) => r.some((c) => /^key$/i.test((c ?? '').trim())));
    if (hi >= 0) {
      const head = grid[hi].map((h) => (h ?? '').trim().toLowerCase());
      const at = (names: string[]) => head.findIndex((h) => names.includes(h));
      const c = { key: at(['key']), figure: at(['figure', 'label', 'name']), value: at(['value']), asAt: at(['as at', 'as of', 'date']), source: at(['source']), group: at(['group']) };
      const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
      for (const r of grid.slice(hi + 1)) {
        const key = get(r, c.key);
        if (!key || key.startsWith('#')) continue;
        rows.push({ key, figure: get(r, c.figure) || key, value: get(r, c.value), asAt: get(r, c.asAt), source: get(r, c.source), group: get(r, c.group) });
      }
    }
  }
  const byKey = new Map(rows.map((r) => [r.key.toLowerCase(), r]));
  return {
    rows,
    num: (key) => toNumber(byKey.get(key.toLowerCase())?.value),
    text: (key) => byKey.get(key.toLowerCase())?.value ?? '',
  };
}

/** Yearly inflation from reference rows cpi_YYYY, oldest first, at most the last `years` years. */
export function inflationHistory(ref: Reference, years = 20): { year: number; value: number }[] {
  const out = ref.rows
    .map((r) => ({ m: /^cpi_(\d{4})$/i.exec(r.key), r }))
    .filter((x) => x.m)
    .map((x) => ({ year: Number(x.m![1]), value: ref.num(x.r.key) }))
    .filter((x) => Number.isFinite(x.value))
    .sort((a, b) => a.year - b.year);
  return out.slice(-years);
}
