/**
 * A simple forecast of a company's key figures from its own past annual figures:
 * revenue grows at a chosen rate (optionally slowing towards long-run growth), profit and
 * free cash flow are chosen shares of revenue, and the number of shares changes each year
 * (buybacks or new shares). Earnings per share times a chosen P/E gives a rough share price.
 *
 * Pure function of (figures, assumptions); the defaults come from the company's own history.
 */
import type { Financials, YearFigures } from './company';
import type { AssumptionDef, Assumptions } from './scenario';

/** Growth the forecast slows towards when "slow down" is on: roughly long-run nominal economic growth. */
export const LONG_RUN_GROWTH = 0.03;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round = (x: number, step: number) => Math.round(x / step) * step;
const finite = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);

function median(xs: number[]): number | null {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Shares on issue implied by profit ÷ earnings per share, for years that have both. */
function shares(y: YearFigures): number | null {
  return finite(y.netIncome) && finite(y.eps) && Math.abs(y.eps) > 1e-9 && y.netIncome / y.eps > 0 ? y.netIncome / y.eps : null;
}

/** What the company's past figures say, used as the starting values for the sliders. */
export interface History {
  /** Yearly revenue growth over up to the last 5 years. */
  growth: number | null;
  netMargin: number | null;
  fcfMargin: number | null;
  /** Yearly change in shares on issue (negative = buybacks). */
  shareChange: number | null;
  /** Past P/E at the latest year, when a price is known. */
  pe: number | null;
}

export function history(f: Financials, price?: number | null): History {
  const ys = f.years.filter((y) => finite(y.revenue) && y.revenue! > 0);
  const last = ys[ys.length - 1];
  let growth: number | null = null;
  if (ys.length >= 2) {
    const from = ys[Math.max(0, ys.length - 6)];
    const n = last.year - from.year;
    if (n > 0) growth = (last.revenue! / from.revenue!) ** (1 / n) - 1;
  }
  const recent = ys.slice(-3);
  const netMargin = median(recent.filter((y) => finite(y.netIncome)).map((y) => y.netIncome! / y.revenue!));
  const fcfMargin = median(recent.filter((y) => finite(y.freeCashFlow)).map((y) => y.freeCashFlow! / y.revenue!));
  const sh = f.years.map((y) => ({ year: y.year, n: shares(y) })).filter((x): x is { year: number; n: number } => x.n != null);
  let shareChange: number | null = null;
  if (sh.length >= 2) {
    const a = sh[Math.max(0, sh.length - 4)], b = sh[sh.length - 1];
    if (b.year > a.year) shareChange = (b.n / a.n) ** (1 / (b.year - a.year)) - 1;
  }
  const eps = f.years.length ? f.years[f.years.length - 1].eps : undefined;
  const pe = finite(price) && finite(eps) && eps > 0 ? price / eps : null;
  return { growth, netMargin, fcfMargin, shareChange, pe };
}

/** The sliders for a company, starting from its own history (kept within sensible ranges). */
export function forecastDefs(h: History): AssumptionDef[] {
  return [
    { key: 'years', label: 'Years ahead', min: 1, max: 10, step: 1, default: 5, format: 'number' },
    { key: 'growth', label: 'Revenue growth a year', min: -0.2, max: 0.5, step: 0.005, default: round(clamp(h.growth ?? 0.05, -0.1, 0.3), 0.005), format: 'percent' },
    { key: 'fade', label: 'Growth slows towards 3% by the last year', min: 0, max: 1, step: 1, default: 1, format: 'toggle' },
    { key: 'netMargin', label: 'Profit margin (profit ÷ revenue)', min: -0.3, max: 0.6, step: 0.005, default: round(clamp(h.netMargin ?? 0.1, -0.3, 0.6), 0.005), format: 'percent' },
    { key: 'fcfMargin', label: 'Free cash flow margin', min: -0.3, max: 0.6, step: 0.005, default: round(clamp(h.fcfMargin ?? h.netMargin ?? 0.1, -0.3, 0.6), 0.005), format: 'percent' },
    { key: 'shareChange', label: 'Change in shares a year (− = buybacks)', min: -0.05, max: 0.05, step: 0.0025, default: round(clamp(h.shareChange ?? 0, -0.05, 0.05), 0.0025), format: 'percent' },
    { key: 'pe', label: 'P/E at the end (price ÷ earnings)', min: 5, max: 60, step: 1, default: Math.round(clamp(h.pe ?? 15, 8, 40)), format: 'number' },
  ];
}

export interface ForecastYear {
  year: number;
  revenue: number;
  netIncome: number;
  freeCashFlow: number;
  /** Null when shares on issue can't be worked out from the past figures. */
  eps: number | null;
  growth: number;
}

export interface Forecast {
  years: ForecastYear[];
  /** Earnings per share in the last forecast year times the P/E (null if EPS is unknown or negative). */
  price: number | null;
  /** Yearly change from today's price to that price, if today's price is given. */
  yearly: number | null;
}

/** Revenue, profit, free cash flow and EPS for each year after the last reported one. */
export function forecast(f: Financials, a: Assumptions, todayPrice?: number | null): Forecast | null {
  const last = [...f.years].reverse().find((y) => finite(y.revenue) && y.revenue! > 0);
  if (!last) return null;
  const n = Math.max(1, Math.round(a.years ?? 5));
  const sh0 = [...f.years].reverse().map(shares).find((x) => x != null) ?? null;
  const out: ForecastYear[] = [];
  let rev = last.revenue!;
  for (let t = 1; t <= n; t++) {
    const g = a.fade ? a.growth + (LONG_RUN_GROWTH - a.growth) * (n > 1 ? (t - 1) / (n - 1) : 1) : a.growth;
    rev *= 1 + g;
    const ni = rev * a.netMargin;
    const shares = sh0 != null ? sh0 * (1 + a.shareChange) ** t : null;
    out.push({ year: last.year + t, revenue: rev, netIncome: ni, freeCashFlow: rev * a.fcfMargin, eps: shares ? ni / shares : null, growth: g });
  }
  const endEps = out[out.length - 1].eps;
  const price = endEps != null && endEps > 0 ? endEps * a.pe : null;
  const yearly = price != null && finite(todayPrice) && todayPrice > 0 ? (price / todayPrice) ** (1 / n) - 1 : null;
  return { years: out, price, yearly };
}
