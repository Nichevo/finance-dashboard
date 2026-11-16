/**
 * Spending over the years: needs and wants per year, and a drill-down from
 * all spending to categories, sheet columns and merchants.
 *
 * Pure functions of the ledger (year rows) and bank transactions.
 */
import type { Ledger } from '../data/ledger';
import { fromMonthIndex, monthIndex } from '../data/ledger';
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

/** The needs/wants buckets (continuous, one-off, premium, …), per year. */
export function bucketTrends(ledger: Ledger): TrendLine[] {
  const cfg = ledger.data.config;
  return cfg.buckets.map((b) => ({
    id: `bkt:${b.key}`,
    label: b.label,
    byYear: Object.fromEntries(ledger.years.map((y) => [y.year, evalFormula(b.formula, (k) => ledger.num(k, y.row))])),
  }));
}

/**
 * The sheet columns in one bucket (fields whose Group is the bucket's code),
 * per year, plus a "rest" line for whatever the bucket holds beyond them.
 */
export function bucketColumnTrends(ledger: Ledger, bucket: string): TrendLine[] {
  const cfg = ledger.data.config;
  const b = cfg.buckets.find((x) => x.key === bucket);
  if (!b) return [];
  const code = (b.group || b.key).toLowerCase();
  const fields = Object.values(cfg.fields).filter((f) => f.group.toLowerCase() === code);
  const lines: TrendLine[] = fields.map((f) => ({
    id: `col:${f.key}`,
    label: f.label,
    byYear: Object.fromEntries(ledger.years.map((y) => [y.year, ledger.num(f.key, y.row)])),
  }));
  const rest: TrendLine = { id: '', label: `Rest of ${b.label.toLowerCase()}`, byYear: {} };
  for (const y of ledger.years) {
    const total = evalFormula(b.formula, (k) => ledger.num(k, y.row));
    rest.byYear[y.year] = total - lines.reduce((s, l) => s + (l.byYear[y.year] ?? 0), 0);
  }
  if (Object.values(rest.byYear).some((v) => Math.abs(v) >= 1)) lines.push(rest);
  return lines;
}

/** The lines at one drill-down level for any row of the plan tab (a month or a year). */
function rowLines(ledger: Ledger, level: string, get: (k: string) => number): { label: string; value: number }[] {
  const cfg = ledger.data.config;
  if (level === '') return categoryValues(cfg, get).map((c) => ({ label: c.label, value: c.value }));
  if (level === 'bkt') return cfg.buckets.map((b) => ({ label: b.label, value: evalFormula(b.formula, get) }));
  if (level.startsWith('cat:')) {
    return Object.values(cfg.fields).filter((f) => f.parent === level.slice(4)).map((f) => ({ label: f.label, value: get(f.key) }));
  }
  if (level.startsWith('bkt:')) {
    const b = cfg.buckets.find((x) => x.key === level.slice(4));
    if (!b) return [];
    const code = (b.group || b.key).toLowerCase();
    const out = Object.values(cfg.fields).filter((f) => f.group.toLowerCase() === code).map((f) => ({ label: f.label, value: get(f.key) }));
    out.push({ label: `Rest of ${b.label.toLowerCase()}`, value: evalFormula(b.formula, get) - out.reduce((s, x) => s + x.value, 0) });
    return out;
  }
  return [];
}

export interface MonthSeries {
  /** "YYYY-MM" for each month. */
  dates: string[];
  lines: { label: string; values: number[] }[];
  /** How many of the months are actual (the rest are the sheet's forecast). */
  actual: number;
}

/**
 * The same drill-down level month by month: the last `months` months up to
 * the latest actual one. Level is '' (categories), 'bkt' (needs/wants parts),
 * 'cat:<key>' or 'bkt:<key>' (their columns) or 'col:<field>' (merchants).
 */
export function monthlyTrends(ledger: Ledger, level: string, txns: Txn[], months = 36, top = 6): MonthSeries {
  const last = ledger.lastActual;
  if (!last) return { dates: [], lines: [], actual: 0 };
  const end = monthIndex(last.year, last.month);
  const ms: { year: number; month: number }[] = [];
  for (let i = end - months + 1; i <= end; i++) ms.push(fromMonthIndex(i));
  const dates = ms.map((m) => `${m.year}-${String(m.month).padStart(2, '0')}`);

  if (level.startsWith('col:')) {
    const col = level.slice(4);
    const by = new Map<string, number[]>();
    const at = new Map(dates.map((d, i) => [d, i]));
    for (const t of txns) {
      if (t.column !== col) continue;
      const i = at.get(`${t.year}-${String(t.month).padStart(2, '0')}`);
      if (i == null) continue;
      const v = by.get(t.merchant) ?? new Array<number>(dates.length).fill(0);
      v[i] += t.amount;
      by.set(t.merchant, v);
    }
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
    const all = [...by.entries()].map(([label, values]) => ({ label, values })).sort((a, b) => sum(b.values) - sum(a.values));
    const lines = all.slice(0, top);
    if (all.length > top) {
      const rest = new Array<number>(dates.length).fill(0);
      for (const l of all.slice(top)) l.values.forEach((v, i) => (rest[i] += v));
      lines.push({ label: 'Other merchants', values: rest });
    }
    return { dates, lines, actual: dates.length };
  }

  const lines = new Map<string, number[]>();
  ms.forEach((m, i) => {
    const r = ledger.monthRow(m.year, m.month);
    if (!r) return;
    for (const l of rowLines(ledger, level, (k) => ledger.num(k, r.row))) {
      const v = lines.get(l.label) ?? new Array<number>(dates.length).fill(NaN);
      v[i] = l.value;
      lines.set(l.label, v);
    }
  });
  return { dates, lines: [...lines.entries()].map(([label, values]) => ({ label, values })), actual: dates.length };
}
