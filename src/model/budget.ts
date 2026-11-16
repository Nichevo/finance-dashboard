/**
 * Spending against budget: this year's targets, the plan's spending model,
 * and spending against what the investments could pay.
 *
 * Pure functions of the ledger (plan tab), the yearly plan and two optional
 * datasets: "spend_track" (one row per month: month, spending, the income the
 * investments could pay, 12-month average) and "spend_grid" (a target column
 * and projected income by age).
 */
import type { AppConfig, FieldDef, TargetDef } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { monthIndex, monthRows, parseMonthLabel, sumGetter } from '../data/ledger';
import { toNumber } from '../data/types';
import type { Plan } from './future';
import { evalFormula, formulaKeys, parseFormula } from './formula';

type Grid = string[][];

const num = (cfg: AppConfig, key: string, fallback: number) => {
  const n = toNumber(cfg.settings[key]);
  return Number.isFinite(n) ? n : fallback;
};

// ---------------------------------------------------------------------------
// This year against your targets

export interface TargetLine {
  key: string;
  label: string;
  more: boolean;
  target: number;
  /** Actual months so far this year. */
  actual: number;
  /** Where the actual should be by now if it went evenly through the year. */
  pace: number;
  /** Full-year outlook: the year row (actual months plus the forecast). */
  outlook: number;
  /** Outlook − target. */
  diff: number;
  /** Off by more than the share and the amount (target_flag_share, target_flag_amount). */
  off: boolean;
  /** True when the miss is the bad kind (over on spending, under on income or saving). */
  bad: boolean;
}

export interface Targets {
  year: number;
  /** Actual months counted (0-12). */
  months: number;
  lines: TargetLine[];
}

/** Target lines from "target" rows; without any, total income, spending, investing and each category. */
export function targetDefs(cfg: AppConfig): TargetDef[] {
  if (cfg.targets.length) return cfg.targets;
  const f = cfg.fields;
  const out: TargetDef[] = [];
  if (f.income_total) out.push({ key: 'income_total', label: f.income_total.label, formula: 'income_total', more: true });
  if (f.expenses_total) out.push({ key: 'expenses_total', label: f.expenses_total.label, formula: 'expenses_total', more: false });
  if (f.invest_net) out.push({ key: 'invest_net', label: f.invest_net.label, formula: 'invest_net', more: true });
  for (const c of cfg.categories) out.push({ key: c.key, label: c.label, formula: c.formula, more: false });
  return out;
}

/** This year's goal row against the actual months so far and the year's outlook. */
export function targets(ledger: Ledger, year: number): Targets | null {
  const goal = ledger.goalRow(year);
  if (!goal) return null;
  const cfg = ledger.data.config;
  const last = ledger.lastActual;
  const months = !last || last.year < year ? 0 : last.year > year ? 12 : last.month;
  const rows = months ? monthRows(ledger, monthIndex(year, 1), monthIndex(year, months)) : [];
  const sumActual = sumGetter(ledger, rows);
  const yr = ledger.yearRow(year);
  const share = num(cfg, 'target_flag_share', 0.15);
  const amount = num(cfg, 'target_flag_amount', 500);

  const lines: TargetLine[] = [];
  for (const d of targetDefs(cfg)) {
    let keys: string[];
    try {
      keys = formulaKeys(d.formula);
    } catch {
      continue;
    }
    // Only lines that have a goal set (a blank goal cell is "no target", not zero).
    if (!keys.length || !keys.some((k) => ledger.text(k, goal.row) !== '')) continue;
    const at = (row: number) => (k: string) => ledger.num(k, row);
    const target = evalFormula(d.formula, at(goal.row));
    if (target === 0) continue;
    const actual = evalFormula(d.formula, sumActual);
    const outlook = yr ? evalFormula(d.formula, at(yr.row)) : actual + (target * (12 - months)) / 12;
    const diff = outlook - target;
    const off = Math.abs(diff) > share * Math.abs(target) && Math.abs(diff) > amount;
    lines.push({ key: d.key, label: d.label, more: d.more, target, actual, pace: (target * months) / 12, outlook, diff, off, bad: d.more ? diff < 0 : diff > 0 });
  }
  return { year, months, lines };
}

// ---------------------------------------------------------------------------
// Spending against the plan's spending model

export interface ModelYear {
  year: number;
  /** Spending from the plan tab's year row (setting plan_compare_spending, default expenses_total). */
  actual: number;
  /** The yearly plan's spending model for the same year. */
  model: number;
  gap: number;
  kind: 'actual' | 'part' | 'forecast';
}

export interface ModelCompare {
  years: ModelYear[];
  /** Average gap over the last (up to) three full actual years. */
  recentGap: number | null;
  recentYears: number[];
}

export function modelCompare(ledger: Ledger, plan: Plan | null): ModelCompare | null {
  if (!plan || !plan.years.some((y) => y.parts.model)) return null;
  const formula = ledger.data.config.settings.plan_compare_spending || 'expenses_total';
  const last = ledger.lastActual;
  const years: ModelYear[] = [];
  for (const py of plan.years) {
    const yr = ledger.yearRow(py.year);
    if (!yr || !py.parts.model) continue;
    let actual: number;
    try {
      actual = evalFormula(formula, (k) => ledger.num(k, yr.row));
    } catch {
      return null;
    }
    const kind = !last || py.year > last.year ? 'forecast' : py.year === last.year && last.month < 12 ? 'part' : 'actual';
    years.push({ year: py.year, actual, model: py.parts.model, gap: actual - py.parts.model, kind });
  }
  if (!years.length) return null;
  const recent = years.filter((y) => y.kind === 'actual').slice(-3);
  return {
    years,
    recentGap: recent.length ? recent.reduce((s, y) => s + y.gap, 0) / recent.length : null,
    recentYears: recent.map((y) => y.year),
  };
}

// ---------------------------------------------------------------------------
// Spending against what the investments could pay

export interface TrackMonth {
  year: number;
  month: number;
  spend: number;
  /** What the investments could pay that month at the withdrawal rate. */
  income: number;
  avg12: number;
}

export interface YearAverage {
  year: number;
  /** Average monthly spending over the months that are in. */
  average: number;
  months: number;
}

export interface SpendVsIncome {
  months: TrackMonth[];
  latest: TrackMonth;
  /** Share of the 12-month average that the investment income covers. */
  covered: number;
  target: number | null;
  years: YearAverage[];
  thisYear: YearAverage | null;
  lowest: YearAverage | null;
  /** Projected monthly income at each age. */
  byAge: { age: number; income: number }[];
  rate: number;
  /** Invested amount needed to pay the 12-month average (and the target) at the rate. */
  needed: number;
  neededTarget: number | null;
}

function trackColumns(cfg: AppConfig): Record<string, string> {
  const map: Record<string, string> = { spend: 'spending', income: 'investment income', avg12: '12-month average' };
  for (const p of (cfg.settings.track_columns ?? '').split(';')) {
    const [k, v] = p.split('=').map((x) => x.trim());
    if (k && v) map[k.toLowerCase()] = v.toLowerCase();
  }
  return map;
}

const abs = (n: number) => (Number.isFinite(n) ? Math.abs(n) : NaN);

/** Reads the monthly track (first column = month) and the grid, up to the last actual month. */
export function spendVsIncome(track: Grid | undefined, grid: Grid | undefined, cfg: AppConfig, last?: { year: number; month: number }): SpendVsIncome | null {
  if (!track?.length) return null;
  const map = trackColumns(cfg);
  const head = track[0].map((h) => (h ?? '').trim().toLowerCase());
  const col = (k: string) => head.indexOf(map[k]);
  const ci = { spend: col('spend'), income: col('income'), avg12: col('avg12') };
  if (ci.spend < 0) return null;
  const end = last ? monthIndex(last.year, last.month) : Infinity;
  const months: TrackMonth[] = [];
  for (const r of track.slice(1)) {
    const p = parseMonthLabel((r[0] ?? '').trim());
    if (!p || monthIndex(p.year, p.month) > end) continue;
    const spend = abs(toNumber(r[ci.spend]));
    if (!Number.isFinite(spend)) continue;
    months.push({ ...p, spend, income: ci.income >= 0 ? abs(toNumber(r[ci.income])) : NaN, avg12: ci.avg12 >= 0 ? abs(toNumber(r[ci.avg12])) : NaN });
  }
  if (!months.length) return null;
  // Work out the 12-month average where the sheet leaves it blank.
  months.forEach((m, i) => {
    if (!Number.isFinite(m.avg12) && i >= 11) m.avg12 = months.slice(i - 11, i + 1).reduce((s, x) => s + x.spend, 0) / 12;
  });
  const latest = months[months.length - 1];

  const byYear = new Map<number, number[]>();
  for (const m of months) byYear.set(m.year, [...(byYear.get(m.year) ?? []), m.spend]);
  const years = [...byYear].map(([year, v]) => ({ year, average: v.reduce((s, x) => s + x, 0) / v.length, months: v.length }));
  const full = years.filter((y) => y.months === 12);
  const lowest = full.length ? full.reduce((a, b) => (b.average < a.average ? b : a)) : null;
  const thisYear = years.find((y) => y.year === latest.year) ?? null;

  // Grid: a target column and columns headed by an age.
  let target: number | null = null;
  const byAge: { age: number; income: number }[] = [];
  if (grid?.length) {
    const gh = grid[0].map((h) => (h ?? '').trim().toLowerCase());
    const first = (i: number) => {
      for (const r of grid.slice(1)) {
        const n = abs(toNumber(r[i]));
        if (Number.isFinite(n)) return n;
      }
      return NaN;
    };
    const ti = gh.indexOf((cfg.settings.track_target_column ?? 'target').toLowerCase());
    if (ti >= 0 && Number.isFinite(first(ti))) target = first(ti);
    gh.forEach((h, i) => {
      if (/^\d{2}$/.test(h) && Number(h) >= 18) {
        const n = first(i);
        if (Number.isFinite(n)) byAge.push({ age: Number(h), income: n });
      }
    });
  }
  const set = toNumber(cfg.settings.spending_target);
  if (target == null && Number.isFinite(set)) target = Math.abs(set);
  const rate = num(cfg, 'withdrawal_rate', 0.04);
  const avg = Number.isFinite(latest.avg12) ? latest.avg12 : latest.spend;
  return {
    months,
    latest,
    covered: Number.isFinite(latest.income) && avg > 0 ? latest.income / avg : NaN,
    target,
    years,
    thisYear,
    lowest,
    byAge,
    rate,
    needed: (avg * 12) / rate,
    neededTarget: target != null ? (target * 12) / rate : null,
  };
}

// ---------------------------------------------------------------------------
// Detail for one target line: the sheet columns inside it and its months

export interface TargetPart {
  /** Field key, or '' for the rest of the line not in any listed column. */
  key: string;
  label: string;
  /** The column's own goal for the year, when the goal row has one. */
  goal: number | null;
  /** Actual months so far this year. */
  actual: number;
  /** The year row: actual months plus the forecast. */
  outlook: number;
  /** Last year's year row. */
  lastYear: number;
  /** True when there is more below this column (its own columns). */
  more: boolean;
}

export interface TargetMonth {
  month: number;
  value: number;
  actual: boolean;
}

export interface TargetDetail {
  parts: TargetPart[];
  months: TargetMonth[];
  lastYear: number;
}

/** Detail columns under a field: those whose Parent is the field, or a category whose formula starts with it. */
export function childFields(cfg: AppConfig, key: string): FieldDef[] {
  const cats = new Set([key]);
  for (const c of cfg.categories) {
    try {
      if (parseFormula(c.formula)[0]?.key === key) cats.add(c.key);
    } catch {
      /* unreadable formula: skip */
    }
  }
  return Object.values(cfg.fields).filter((f) => f.parent && cats.has(f.parent) && f.key !== key);
}

/** The columns a formula is made of, signed: a single field opens into its detail columns. */
export function partKeys(cfg: AppConfig, formula: string): { key: string; sign: 1 | -1 }[] {
  let terms;
  try {
    terms = parseFormula(formula).filter((t) => t.key);
  } catch {
    return [];
  }
  const out: { key: string; sign: 1 | -1 }[] = [];
  for (const t of terms) {
    const kids = childFields(cfg, t.key!);
    if (kids.length) for (const k of kids) out.push({ key: k.key, sign: t.sign });
    else if (terms.length > 1) out.push({ key: t.key!, sign: t.sign });
  }
  return out;
}

/** One target line (or column) for a year: its parts with their own goals, and month by month. */
export function targetDetail(ledger: Ledger, year: number, formula: string): TargetDetail {
  const cfg = ledger.data.config;
  const last = ledger.lastActual;
  const months = !last || last.year < year ? 0 : last.year > year ? 12 : last.month;
  const sumActual = sumGetter(ledger, months ? monthRows(ledger, monthIndex(year, 1), monthIndex(year, months)) : []);
  const yr = ledger.yearRow(year), prev = ledger.yearRow(year - 1), goal = ledger.goalRow(year);
  const at = (row: number | undefined) => (k: string) => (row == null ? 0 : ledger.num(k, row));
  const value = (f: string, get: (k: string) => number) => {
    try {
      return evalFormula(f, get);
    } catch {
      return 0;
    }
  };

  const parts: TargetPart[] = partKeys(cfg, formula).map(({ key, sign }) => ({
    key,
    label: cfg.fields[key]?.label ?? key,
    goal: goal && ledger.text(key, goal.row) !== '' ? sign * ledger.num(key, goal.row) : null,
    actual: sign * sumActual(key),
    outlook: sign * at(yr?.row)(key),
    lastYear: sign * at(prev?.row)(key),
    more: childFields(cfg, key).length > 0 || cfg.bankCategories.some((b) => b.column === key),
  }));
  if (parts.length) {
    const whole = { actual: value(formula, sumActual), outlook: value(formula, at(yr?.row)), lastYear: value(formula, at(prev?.row)) };
    const rest = {
      actual: whole.actual - parts.reduce((s, p) => s + p.actual, 0),
      outlook: whole.outlook - parts.reduce((s, p) => s + p.outlook, 0),
      lastYear: whole.lastYear - parts.reduce((s, p) => s + p.lastYear, 0),
    };
    if (Math.abs(rest.actual) >= 1 || Math.abs(rest.outlook) >= 1 || Math.abs(rest.lastYear) >= 1) {
      parts.push({ key: '', label: 'Not in a listed column', goal: null, ...rest, more: false });
    }
  }

  const list: TargetMonth[] = [];
  for (let m = 1; m <= 12; m++) {
    const r = ledger.monthRow(year, m);
    if (r) list.push({ month: m, value: value(formula, at(r.row)), actual: m <= months });
  }
  return { parts, months: list, lastYear: value(formula, at(prev?.row)) };
}
