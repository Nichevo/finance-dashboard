/**
 * Calendar-year returns for markets, for the Years tab (Investments → Companies → Years):
 * - "Where this year sits": every year stacked in return bands, with this year's place.
 * - "Year by year": several markets and commodities ranked best to worst each year.
 * Pure functions of price histories (or a sheet tab) and settings, so they run in tests.
 */
import type { PriceHistory } from './price';
import type { AssumptionDef, Assumptions } from './scenario';

export const YEARS_ASSUMPTIONS: AssumptionDef[] = [
  { key: 'band', label: 'Band width (percent)', min: 5, max: 20, step: 5, default: 10, format: 'number' },
  { key: 'recent', label: '"Recent years" highlight covers (years)', min: 3, max: 30, step: 1, default: 10, format: 'number' },
  { key: 'since', label: 'Highlight years from (0 = off)', min: 0, max: 2030, step: 1, default: 0, format: 'number' },
  { key: 'quiltYears', label: 'Year by year: years shown', min: 3, max: 25, step: 1, default: 11, format: 'number' },
];
export const YEARS_DEFAULTS: Assumptions = Object.fromEntries(YEARS_ASSUMPTIONS.map((d) => [d.key, d.default]));

/** Markets offered on "Where this year sits" when the sheet has no `years_markets` setting. */
export const DEFAULT_YEARS_MARKETS = 'S&P 500 (^GSPC), NZX 50 (^NZ50), ASX 200 (^AXJO), Nasdaq (^IXIC), Dow Jones (^DJI), MSCI World (URTH)';
/** Rows of "Year by year" when the sheet has no `years_compare` setting. */
export const DEFAULT_YEARS_COMPARE = 'NZX 50 (^NZ50), ASX 200 (^AXJO), S&P 500 (^GSPC), Nasdaq (^IXIC), Emerging (EEM), Gold (GC=F), Oil (CL=F), Bitcoin (BTC-USD)';

export interface YearReturn {
  year: number;
  /** Percent, e.g. 12.5 for +12.5%. */
  ret: number;
  /** True for the year still running (return so far). */
  partial: boolean;
}

/**
 * Year-end close against the previous year-end close (the previous year's last point must be in Oct to Dec).
 * The running year (the year of `today`) is the return so far and marked partial.
 */
export function yearlyReturns(h: Pick<PriceHistory, 'dates' | 'closes'>, today: string): YearReturn[] {
  const last = new Map<number, { date: string; close: number }>();
  h.dates.forEach((d, i) => {
    const y = Number(d.slice(0, 4)), c = h.closes[i];
    if (!Number.isFinite(y) || !(c > 0)) return;
    const was = last.get(y);
    if (!was || d >= was.date) last.set(y, { date: d, close: c });
  });
  const years = [...last.keys()].sort((a, b) => a - b);
  const thisYear = Number(today.slice(0, 4));
  const out: YearReturn[] = [];
  for (let i = 1; i < years.length; i++) {
    const y = years[i], prev = last.get(years[i - 1])!;
    if (years[i - 1] !== y - 1) continue;
    // The year before must reach its last quarter (Yahoo sometimes gives quarterly points dated Oct 1 for Oct to Dec).
    if (Number(prev.date.slice(5, 7)) < 10) continue;
    const end = last.get(y)!;
    out.push({ year: y, ret: round1((end.close / prev.close - 1) * 100), partial: y >= thisYear });
  }
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Converts local-currency returns to NZD, given the yearly returns of NZD against that currency (e.g. NZDUSD=X). */
export function inNzd(rows: YearReturn[], nzdVsLocal: YearReturn[]): YearReturn[] {
  const fx = new Map(nzdVsLocal.map((r) => [r.year, r.ret]));
  return rows.filter((r) => fx.has(r.year)).map((r) => ({ ...r, ret: round1(((1 + r.ret / 100) / (1 + fx.get(r.year)! / 100) - 1) * 100) }));
}

/** The Yahoo symbol of NZD against a currency, or '' for NZD itself. */
export function nzdPair(currency: string): string {
  const c = (currency || '').toUpperCase();
  return !c || c === 'NZD' ? '' : `NZD${c}=X`;
}

export interface Band {
  /** Lower edge in percent, e.g. 10 for the 10 to 20% band. The outer bands are open-ended. */
  from: number;
  to: number;
  label: string;
  rows: YearReturn[];
}

/**
 * Bands of `width` percent from `lo` to `hi`; returns beyond them join the outer bands.
 * Each band's years are oldest first.
 */
export function bands(rows: YearReturn[], width = 10, lo = -50, hi = 50): Band[] {
  const w = width > 0 ? width : 10;
  const n = Math.max(1, Math.round((hi - lo) / w));
  const out: Band[] = Array.from({ length: n }, (_, i) => {
    const from = lo + i * w, to = from + w;
    return { from, to, label: i === 0 ? `under ${to}%` : i === n - 1 ? `${from}% or more` : `${from} to ${to}%`, rows: [] };
  });
  for (const r of [...rows].sort((a, b) => a.year - b.year)) out[bandIndex(r.ret, w, lo, n)].rows.push(r);
  return out;
}

export function bandIndex(ret: number, width: number, lo: number, n: number): number {
  return Math.max(0, Math.min(n - 1, Math.floor((ret - lo) / width)));
}

export interface YearStory {
  year: number;
  ret: number;
  partial: boolean;
  /** Finished years before it counts against (all finished years other than this one). */
  n: number;
  firstYear: number;
  /** Share of finished years that were up (0-1). */
  upShare: number;
  median: number;
  /** 1 = best of all years including this one. */
  rank: number;
  of: number;
  band: Band;
  /** Finished years (not this one) in the same band. */
  inBand: number;
  mostCommon: boolean;
  /** Up (or down) years in a row ending with this year, signed: 3 = third up year, -2 = second down year. */
  streak: number;
  /** "Best since 1997" / "Worst since 2008": the last year that was better (worse), when 10+ years back. */
  bestSince: number | null;
  worstSince: number | null;
  lines: string[];
}

/** What to say about one year (the current one by default) against the rest of the history. */
export function yearStory(rows: YearReturn[], width = 10, year?: number): YearStory | null {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => a.year - b.year);
  const me = year == null ? sorted[sorted.length - 1] : sorted.find((r) => r.year === year);
  if (!me) return null;
  const others = sorted.filter((r) => r.year !== me.year && !r.partial);
  const bs = bands(others, width);
  const idx = bandIndex(me.ret, width, -50, bs.length);
  const band = bs[idx];
  const most = Math.max(...bs.map((b) => b.rows.length));
  const rets = others.map((r) => r.ret).sort((a, b) => a - b);
  const median = rets.length ? (rets.length % 2 ? rets[(rets.length - 1) / 2] : round1((rets[rets.length / 2 - 1] + rets[rets.length / 2]) / 2)) : 0;
  let streak = 0;
  const up = me.ret > 0;
  if (me.ret !== 0) {
    for (let i = sorted.indexOf(me); i >= 0; i--) {
      const r = sorted[i];
      if (r.ret === 0 || r.ret > 0 !== up || (r !== me && r.year !== sorted[i + 1].year - 1)) break;
      streak += up ? 1 : -1;
    }
  }
  const before = sorted.filter((r) => r.year < me.year);
  const better = [...before].reverse().find((r) => r.ret >= me.ret);
  const worse = [...before].reverse().find((r) => r.ret <= me.ret);
  const bestSince = before.length && me.ret > 0 ? (better ? (me.year - better.year >= 10 ? better.year : null) : null) : null;
  const worstSince = before.length && me.ret < 0 ? (worse ? (me.year - worse.year >= 10 ? worse.year : null) : null) : null;
  const story: YearStory = {
    year: me.year, ret: me.ret, partial: me.partial, n: others.length, firstYear: sorted[0].year,
    upShare: others.length ? others.filter((r) => r.ret > 0).length / others.length : 0, median,
    rank: others.filter((r) => r.ret > me.ret).length + 1, of: others.length + 1,
    band, inBand: band.rows.length, mostCommon: band.rows.length === most && most > 0, streak, bestSince, worstSince, lines: [],
  };
  story.lines = storyLines(story);
  return story;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** Plain sentences for the story card. */
export function storyLines(s: YearStory): string[] {
  const out: string[] = [];
  const where = s.mostCommon ? `the most common band (${s.band.label})` : `the ${s.band.label} band`;
  out.push(`In ${where}, where ${s.inBand} of ${s.n} years ended.`);
  if (Math.abs(s.streak) >= 2) out.push(`${ordinal(Math.abs(s.streak))} ${s.streak > 0 ? 'up' : 'down'} year in a row.`);
  if (s.bestSince) out.push(`Best year since ${s.bestSince}.`);
  else if (s.worstSince) out.push(`Worst year since ${s.worstSince}.`);
  else if (s.rank === 1 && s.n >= 10) out.push(`Best year in the ${s.n + 1} years shown.`);
  else if (s.rank === s.of && s.n >= 10) out.push(`Worst year in the ${s.n + 1} years shown.`);
  return out;
}

export interface QuiltCell { name: string; ret: number; partial: boolean }
export interface QuiltYear { year: number; cells: QuiltCell[] }

/** Each year's returns ranked best first, for the last `count` years any series has. */
export function quilt(series: { name: string; rows: YearReturn[] }[], count = 11): QuiltYear[] {
  const years = [...new Set(series.flatMap((s) => s.rows.map((r) => r.year)))].sort((a, b) => a - b).slice(-Math.max(1, count));
  return years.map((year) => ({
    year,
    cells: series.flatMap((s) => {
      const r = s.rows.find((x) => x.year === year);
      return r ? [{ name: s.name, ret: r.ret, partial: r.partial }] : [];
    }).sort((a, b) => b.ret - a.ret),
  }));
}

/** How often a series came top: in all years shown, and in the last five. */
export function leadCount(q: QuiltYear[], name: string): { top: number; years: number; lastFive: number } {
  const tops = q.filter((y) => y.cells[0]?.name === name).map((y) => y.year);
  const lastFive = q.slice(-5).filter((y) => tops.includes(y.year)).length;
  return { top: tops.length, years: q.length, lastFive };
}

/**
 * A sheet tab of yearly returns: a header row with "Year" and one column per series, then one row a year.
 * Values are percent ("12.5", "12.5%" or "-3"); blank cells are skipped. A year marked with * (e.g. "2026*") is partial.
 */
export function readYearlyTab(grid: string[][] | undefined): { name: string; rows: YearReturn[] }[] {
  if (!grid?.length) return [];
  const head = grid[0].map((h) => (h ?? '').trim());
  const yc = head.findIndex((h) => /^year$/i.test(h));
  if (yc < 0) return [];
  const out = head.map((name, c) => ({ name, rows: [] as YearReturn[], c })).filter((s) => s.c !== yc && s.name);
  for (const row of grid.slice(1)) {
    const ym = /^(\d{4})(\*)?$/.exec((row[yc] ?? '').trim());
    if (!ym) continue;
    for (const s of out) {
      const v = Number((row[s.c] ?? '').replace(/[%,\s+]/g, ''));
      if ((row[s.c] ?? '').trim() !== '' && Number.isFinite(v)) s.rows.push({ year: Number(ym[1]), ret: v, partial: !!ym[2] });
    }
  }
  return out.filter((s) => s.rows.length).map(({ name, rows }) => ({ name, rows: rows.sort((a, b) => a.year - b.year) }));
}
