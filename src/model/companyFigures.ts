/**
 * Figures from annual reports that the SEC and Yahoo data don't give, such as staff numbers,
 * revenue by market or by segment, and other numbers a report highlights. They come from a
 * `Company figures` tab in the sheet (dataset `companyfigures`), one row per figure, written by
 * whoever writes the company notes (see docs/company-notes.md). Also margins and cost ratios
 * worked out from the yearly figures. Pure functions, so they run in tests.
 */
import type { Financials } from './company';
import { normName } from './company';
import { isoDate } from './events';
import { toNumber } from '../data/types';

/** One row of the company figures tab. */
export interface CompanyFigure {
  company: string;
  ticker: string;
  /** The report it comes from, e.g. FY2025 or HY2026. */
  period: string;
  /** What is measured, e.g. "Employees", "Revenue by market". */
  metric: string;
  /** For a split (by market, segment, product): the part, e.g. "North America". Blank for a single figure. */
  group: string;
  value: number;
  /** e.g. "people", "USD m", "%", "NZD". */
  unit: string;
  date: string;
  url: string;
  by: string;
}

/** The company figures tab: Company, Ticker, Period, Metric, Group, Value, Unit and optionally Date, Source, Written by. */
export function readCompanyFigures(grid: string[][] | undefined): CompanyFigure[] {
  if (!grid?.length) return [];
  const hi = grid.findIndex((r) => r.some((c) => /^(company|name)$/i.test((c ?? '').trim())));
  if (hi < 0) return [];
  const head = grid[hi].map((h) => (h ?? '').trim().toLowerCase());
  const at = (re: RegExp) => head.findIndex((h) => re.test(h));
  const col = {
    company: at(/^(company|name)$/), ticker: at(/^(ticker|symbol|code)$/), period: at(/^(period|year|report)$/),
    metric: at(/^(metric|figure|measure|what)$/), group: at(/^(group|part|segment|market|split|breakdown)$/),
    value: at(/^(value|amount|number)$/), unit: at(/^(unit|units)$/), date: at(/^(date|when)$/),
    url: at(/^(source|link|url)$/), by: at(/^(written by|by|author|writer)$/),
  };
  if (col.metric < 0 || col.value < 0) return [];
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  return grid.slice(hi + 1)
    .map((r) => ({
      company: get(r, col.company), ticker: get(r, col.ticker).toUpperCase(), period: get(r, col.period),
      metric: get(r, col.metric), group: get(r, col.group), value: toNumber(get(r, col.value)), unit: get(r, col.unit),
      date: isoDate(get(r, col.date)), url: get(r, col.url), by: get(r, col.by),
    }))
    .filter((f) => (f.company || f.ticker) && f.metric && Number.isFinite(f.value));
}

const bare = (t: string) => t.trim().toUpperCase().replace(/\.(NZ|AX|US)$/, '');

/** The figures for one company, matched by ticker (with or without .NZ / .AX) or by name. */
export function figuresFor(rows: CompanyFigure[], name: string, ticker: string): CompanyFigure[] {
  const n = normName(name), t = bare(ticker);
  return rows.filter((x) => (t && x.ticker && bare(x.ticker) === t) || (n && x.company && normName(x.company) === n));
}

/**
 * Sort order of a period label: FY2025 → 2025, HY2026 (the half before FY2026) → 2025.5,
 * "Q2 2026" → 2026.5 − (4 − 2) × 0.25, "2024" → 2024. Unknown labels sort first.
 */
export function periodOrder(p: string): number {
  const y = /(\d{4})/.exec(p);
  if (!y) return -Infinity;
  const year = Number(y[1]);
  if (/\b(h1|hy|half|interim)/i.test(p)) return year - 0.5;
  const q = /\bq([1-4])\b/i.exec(p);
  if (q) return year - (4 - Number(q[1])) * 0.25;
  return year;
}

export interface FigureSeries {
  metric: string;
  unit: string;
  /** Oldest first. */
  points: { period: string; value: number; url: string }[];
}

export interface FigureSplit {
  metric: string;
  unit: string;
  /** Oldest first; each period's parts, biggest first. */
  periods: { period: string; url: string; parts: { group: string; value: number }[]; total: number }[];
  /** Every part seen, biggest in the latest period first. */
  groups: string[];
}

/** Groups a company's figures by metric: single figures become series, ones with a Group become splits. */
export function figureTables(rows: CompanyFigure[]): { series: FigureSeries[]; splits: FigureSplit[] } {
  const byMetric = new Map<string, CompanyFigure[]>();
  for (const r of rows) {
    const k = r.metric.trim();
    const key = [...byMetric.keys()].find((m) => m.toLowerCase() === k.toLowerCase()) ?? k;
    byMetric.set(key, [...(byMetric.get(key) ?? []), r]);
  }
  const series: FigureSeries[] = [];
  const splits: FigureSplit[] = [];
  for (const [metric, rs] of byMetric) {
    const unit = rs.find((r) => r.unit)?.unit ?? '';
    const periods = [...new Set(rs.map((r) => r.period))].sort((a, b) => periodOrder(a) - periodOrder(b) || a.localeCompare(b));
    if (rs.some((r) => r.group)) {
      const ps = periods.map((period) => {
        const here = rs.filter((r) => r.period === period && r.group);
        const parts = new Map<string, number>();
        for (const r of here) parts.set(r.group, r.value); // the last row for a part wins
        const list = [...parts].map(([group, value]) => ({ group, value })).sort((a, b) => b.value - a.value);
        return { period, url: here.find((r) => r.url)?.url ?? '', parts: list, total: list.reduce((s, x) => s + x.value, 0) };
      }).filter((p) => p.parts.length);
      if (!ps.length) continue;
      const latest = ps[ps.length - 1].parts.map((x) => x.group);
      const groups = [...latest, ...[...new Set(ps.flatMap((p) => p.parts.map((x) => x.group)))].filter((g) => !latest.includes(g))];
      splits.push({ metric, unit, periods: ps, groups });
    } else {
      const points = periods.map((period) => {
        const here = rs.filter((r) => r.period === period);
        const last = here[here.length - 1];
        return { period, value: last.value, url: here.find((r) => r.url)?.url ?? '' };
      });
      series.push({ metric, unit, points });
    }
  }
  return { series, splits };
}

/** Change from the previous point, as a fraction (null if there's nothing to compare). */
export const changeFrom = (now: number, before: number | undefined): number | null =>
  before == null || !Number.isFinite(before) || before === 0 ? null : now / Math.abs(before) - (before < 0 ? -1 : 1);

export interface MarginYear {
  year: number;
  gross: number | null;
  operating: number | null;
  net: number | null;
  fcf: number | null;
  /** Each as a share of revenue. */
  costOfSales: number | null;
  rnd: number | null;
  sga: number | null;
  sbc: number | null;
  /** Inventory as days of cost of sales. */
  stockDays: number | null;
  /** Change in the average share count from the year before. */
  sharesChange: number | null;
}

/** Margins and cost ratios for each year of the yearly figures. */
export function margins(f: Financials): MarginYear[] {
  return f.years.map((y, i) => {
    const rev = y.revenue != null && y.revenue > 0 ? y.revenue : null;
    const r = (x: number | undefined) => (rev != null && x != null && Number.isFinite(x) ? x / rev : null);
    const prev = i > 0 ? f.years[i - 1] : undefined;
    const cost = y.costOfRevenue != null ? Math.abs(y.costOfRevenue) : null;
    return {
      year: y.year,
      gross: r(y.grossProfit), operating: r(y.operatingIncome), net: r(y.netIncome), fcf: r(y.freeCashFlow),
      costOfSales: cost != null ? r(cost) : null,
      rnd: r(y.rnd != null ? Math.abs(y.rnd) : undefined), sga: r(y.sga != null ? Math.abs(y.sga) : undefined), sbc: r(y.sbc != null ? Math.abs(y.sbc) : undefined),
      stockDays: y.inventory != null && cost != null && cost > 0 ? (y.inventory / cost) * 365 : null,
      sharesChange: y.shares != null && prev?.shares ? y.shares / prev.shares - 1 : null,
    };
  });
}
