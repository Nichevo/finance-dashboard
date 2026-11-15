/**
 * Spending over the years: needs and wants per year, and a drill-down from
 * all spending to categories, sheet columns and merchants.
 *
 * Pure functions of the ledger (year rows) and bank transactions.
 */
import type { Ledger } from '../data/ledger';
import { evalFormula } from './formula';
import { categoryValues, FLOW_KEYS } from './flow';
import type { Txn } from './merchants';

export type YearKind = 'actual' | 'mixed' | 'forecast';

export interface YearInfo {
  year: number;
  kind: YearKind;
}

export function yearInfo(ledger: Ledger): YearInfo[] {
  const last = ledger.lastActual;
  return [...ledger.years]
    .sort((a, b) => a.year - b.year)
    .map((y) => ({
      year: y.year,
      kind: !last || y.year < last.year || (y.year === last.year && last.month === 12) ? 'actual' : y.year === last.year ? 'mixed' : 'forecast',
    }));
}

export interface NeedsWantsYear extends YearInfo {
  /** Bucket key -> value. */
  buckets: Record<string, number>;
  needs: number;
  wants: number;
  /** Spending not in any bucket (the sheet's total minus needs and wants). */
  other: number;
  total: number;
}

const isNeed = (group: string) => group.toLowerCase().startsWith('n');
const isWant = (group: string) => group.toLowerCase().startsWith('w');

export function needsWantsByYear(ledger: Ledger): NeedsWantsYear[] {
  const cfg = ledger.data.config;
  return yearInfo(ledger).map((y) => {
    const row = ledger.yearRow(y.year)!.row;
    const get = (k: string) => ledger.num(k, row);
    const buckets: Record<string, number> = {};
    let needs = 0, wants = 0;
    for (const b of cfg.buckets) {
      const v = evalFormula(b.formula, get);
      buckets[b.key] = v;
      if (isNeed(b.group)) needs += v;
      else if (isWant(b.group)) wants += v;
    }
    const total = get(FLOW_KEYS.expenses);
    return { ...y, buckets, needs, wants, other: total - needs - wants, total };
  });
}

/** One line of the drill-down table: a value per year. */
export interface TrendLine {
  /** What to drill into next: "cat:<key>", "col:<field key>", or "" for the end of the line. */
  id: string;
  label: string;
  byYear: Record<number, number>;
}

/** All spending split into categories, per year. */
export function categoryTrends(ledger: Ledger): TrendLine[] {
  const cfg = ledger.data.config;
  const lines = new Map<string, TrendLine>();
  for (const y of ledger.years) {
    for (const c of categoryValues(cfg, (k) => ledger.num(k, y.row))) {
      const line = lines.get(c.key) ?? { id: c.key === '_other' ? '' : `cat:${c.key}`, label: c.label, byYear: {} };
      line.byYear[y.year] = c.value;
      lines.set(c.key, line);
    }
  }
  return [...lines.values()];
}

/** The sheet columns inside a category, per year. */
export function columnTrends(ledger: Ledger, category: string): TrendLine[] {
  const fields = Object.values(ledger.data.config.fields).filter((f) => f.parent === category);
  return fields.map((f) => ({
    id: `col:${f.key}`,
    label: f.label,
    byYear: Object.fromEntries(ledger.years.map((y) => [y.year, ledger.num(f.key, y.row)])),
  }));
}

/** Merchants for one sheet column, per year, biggest in the latest year first. */
export function merchantTrends(txns: Txn[], column: string, top = 15): TrendLine[] {
  const m = new Map<string, Record<number, number>>();
  for (const t of txns) {
    if (t.column !== column) continue;
    const y = m.get(t.merchant) ?? {};
    y[t.year] = (y[t.year] ?? 0) + t.amount;
    m.set(t.merchant, y);
  }
  const lines = [...m.entries()].map(([label, byYear]) => ({ id: '', label, byYear }));
  const maxYear = Math.max(0, ...txns.map((t) => t.year));
  const total = (l: TrendLine) => Object.values(l.byYear).reduce((a, b) => a + b, 0);
  lines.sort((a, b) => (b.byYear[maxYear] ?? 0) - (a.byYear[maxYear] ?? 0) || total(b) - total(a));
  if (lines.length <= top) return lines;
  const rest: TrendLine = { id: '', label: `${lines.length - top} other merchants`, byYear: {} };
  for (const l of lines.slice(top)) for (const [y, v] of Object.entries(l.byYear)) rest.byYear[+y] = (rest.byYear[+y] ?? 0) + v;
  return [...lines.slice(0, top), rest];
}
