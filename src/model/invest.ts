/**
 * Investments: growth against the market, where the gap comes from, holdings,
 * 12-month returns by holding and gaps to the world market.
 *
 * Pure functions of the datasets named in the AppConfig tab:
 *   series     monthly index columns (first column = month-end date), base 100 at the start
 *   funds      growth-of-100 per fund or total, same dates
 *   subjects   picker list: id, label, group, method, show
 *   holdings   platform, holding, value, value date, asset class, currency exposure
 *   returns12m holding, platform, value 12 months ago, 12-month return, benchmark return, gap, $ effect, how measured
 *   gaps       category, kind (Sector/Region/Adjustment), your $, your %, market %, gap
 * Column names come from each dataset's first row, so nothing about the
 * real funds is in the code.
 */
import { isoDate } from './events';
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import { evalFormula } from './formula';

type Grid = string[][];

export interface Series {
  dates: string[];
  /** Column name -> values (NaN where blank). */
  cols: Record<string, number[]>;
}

const DAY = 86_400_000;
export const time = (d: string) => {
  const m = d.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/) ?? null;
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const n = d.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return n ? Date.UTC(+n[3], +n[2] - 1, +n[1]) : NaN;
};

/** Reads a dated table: first column dates, the rest numbers by column name. */
export function readSeries(grid: Grid | undefined): Series {
  const out: Series = { dates: [], cols: {} };
  if (!grid?.length) return out;
  const head = grid[0].map((h) => h.trim());
  const rows = grid.slice(1).filter((r) => Number.isFinite(time(r[0] ?? '')));
  out.dates = rows.map((r) => r[0].trim());
  head.forEach((h, i) => {
    if (i > 0 && h) out.cols[h] = rows.map((r) => toNumber(r[i]));
  });
  return out;
}

/** Joins two dated tables on their dates (rows only in one table are dropped). */
export function joinSeries(a: Series, b: Series): Series {
  const at = new Map(b.dates.map((d, i) => [d, i]));
  const keep = a.dates.map((d, i) => [i, at.get(d)] as const).filter(([, j]) => j != null) as [number, number][];
  const cols: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(a.cols)) cols[k] = keep.map(([i]) => v[i]);
  for (const [k, v] of Object.entries(b.cols)) cols[k] ??= keep.map(([, j]) => v[j]);
  return { dates: keep.map(([i]) => a.dates[i]), cols };
}

function firstLast(s: Series, col: string): { i0: number; i1: number } | null {
  const v = s.cols[col];
  if (!v) return null;
  let i0 = -1, i1 = -1;
  v.forEach((x, i) => {
    if (Number.isFinite(x) && x > 0) {
      if (i0 < 0) i0 = i;
      i1 = i;
    }
  });
  return i0 >= 0 && i1 > i0 ? { i0, i1 } : null;
}

/** Yearly growth from the first to the last value. */
export function annualised(s: Series, col: string): number | null {
  const fl = firstLast(s, col);
  if (!fl) return null;
  const v = s.cols[col];
  const years = (time(s.dates[fl.i1]) - time(s.dates[fl.i0])) / (365.25 * DAY);
  return years > 0 ? (v[fl.i1] / v[fl.i0]) ** (1 / years) - 1 : null;
}

/** Index of the row about 12 months before row i (the latest row on or before that date). */
function yearBefore(s: Series, i: number): number {
  const target = time(s.dates[i]) - 365 * DAY + 5 * DAY;
  let j = -1;
  for (let k = 0; k < i; k++) if (time(s.dates[k]) <= target) j = k;
  return j;
}

/** Return over the last 12 months. */
export function last12(s: Series, col: string): number | null {
  const fl = firstLast(s, col);
  if (!fl) return null;
  const j = yearBefore(s, fl.i1);
  const v = s.cols[col];
  return j >= 0 && v[j] > 0 ? v[fl.i1] / v[j] - 1 : null;
}

/** Each month's 12-month return of a minus b (from the 13th month). */
export function rollingGap(s: Series, a: string, b: string): { date: string; gap: number }[] {
  const out: { date: string; gap: number }[] = [];
  const va = s.cols[a], vb = s.cols[b];
  if (!va || !vb) return out;
  for (let i = 0; i < s.dates.length; i++) {
    const j = yearBefore(s, i);
    if (j < 0) continue;
    const ra = va[i] / va[j] - 1, rb = vb[i] / vb[j] - 1;
    if (Number.isFinite(ra) && Number.isFinite(rb)) out.push({ date: s.dates[i], gap: ra - rb });
  }
  return out;
}

/** Rebases a column to 100 at the first date where every listed column has a value. */
export function rebased(s: Series, cols: string[]): { dates: string[]; lines: Record<string, number[]> } {
  const start = s.dates.findIndex((_, i) => cols.every((c) => Number.isFinite(s.cols[c]?.[i]) && s.cols[c][i] > 0));
  if (start < 0) return { dates: [], lines: {} };
  const lines: Record<string, number[]> = {};
  for (const c of cols) lines[c] = s.cols[c].slice(start).map((x) => (x / s.cols[c][start]) * 100);
  return { dates: s.dates.slice(start), lines };
}

export interface Subject {
  id: string;
  label: string;
  group: string;
  method: string;
}

/** The picker list (rows with show = yes whose id is a column of the series). */
export function readSubjects(grid: Grid | undefined, s: Series): Subject[] {
  if (!grid?.length) return [];
  const head = grid[0].map((h) => h.trim().toLowerCase());
  const at = (n: string, fb: number) => (head.indexOf(n) >= 0 ? head.indexOf(n) : fb);
  const [ci, cl, cg, cm, cs] = [at('id', 0), at('label', 1), at('group', 2), at('method', 3), at('show', 4)];
  return grid.slice(1)
    .filter((r) => (r[ci] ?? '').trim() && s.cols[(r[ci] ?? '').trim()] && !/^(no|n|false|0)$/i.test((r[cs] ?? '').trim()))
    .map((r) => ({ id: r[ci].trim(), label: (r[cl] ?? '').trim() || r[ci].trim(), group: (r[cg] ?? '').trim(), method: (r[cm] ?? '').trim() }));
}

export interface SubjectStat {
  id: string;
  label: string;
  group: string;
  yearly: number | null;
  last12: number | null;
  /** Benchmark key -> yearly growth gap (subject minus benchmark). */
  gaps: Record<string, number | null>;
}

export function subjectStats(s: Series, subjects: Subject[], benches: string[]): SubjectStat[] {
  const b = Object.fromEntries(benches.map((k) => [k, annualised(s, k)]));
  return subjects.map((sub) => {
    const yearly = annualised(s, sub.id);
    return {
      id: sub.id,
      label: sub.label,
      group: sub.group,
      yearly,
      last12: last12(s, sub.id),
      gaps: Object.fromEntries(benches.map((k) => [k, yearly != null && b[k] != null ? yearly - b[k]! : null])),
    };
  });
}

export interface GapSteps {
  from: { key: string; value: number };
  steps: { label: string; value: number }[];
  to: { key: string; value: number };
}

/** Steps from one yearly growth to another, each a formula over yearly growth of series columns. */
export function gapSteps(cfg: AppConfig, s: Series): GapSteps | null {
  const from = cfg.settings.gap_from, to = cfg.settings.gap_to;
  if (!from || !to || !cfg.gapSteps.length) return null;
  const cache = new Map<string, number>();
  const get = (k: string) => {
    if (!cache.has(k)) cache.set(k, annualised(s, k) ?? NaN);
    return cache.get(k)!;
  };
  const f = get(from), t = get(to);
  if (!Number.isFinite(f) || !Number.isFinite(t)) return null;
  const steps = cfg.gapSteps.map((g) => ({ label: g.label, value: evalFormula(g.formula, get) }));
  if (steps.some((x) => !Number.isFinite(x.value))) return null;
  return { from: { key: from, value: f }, steps, to: { key: to, value: t } };
}

export interface Holding {
  platform: string;
  name: string;
  value: number;
  date: string;
  assetClass: string;
  currency: string;
  /** Optional columns, found by their header (NaN or '' when the column isn't there or is blank). */
  units?: number;
  /** What you paid in total, in your currency. */
  cost?: number;
  /** Yearly fee as a fraction. */
  fee?: number;
  sector?: string;
  region?: string;
  /** When it was bought (yyyy-mm-dd), from an optional "Bought" / "Date bought" / "Purchase date" column. */
  bought?: string;
}

/** The first six columns by position; Units, Cost, Fees, sector and region by their header. */
export function readHoldings(grid: Grid | undefined): Holding[] {
  if (!grid?.length) return [];
  const head = grid[0].map((h) => (h ?? '').trim());
  const at = (re: RegExp) => head.findIndex((h, i) => i > 5 && re.test(h));
  const ui = at(/^(units?|shares|quantity)\b/i), ci = at(/^cost\b/i), fi = at(/^fees?\b/i), si = at(/sector/i), ri = at(/region/i), bi = at(/^(bought|date bought|purchased?|purchase date|buy date)\b/i);
  const opt = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  return grid.slice(1)
    .map((r) => ({
      platform: (r[0] ?? '').trim(),
      name: (r[1] ?? '').trim(),
      value: toNumber(r[2]),
      date: (r[3] ?? '').trim(),
      assetClass: (r[4] ?? '').trim(),
      currency: (r[5] ?? '').trim(),
      units: toNumber(opt(r, ui)),
      cost: toNumber(opt(r, ci)),
      fee: (() => {
        const n = toNumber(opt(r, fi));
        return n > 0.2 ? n / 100 : n; // "0.55" typed without a % sign
      })(),
      sector: opt(r, si),
      region: opt(r, ri),
      bought: isoDate(opt(r, bi)) || undefined,
    }))
    .filter((h) => h.platform && Number.isFinite(h.value));
}

export interface Group {
  name: string;
  value: number;
}

export function groupBy(hs: Holding[], key: (h: Holding) => string): Group[] {
  const m = new Map<string, number>();
  for (const h of hs) m.set(key(h) || 'Other', (m.get(key(h) || 'Other') ?? 0) + h.value);
  return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

export interface CurrencySplit {
  overseas: number;
  hedged: number;
  unhedged: number;
  /** Loss on the unhedged part if the NZD rose 10%. */
  hitIfNzdUp10: number;
}

/** Overseas holdings split by currency exposure: exposure equal to the home currency counts as hedged. */
export function currencySplit(hs: Holding[], cfg: AppConfig): CurrencySplit {
  const list = (cfg.settings.overseas_classes || 'Global shares, US shares, Australian shares, Emerging markets shares')
    .split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const home = (cfg.settings.home_currency_exposure || cfg.settings.currency || 'NZD').trim().toLowerCase();
  let hedged = 0, unhedged = 0;
  for (const h of hs) {
    if (!list.includes(h.assetClass.toLowerCase())) continue;
    if (h.currency.trim().toLowerCase() === home) hedged += h.value;
    else unhedged += h.value;
  }
  return { overseas: hedged + unhedged, hedged, unhedged, hitIfNzdUp10: unhedged * (1 - 1 / 1.1) };
}

export interface HoldingReturn {
  holding: string;
  platform: string;
  was: number;
  ret: number;
  bench: number;
  gap: number;
  effect: number;
  how: string;
}

export function readReturns(grid: Grid | undefined): { rows: HoldingReturn[]; note: string } {
  const rows: HoldingReturn[] = [];
  let note = '';
  for (const r of (grid ?? []).slice(1)) {
    const ret = toNumber(r[3]);
    if ((r[1] ?? '').trim() && Number.isFinite(ret)) {
      const bench = toNumber(r[4]);
      rows.push({
        holding: (r[0] ?? '').trim(),
        platform: r[1].trim(),
        was: toNumber(r[2]),
        ret,
        bench,
        gap: Number.isFinite(toNumber(r[5])) ? toNumber(r[5]) : ret - bench,
        effect: toNumber(r[6]),
        how: (r[7] ?? '').trim(),
      });
    } else if ((r[0] ?? '').trim()) note = r[0].trim();
  }
  return { rows: rows.sort((a, b) => b.ret - a.ret), note };
}

export interface GapRow {
  category: string;
  kind: string;
  dollars: number;
  yours: number;
  market: number;
  gap: number;
}

export interface Gaps {
  rows: GapRow[];
  /** One amount that can be taken out (e.g. direct shares), with the categories it sits in. */
  adjustment: { label: string; amount: number; categories: string[] } | null;
  note: string;
}

export function readGaps(grid: Grid | undefined, cfg: AppConfig): Gaps {
  const rows: GapRow[] = [];
  let adjustment: Gaps['adjustment'] = null;
  let note = '';
  for (const r of (grid ?? []).slice(1)) {
    const kind = (r[1] ?? '').trim();
    if (/^adjust/i.test(kind)) {
      const cats = (cfg.settings.gaps_adjust_categories ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      adjustment = { label: (r[0] ?? '').replace(/\s*\(.*\)\s*$/, '').trim(), amount: toNumber(r[2]), categories: cats };
    } else if (kind && Number.isFinite(toNumber(r[2]))) {
      rows.push({ category: r[0].trim(), kind, dollars: toNumber(r[2]), yours: toNumber(r[3]), market: toNumber(r[4]), gap: toNumber(r[5]) });
    } else if ((r[0] ?? '').trim()) note = r[0].trim();
  }
  return { rows, adjustment, note };
}

/** Gap rows with or without the adjustment amount; your % and gap are worked out again in both cases. */
export function gapsView(g: Gaps, include: boolean): GapRow[] {
  const take = !include && g.adjustment && Number.isFinite(g.adjustment.amount) ? g.adjustment : null;
  const lower = new Set(take?.categories.map((c) => c.toLowerCase()) ?? []);
  const rows = g.rows.map((r) => ({ ...r, dollars: r.dollars - (take && lower.has(r.category.toLowerCase()) ? take.amount : 0) }));
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.kind, (totals.get(r.kind) ?? 0) + r.dollars);
  return rows.map((r) => {
    const yours = (totals.get(r.kind) ?? 0) > 0 ? r.dollars / totals.get(r.kind)! : 0;
    return { ...r, yours, gap: yours - r.market };
  });
}

/** Distance from the market: the root of the summed squared gaps, in % points. */
export function distance(rows: GapRow[], kind: string): number {
  return Math.sqrt(rows.filter((r) => r.kind === kind).reduce((s, r) => s + (r.gap * 100) ** 2, 0));
}
