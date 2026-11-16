/**
 * Investment returns over time, from the plan tab's monthly rows.
 *
 * Monthly return = growth ÷ (last month's balance + half the money added).
 * Growth is the `invest_growth` field; the balance is every non-debt balance
 * except those listed in setting `returns_exclude` (e.g. crypto). Payroll
 * retirement contributions often show up as growth because the sheet doesn't
 * count them as money added; the adjusted return takes off an estimate
 * (gross pay × the payroll rate) first.
 *
 * Pure functions of the ledger and the reference figures.
 */
import { listSetting } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { monthIndex } from '../data/ledger';
import { toNumber } from '../data/types';
import type { Reference } from './reference';

export interface MonthReturn {
  year: number;
  month: number;
  raw: number;
  adjusted: number;
}

export interface YearReturn {
  year: number;
  months: number;
  raw: number;
  adjusted: number;
  /** Inflation for the year (reference cpi_YYYY, or cpi_latest), NaN when unknown. */
  inflation: number;
  /** Adjusted return after inflation. */
  real: number;
}

export interface Drawdown {
  depth: number;
  peak: string;
  trough: string;
  /** First month back at the old peak, or null if not yet. */
  recovered: string | null;
}

export interface PlatformReturn {
  key: string;
  label: string;
  /** Annualised over the months used (up to 36). */
  annual: number;
  months: number;
  balance: number;
  /** Money added did not match the balance moves in some months (e.g. transfers). */
  rough: boolean;
}

export interface Returns {
  months: MonthReturn[];
  years: YearReturn[];
  annualRaw: number;
  annualAdjusted: number;
  /** Yearly volatility of the adjusted monthly returns. */
  volatility: number;
  worst: Drawdown | null;
  worstYear: YearReturn | null;
  averageInflation: number;
  /** Growth of $1 (adjusted), month by month. */
  growth: number[];
  payrollRate: number;
  platforms: PlatformReturn[];
}

const label = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

/** Chains monthly returns into one. */
export const chain = (rs: number[]) => rs.reduce((p, r) => p * (1 + r), 1) - 1;

/** Annualises a chained return over n months. */
export const annualise = (total: number, n: number) => (n > 0 ? (1 + total) ** (12 / n) - 1 : NaN);

export function payrollRate(ledger: Ledger, ref: Reference): number {
  const s = toNumber(ledger.data.config.settings.payroll_contribution_rate);
  if (Number.isFinite(s)) return s;
  const r = ref.num('ks_payroll_rate');
  return Number.isFinite(r) ? r : 0;
}

export function investReturns(ledger: Ledger, ref: Reference): Returns | null {
  const cfg = ledger.data.config;
  if (!ledger.has('invest_growth')) return null;
  const exclude = new Set(listSetting(cfg, 'returns_exclude'));
  const balances = cfg.balances.filter((b) => b.group !== 'debt' && !exclude.has(b.key) && ledger.has(b.key));
  if (!balances.length) return null;
  const rate = payrollRate(ledger, ref);
  const last = ledger.lastActual;
  const end = last ? monthIndex(last.year, last.month) : Infinity;
  const rows = ledger.months.filter((m) => monthIndex(m.year, m.month) <= end);
  const total = (row: number) => balances.reduce((s, b) => s + ledger.num(b.key, row), 0);

  const months: MonthReturn[] = [];
  for (let i = 1; i < rows.length; i++) {
    const prev = total(rows[i - 1].row);
    const r = rows[i].row;
    if (prev <= 0 || ledger.text('invest_growth', r) === '') continue;
    const added = ledger.has('invest_addition') ? ledger.num('invest_addition', r) : 0;
    const base = prev + added / 2;
    if (base <= 0) continue;
    const growth = ledger.num('invest_growth', r);
    const payroll = ledger.has('gross_pay') ? ledger.num('gross_pay', r) * rate : 0;
    months.push({ year: rows[i].year, month: rows[i].month, raw: growth / base, adjusted: (growth - payroll) / base });
  }
  // Start from the first run of months with a return (skip a sparse start).
  if (months.length < 2) return null;

  const cpi = (y: number) => {
    const n = ref.num(`cpi_${y}`);
    return Number.isFinite(n) ? n : last && y === last.year ? ref.num('cpi_latest') : NaN;
  };
  const byYear = new Map<number, MonthReturn[]>();
  for (const m of months) byYear.set(m.year, [...(byYear.get(m.year) ?? []), m]);
  const years: YearReturn[] = [...byYear].map(([year, ms]) => {
    const raw = chain(ms.map((m) => m.raw));
    const adjusted = chain(ms.map((m) => m.adjusted));
    // A part year takes a matching share of the year's inflation.
    const inflation = Number.isFinite(cpi(year)) ? (1 + cpi(year)) ** (ms.length / 12) - 1 : NaN;
    return { year, months: ms.length, raw, adjusted, inflation, real: (1 + adjusted) / (1 + inflation) - 1 };
  });

  const n = months.length;
  const adj = months.map((m) => m.adjusted);
  const mean = adj.reduce((s, x) => s + x, 0) / n;
  const volatility = Math.sqrt(adj.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1)) * Math.sqrt(12);

  const growth: number[] = [];
  let v = 1;
  for (const r of adj) growth.push((v *= 1 + r));
  let worst: Drawdown | null = null;
  let peakI = 0;
  for (let i = 0; i < growth.length; i++) {
    if (growth[i] > growth[peakI]) peakI = i;
    const depth = growth[i] / growth[peakI] - 1;
    if (depth < (worst?.depth ?? 0)) {
      worst = { depth, peak: label(months[peakI].year, months[peakI].month), trough: label(months[i].year, months[i].month), recovered: null };
    }
  }
  if (worst) {
    const ti = months.findIndex((m) => label(m.year, m.month) === worst!.trough);
    const pi = months.findIndex((m) => label(m.year, m.month) === worst!.peak);
    const back = growth.findIndex((g, i) => i > ti && g >= growth[pi]);
    worst.recovered = back >= 0 ? label(months[back].year, months[back].month) : null;
  }
  const full = years.filter((y) => y.months === 12);
  const worstYear = full.length ? full.reduce((a, b) => (b.adjusted < a.adjusted ? b : a)) : null;
  const infl = years.filter((y) => y.months === 12 && Number.isFinite(cpi(y.year))).map((y) => cpi(y.year));

  return {
    months,
    years,
    annualRaw: annualise(chain(months.map((m) => m.raw)), n),
    annualAdjusted: annualise(chain(adj), n),
    volatility,
    worst,
    worstYear,
    averageInflation: infl.length ? infl.reduce((s, x) => s + x, 0) / infl.length : NaN,
    growth,
    payrollRate: rate,
    platforms: platformReturns(ledger, rows, rate),
  };
}

/** Each balance with an "added" field: its own chained return over the last 36 months, annualised. */
function platformReturns(ledger: Ledger, rows: { year: number; month: number; row: number }[], rate: number): PlatformReturn[] {
  const cfg = ledger.data.config;
  const payrollKey = cfg.settings.payroll_balance ?? '';
  const out: PlatformReturn[] = [];
  const recent = rows.slice(-37);
  for (const b of cfg.balances) {
    if (b.group === 'debt' || !ledger.has(b.key) || !b.added || !ledger.has(b.added)) continue;
    const rs: number[] = [];
    let rough = false;
    for (let i = 1; i < recent.length; i++) {
      const prev = ledger.num(b.key, recent[i - 1].row);
      const now = ledger.num(b.key, recent[i].row);
      let added = ledger.num(b.added, recent[i].row);
      if (b.key === payrollKey && ledger.has('gross_pay')) added += ledger.num('gross_pay', recent[i].row) * rate;
      const base = prev + added / 2;
      if (prev <= 0 || base <= 0) continue;
      const r = (now - prev - added) / base;
      if (Math.abs(r) > 0.3) {
        rough = true; // a transfer the sheet didn't count as added; leave the month out
        continue;
      }
      rs.push(r);
    }
    if (rs.length < 6) continue;
    out.push({ key: b.key, label: b.label, annual: annualise(chain(rs), rs.length), months: rs.length, balance: ledger.num(b.key, recent[recent.length - 1].row), rough });
  }
  return out.sort((a, b) => b.balance - a.balance);
}
