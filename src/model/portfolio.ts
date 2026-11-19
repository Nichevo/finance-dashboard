/**
 * Investments, part 2: concentration over time, top company exposures, the
 * fund's own index against the market, which funds would close the gaps to
 * the world market, and the currency and hedging guide.
 *
 * Pure functions of the datasets named in the settings tab:
 *   snapshots    one row per holdings snapshot: date first, then any measures
 *   fundupdates  quarterly fund-update figures (date first)
 *   topcos       biggest company exposures: company, sector, country, ..., Total $, % of all
 *   fundmixes    candidate funds: Fund, Platform, Fee, Tax, Shares %, Source, then one column per gap category
 *   hedgechoices hedged and unhedged options (shown as a table)
 *   hedgeinputs  key, value, label, source
 *   hedgeplan    risk, kind, text
 * Column names come from each dataset's first row.
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { GapRow, Series } from './invest';
import { distance, time } from './invest';

type Grid = string[][];

const blank = (r: string[]) => r.every((c) => !(c ?? '').trim());
const num = (s: string | undefined) => toNumber(s);
const setting = (cfg: AppConfig, key: string, fallback: number) => {
  const n = toNumber(cfg.settings[key]);
  return Number.isFinite(n) ? n : fallback;
};

export interface Table {
  head: string[];
  rows: string[][];
}

/** First row = column names; blank rows dropped; rows padded to the header width. */
export function readTable(grid: Grid | undefined): Table {
  if (!grid?.length) return { head: [], rows: [] };
  const head = grid[0].map((h) => (h ?? '').trim());
  let width = head.length;
  while (width > 0 && !head[width - 1]) width--;
  const rows = grid.slice(1).filter((r) => !blank(r)).map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim()));
  return { head: head.slice(0, width), rows };
}

/** Rows whose first cell is a date, oldest first. */
export function datedRows(t: Table): Table {
  return { head: t.head, rows: t.rows.filter((r) => Number.isFinite(time(r[0]))).sort((a, b) => time(a[0]) - time(b[0])) };
}

const isNote = (h: string) => /note|comment|source/i.test(h);

export interface SnapshotMeasure {
  label: string;
  now: string;
  was: string;
  /** Change from the previous snapshot when both are numbers (in the cell's own units; % as a fraction). */
  change: number | null;
  percent: boolean;
}

/** The latest snapshot against the one before, one entry per column (notes left out). */
export function latestSnapshot(t: Table): { date: string; was: string; measures: SnapshotMeasure[]; note: string } | null {
  const d = datedRows(t);
  const last = d.rows[d.rows.length - 1];
  if (!last) return null;
  const prev = d.rows[d.rows.length - 2];
  const measures: SnapshotMeasure[] = [];
  let note = '';
  d.head.forEach((h, i) => {
    if (i === 0 || !h) return;
    if (isNote(h)) {
      note = last[i] || note;
      return;
    }
    const now = last[i], was = prev?.[i] ?? '';
    if (!now) return;
    const a = num(now), b = num(was);
    measures.push({ label: h, now, was, change: Number.isFinite(a) && Number.isFinite(b) ? a - b : null, percent: now.endsWith('%') });
  });
  return { date: last[0], was: prev?.[0] ?? '', measures, note };
}

/** Every column whose name mentions "distance", as lines over the snapshot dates (in % points). */
export function distanceHistory(t: Table): { dates: string[]; lines: { label: string; values: number[] }[] } {
  const d = datedRows(t);
  const lines = d.head
    .map((h, i) => ({ h, i }))
    .filter(({ h, i }) => i > 0 && /distance/i.test(h))
    .map(({ h, i }) => ({ label: h, values: d.rows.map((r) => {
      const n = num(r[i]);
      return r[i].endsWith('%') ? n * 100 : n;
    }) }))
    .filter((l) => l.values.some(Number.isFinite));
  return { dates: d.rows.map((r) => r[0]), lines };
}

export interface Company {
  name: string;
  /** From an optional Ticker (or Symbol) column, for the drill-down. */
  ticker: string;
  sector: string;
  country: string;
  detail: string;
  total: number;
  share: number;
}

/** Biggest company exposures: the "Total" column and the "% of all" column (not the cumulative one). */
export function readTopCompanies(t: Table): Company[] {
  const n = t.head.length;
  const find = (re: RegExp, fb: number) => {
    const i = t.head.findIndex((h) => re.test(h) && !/cumul/i.test(h));
    return i >= 0 ? i : fb;
  };
  const ti = find(/^total/i, n - 3), si = find(/% of all/i, n - 2);
  const tk = t.head.findIndex((h) => /^(ticker|symbol)$/i.test(h));
  return t.rows
    .map((r) => ({ name: r[0], ticker: tk >= 0 ? (r[tk] ?? '').trim() : '', sector: r[1] ?? '', country: r[2] ?? '', detail: [r[1], r[2]].filter(Boolean).join(' · '), total: num(r[ti]), share: num(r[si]) }))
    .filter((c) => c.name && Number.isFinite(c.share))
    .sort((a, b) => b.share - a.share);
}

export interface IndexCheckRow {
  date: string;
  fund: number;
  index: number;
  market: number;
  fundVsIndex: number;
  indexVsMarket: number;
}

/**
 * The fund against its own index, and its index against the market, from the
 * quarterly fund-update table. Setting idx_check_columns names the three
 * columns by header: "fund | index | market".
 */
export function indexCheck(t: Table, cfg: AppConfig): { names: string[]; rows: IndexCheckRow[] } | null {
  const names = (cfg.settings.idx_check_columns ?? '').split('|').map((x) => x.trim()).filter(Boolean);
  if (names.length !== 3) return null;
  const at = names.map((nm) => t.head.findIndex((h) => h.toLowerCase() === nm.toLowerCase()));
  if (at.some((i) => i < 0)) return null;
  const rows = datedRows(t).rows
    .map((r) => {
      const [fund, index, market] = at.map((i) => num(r[i]));
      return { date: r[0], fund, index, market, fundVsIndex: fund - index, indexVsMarket: index - market };
    })
    .filter((r) => Number.isFinite(r.fund) && Number.isFinite(r.index));
  return { names, rows };
}

export interface FundFit {
  fund: string;
  platform: string;
  fee: number;
  shares: number;
  closed: number;
  verdict: 'strong' | 'some' | 'little' | 'away';
  fills: string[];
}

/** "Platform (you hold)" -> "Platform". */
export const platformName = (s: string) => s.replace(/\s*\(.*\)\s*$/, '').trim();

/**
 * What a new amount put into each candidate fund would do to the distance
 * from the world market (sectors + regions). Setting fund_fit_amount, default 5000.
 */
export function fundFit(rows: GapRow[], t: Table, cfg: AppConfig): FundFit[] {
  if (!rows.length || !t.rows.length) return [];
  const amount = setting(cfg, 'fund_fit_amount', 5000);
  const lower = t.head.map((h) => h.toLowerCase());
  const col = (re: RegExp, fb: number) => {
    const i = lower.findIndex((h) => re.test(h));
    return i >= 0 ? i : fb;
  };
  const ci = { platform: col(/platform/, 1), fee: col(/fee/, 2), shares: col(/shares/, 4) };
  const kinds = [...new Set(rows.map((r) => r.kind))];
  const dist = (rs: GapRow[]) => kinds.reduce((s, k) => s + distance(rs, k), 0);
  const before = dist(rows);
  return t.rows
    .filter((r) => r[0])
    .map((r) => {
      const shares = Number.isFinite(num(r[ci.shares])) ? num(r[ci.shares]) : 1;
      const add = rows.map((g) => {
        const i = lower.indexOf(g.category.toLowerCase());
        const w = i >= 0 ? num(r[i]) : NaN;
        return Number.isFinite(w) ? amount * shares * w : 0;
      });
      const moved = rows.map((g, i) => ({ ...g, dollars: g.dollars + add[i] }));
      const totals = new Map<string, number>();
      for (const g of moved) totals.set(g.kind, (totals.get(g.kind) ?? 0) + g.dollars);
      const after = moved.map((g) => {
        const yours = (totals.get(g.kind) ?? 0) > 0 ? g.dollars / totals.get(g.kind)! : 0;
        return { ...g, yours, gap: yours - g.market };
      });
      const closed = before - dist(after);
      const fills = rows
        .map((g, i) => ({ c: g.category, better: Math.abs(g.gap) - Math.abs(after[i].gap), under: g.gap < 0 }))
        .filter((x) => x.under && x.better > 0)
        .sort((a, b) => b.better - a.better)
        .slice(0, 2)
        .map((x) => x.c);
      const verdict: FundFit['verdict'] = closed >= 0.8 ? 'strong' : closed >= 0.3 ? 'some' : closed > -0.3 ? 'little' : 'away';
      return { fund: r[0], platform: platformName(r[ci.platform] ?? ''), fee: num(r[ci.fee]), shares, closed, verdict, fills };
    })
    .sort((a, b) => b.closed - a.closed);
}

// ---------- Currency and hedging ----------

export interface ReturnStats {
  yearly: number | null;
  total: number | null;
  bumpiness: number | null;
  worstMonth: number | null;
  biggestFall: number | null;
  best12: number | null;
  worst12: number | null;
}

/** Return a year, total, bumpiness (monthly SD x root 12), worst month, biggest fall from a peak, best and worst 12 months. */
export function returnStats(s: Series, col: string): ReturnStats {
  const none = { yearly: null, total: null, bumpiness: null, worstMonth: null, biggestFall: null, best12: null, worst12: null };
  const v = s.cols[col];
  if (!v) return none;
  const pts = v.map((x, i) => ({ x, t: time(s.dates[i]) })).filter((p) => Number.isFinite(p.x) && p.x > 0);
  if (pts.length < 2) return none;
  const years = (pts[pts.length - 1].t - pts[0].t) / (365.25 * 86_400_000);
  const total = pts[pts.length - 1].x / pts[0].x - 1;
  const monthly = pts.slice(1).map((p, i) => p.x / pts[i].x - 1);
  const mean = monthly.reduce((a, b) => a + b, 0) / monthly.length;
  const sd = Math.sqrt(monthly.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, monthly.length - 1));
  let peak = pts[0].x, fall = 0;
  for (const p of pts) {
    peak = Math.max(peak, p.x);
    fall = Math.min(fall, p.x / peak - 1);
  }
  const twelve: number[] = [];
  for (let i = 12; i < pts.length; i++) twelve.push(pts[i].x / pts[i - 12].x - 1);
  return {
    yearly: years > 0 ? (1 + total) ** (1 / years) - 1 : null,
    total,
    bumpiness: monthly.length > 1 ? sd * Math.sqrt(12) : null,
    worstMonth: Math.min(...monthly),
    biggestFall: fall,
    best12: twelve.length ? Math.max(...twelve) : null,
    worst12: twelve.length ? Math.min(...twelve) : null,
  };
}

/** Latest value of a column, with its lowest and highest, and where it sits (0 = lowest, 1 = highest). */
export function rangeOf(s: Series, col: string, invert = false): { now: number; low: number; high: number; position: number } | null {
  const v = (s.cols[col] ?? []).filter((x) => Number.isFinite(x) && x > 0).map((x) => (invert ? 1 / x : x));
  if (!v.length) return null;
  const now = v[v.length - 1], low = Math.min(...v), high = Math.max(...v);
  return { now, low, high, position: high > low ? (now - low) / (high - low) : 0.5 };
}

const latest = (s: Series, col: string) => {
  const v = (s.cols[col] ?? []).filter(Number.isFinite);
  return v.length ? v[v.length - 1] : NaN;
};

export interface Carry {
  home: number;
  foreign: number;
  /** Yearly gain (+) or cost (−) of hedging the main foreign currency. */
  direct: number;
  /** The same for a global fund: part at the main foreign rate, the rest at an assumed rate. */
  global: number;
}

/**
 * Hedging carry from the latest cash rates (columns named by settings
 * home_rate_column and foreign_rate_column, in %). hedge_main_share (default
 * 0.65) of a global fund is treated as the main foreign currency, the rest at
 * hedge_other_rate % (default 2).
 */
export function hedgeCarry(s: Series, cfg: AppConfig): Carry | null {
  const home = latest(s, cfg.settings.home_rate_column ?? ''), foreign = latest(s, cfg.settings.foreign_rate_column ?? '');
  if (!Number.isFinite(home) || !Number.isFinite(foreign)) return null;
  const share = setting(cfg, 'hedge_main_share', 0.65), other = setting(cfg, 'hedge_other_rate', 2);
  const direct = (home - foreign) / 100;
  return { home, foreign, direct, global: share * direct + (1 - share) * (home - other) / 100 };
}

export interface Scenario {
  move: number;
  hedged: number;
  unhedged: number;
  half: number;
}

/**
 * An amount grown for some years, hedged (growth + carry) against unhedged
 * under different moves in the home currency. Settings scenario_amount
 * (10000), scenario_years (10), scenario_growth (0.07).
 */
export function hedgeScenarios(carry: number, cfg: AppConfig): { amount: number; years: number; growth: number; rows: Scenario[] } {
  const amount = setting(cfg, 'scenario_amount', 10000), years = setting(cfg, 'scenario_years', 10), growth = setting(cfg, 'scenario_growth', 0.07);
  const hedged = amount * (1 + growth + carry) ** years;
  const rows = [-0.2, -0.1, 0, 0.1, 0.2].map((move) => {
    const unhedged = (amount * (1 + growth) ** years) / (1 + move);
    return { move, hedged, unhedged, half: (hedged + unhedged) / 2 };
  });
  return { amount, years, growth, rows };
}

export interface PlanInput {
  key: string;
  value: string;
  label: string;
  source: string;
}

export function readPlanInputs(t: Table): PlanInput[] {
  return t.rows.filter((r) => r[0]).map((r) => ({ key: r[0], value: r[1] ?? '', label: r[2] || r[0], source: r[3] ?? '' }));
}

export interface PlanGroup {
  risk: string;
  kinds: { kind: string; texts: string[] }[];
}

/** Plan rows grouped by risk, then by kind, in sheet order. */
export function readPlan(t: Table): PlanGroup[] {
  const out: PlanGroup[] = [];
  for (const [risk, kind, text] of t.rows) {
    if (!text) continue;
    let g = out.find((x) => x.risk === risk);
    if (!g) out.push((g = { risk, kinds: [] }));
    let k = g.kinds.find((x) => x.kind === kind);
    if (!k) g.kinds.push((k = { kind, texts: [] }));
    k.texts.push(text);
  }
  return out;
}

/** Tiles named by setting hedge_tiles: "key:%, key:$, key" (% shows a fraction as a percent, $ as money). */
export function planTiles(inputs: PlanInput[], cfg: AppConfig): { label: string; value: string; kind: '%' | '$' | '' }[] {
  return (cfg.settings.hedge_tiles ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .flatMap((spec) => {
      const [key, kind = ''] = spec.split(':').map((x) => x.trim());
      const inp = inputs.find((i) => i.key === key);
      return inp ? [{ label: inp.label, value: inp.value, kind: (kind === '%' || kind === '$' ? kind : '') as '%' | '$' | '' }] : [];
    });
}

/** Growth between December month-ends for each column (first year from the first date, last to the latest). */
export function calendarYears(s: Series, cols: string[]): { year: number; partial: boolean; values: Record<string, number | null> }[] {
  if (!s.dates.length) return [];
  const years = s.dates.map((d) => new Date(time(d)).getUTCFullYear());
  const out: { year: number; partial: boolean; values: Record<string, number | null> }[] = [];
  const lastIn = (y: number) => years.lastIndexOf(y);
  const first = years[0], last = years[years.length - 1];
  for (let y = first; y <= last; y++) {
    const end = lastIn(y);
    if (end < 0) continue;
    const start = y === first ? 0 : lastIn(y - 1);
    if (start < 0 || start === end) continue;
    const endMonth = new Date(time(s.dates[end])).getUTCMonth();
    const values: Record<string, number | null> = {};
    for (const c of cols) {
      const a = s.cols[c]?.[start], b = s.cols[c]?.[end];
      values[c] = a && b && Number.isFinite(a) && Number.isFinite(b) ? b / a - 1 : null;
    }
    out.push({ year: y, partial: y === first ? new Date(time(s.dates[0])).getUTCMonth() > 0 : endMonth < 11, values });
  }
  return out;
}
