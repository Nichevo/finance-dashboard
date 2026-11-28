/**
 * The quick read at the top of a company page, its valuation against its own past, its dividends
 * and your own position in it. Pure functions of price history, yearly figures, holdings and
 * assumptions, so they run in tests.
 */
import type { Check, CheckArea, Financials } from './company';
import { normName } from './company';
import type { Holding } from './invest';
import type { PriceHistory } from './price';
import type { CompanyEvent } from './events';
import type { AssumptionDef, Assumptions } from './scenario';

const DAY = 864e5;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const ok = (n: number | null | undefined): n is number => n != null && Number.isFinite(n);

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

// ── Price range ───────────────────────────────────────────────────────────────

export interface Range52 {
  last: number;
  lastDate: string;
  /** Change on the close before, as a fraction (null with one close). */
  day: number | null;
  low: number;
  high: number;
  /** Where the last close sits between the low (0) and the high (1). */
  at: number;
}

/** Last close, the move on the day before, and the range over the last year (52 weeks). */
export function range52(h: PriceHistory | null): Range52 | null {
  if (!h || !h.closes.length) return null;
  const n = h.closes.length, last = h.closes[n - 1], lastDate = h.dates[n - 1];
  const from = t(lastDate) - 365 * DAY;
  const year = h.closes.filter((_, i) => t(h.dates[i]) >= from);
  const low = Math.min(...year), high = Math.max(...year);
  return { last, lastDate, day: n > 1 ? last / h.closes[n - 2] - 1 : null, low, high, at: high > low ? (last - low) / (high - low) : 1 };
}

// ── Your position ─────────────────────────────────────────────────────────────

export interface Position {
  /** Value now in your currency, from the holdings workbook. */
  value: number;
  /** What you paid in total, when every matching row has a cost. */
  cost: number | null;
  /** Number of shares, when every matching row has units. */
  units: number | null;
  platforms: number;
  /** Share of all investments. */
  share: number;
  gain: number | null;
  gainPct: number | null;
}

/** "Example Co (EXC) – ordinary shares" → name "Example Co", ticker "EXC"; "Example Co shares" → "Example Co". */
export function nameAndTicker(s: string): { name: string; ticker: string } {
  const m = /^(.*?)\s*\(([A-Z0-9.:-]{1,12})\)/.exec(s.trim());
  return { name: (m ? m[1] : s).replace(/\s+(shares|ordinary shares|stock)$/i, '').trim(), ticker: m ? m[2] : '' };
}
const bare = (x: string) => x.trim().toUpperCase().replace(/\.(NZ|AX|US)$/, '');

/** The Sector column of the first holdings row for a company (matched by ticker in brackets or name), or ''. */
export function holdingSector(holdings: Holding[], name: string, ticker: string): string {
  const n = normName(name), tk = bare(ticker);
  return holdings.find((h) => { const x = nameAndTicker(h.name); return !!h.sector && ((tk && x.ticker && bare(x.ticker) === tk) || (n && normName(x.name) === n)); })?.sector ?? '';
}

/** Your holdings of one company across platforms, matched by ticker in brackets or by name. Null when you hold none. */
export function position(holdings: Holding[], name: string, ticker: string): Position | null {
  const n = normName(name), tk = bare(ticker);
  const rows = holdings.filter((h) => {
    const x = nameAndTicker(h.name);
    return (tk && x.ticker && bare(x.ticker) === tk) || (n && normName(x.name) === n);
  });
  if (!rows.length) return null;
  const all = holdings.reduce((s, h) => s + (ok(h.value) ? h.value : 0), 0);
  const value = rows.reduce((s, h) => s + (ok(h.value) ? h.value : 0), 0);
  const cost = rows.every((h) => ok(h.cost) && h.cost! > 0) ? rows.reduce((s, h) => s + h.cost!, 0) : null;
  const units = rows.every((h) => ok(h.units) && h.units! > 0) ? rows.reduce((s, h) => s + h.units!, 0) : null;
  return {
    value, cost, units, platforms: new Set(rows.map((h) => h.platform)).size, share: all ? value / all : 0,
    gain: cost != null ? value - cost : null, gainPct: cost ? value / cost - 1 : null,
  };
}

/**
 * Your average cost per share in the share's own currency, converted at today's exchange rate
 * (the rate implied by the holding's value, its units and the last price). Null without units and cost.
 */
export function averageCost(p: Position | null, lastPrice: number | null): number | null {
  if (!p || !p.units || p.cost == null || !ok(lastPrice) || lastPrice <= 0 || p.value <= 0) return null;
  const fx = p.value / p.units / lastPrice; // your currency per unit of the share's currency
  return p.cost / p.units / fx;
}

// ── Scorecard ─────────────────────────────────────────────────────────────────

export interface ScoreRow { key: string; label: string; pass: number; known: number }

const AREA_LABEL: Record<CheckArea, string> = { past: 'Past', health: 'Health', dividends: 'Dividends' };

/** Passes out of known checks in each area, plus Value from the valuation checks when there are any. */
export function scorecard(list: Check[], value: { label: string; pass: boolean | null }[] = []): ScoreRow[] {
  const rows: ScoreRow[] = [];
  const known = value.filter((v) => v.pass != null);
  if (known.length) rows.push({ key: 'value', label: 'Value', pass: known.filter((v) => v.pass).length, known: known.length });
  for (const area of ['past', 'health', 'dividends'] as CheckArea[]) {
    const cs = list.filter((c) => c.area === area && c.pass != null);
    if (cs.length) rows.push({ key: area, label: AREA_LABEL[area], pass: cs.filter((c) => c.pass).length, known: cs.length });
  }
  return rows;
}

// ── P/E against its own past ──────────────────────────────────────────────────

export interface PeBand {
  dates: string[];
  pe: number[];
  now: number;
  median: number;
  /** Middle 80%: the 10th and 90th percentiles. */
  low: number;
  high: number;
  /** Share of past days with a lower P/E than now (0 to 1). */
  rank: number;
  years: number;
}

/**
 * P/E each week: the close over the earnings per share of the latest financial year reported by
 * then (a year's figures count from three months after it ends). Only years with positive EPS,
 * and only when the price and the figures are in the same currency. Null with under two years.
 */
export function peBand(h: PriceHistory | null, fin: Financials | null): PeBand | null {
  if (!h || !fin || (h.currency && fin.currency && h.currency !== fin.currency)) return null;
  const eps = fin.years.filter((y) => ok(y.eps)).map((y) => ({ from: `${y.year + 1}-04-01`, eps: y.eps! }));
  if (!eps.length) return null;
  const dates: string[] = [], pe: number[] = [];
  let lastWeek = -1;
  h.closes.forEach((c, i) => {
    const d = h.dates[i];
    const wk = Math.floor(t(d) / (7 * DAY));
    if (wk === lastWeek && i !== h.closes.length - 1) return;
    lastWeek = wk;
    const e = [...eps].reverse().find((x) => x.from <= d);
    if (!e || e.eps <= 0) return;
    dates.push(d); pe.push(c / e.eps);
  });
  if (pe.length < 104) return null;
  const sorted = [...pe].sort((a, b) => a - b), now = pe[pe.length - 1];
  return {
    dates, pe, now, median: quantile(sorted, 0.5), low: quantile(sorted, 0.1), high: quantile(sorted, 0.9),
    rank: sorted.filter((x) => x < now).length / sorted.length,
    years: (t(dates[dates.length - 1]) - t(dates[0])) / (365.25 * DAY),
  };
}

// ── What today's price expects ────────────────────────────────────────────────

export const EXPECT_DEFS: AssumptionDef[] = [
  { key: 'years', label: 'Years ahead', min: 5, max: 15, step: 1, default: 10, format: 'number' },
  { key: 'endPe', label: 'P/E at the end', min: 8, max: 40, step: 1, default: 18, format: 'number' },
  { key: 'want', label: 'Return you want a year', min: 0.04, max: 0.15, step: 0.005, default: 0.08, format: 'percent' },
];

/** Start the end P/E at the company's own median (kept within the slider), else the default. */
export function expectDefs(band: PeBand | null): AssumptionDef[] {
  return EXPECT_DEFS.map((d) => (d.key === 'endPe' && band ? { ...d, default: Math.round(Math.min(d.max, Math.max(d.min, band.median))) } : d));
}

/**
 * The yearly growth in earnings per share that today's price needs to return `want` a year, if the
 * share ends at `endPe` after `years` (dividends left out, so it is a little demanding).
 * price × (1 + want)^years = eps × (1 + g)^years × endPe.
 */
export function impliedGrowth(price: number | null, eps: number | null | undefined, a: Assumptions): number | null {
  if (!ok(price) || price <= 0 || !ok(eps) || eps <= 0 || !(a.endPe > 0) || !(a.years > 0)) return null;
  return ((price * (1 + a.want) ** a.years) / (eps * a.endPe)) ** (1 / a.years) - 1;
}

/** Yearly growth of a figure over up to `n` years to the latest year (both ends positive). */
export function pastGrowth(fin: Financials | null, key: 'eps' | 'revenue', n = 5): { rate: number; years: number } | null {
  const ys = (fin?.years ?? []).filter((y) => ok(y[key]) && y[key]! > 0);
  if (ys.length < 2) return null;
  const last = ys[ys.length - 1];
  const first = ys.find((y) => y.year >= last.year - n) ?? ys[0];
  const years = last.year - first.year;
  return years > 0 ? { rate: (last[key]! / first[key]!) ** (1 / years) - 1, years } : null;
}

/** Simple valuation checks for the scorecard. */
export function valueChecks(band: PeBand | null, expected: number | null, past: { rate: number } | null): { label: string; pass: boolean | null }[] {
  return [
    { label: 'P/E below its own median', pass: band ? band.now < band.median : null },
    { label: 'Price expects less growth than the last 5 years', pass: expected != null && past ? expected < past.rate : null },
  ];
}

// ── Dividends ─────────────────────────────────────────────────────────────────

export interface DividendYear { year: number; payments: number[]; total: number }

export interface Dividends {
  years: DividendYear[];
  /** Paid in the last 12 months, per share, and as a share of the last price. */
  last12: number;
  yield: number | null;
  /** Yield with NZ imputation credits added back, when the imputed share is known. */
  grossYield: number | null;
  /** Yearly growth of the full-year totals over up to 5 years. */
  growth: number | null;
  /** Latest yearly dividend per share over earnings per share. */
  payout: number | null;
  last: { date: string; amount: number } | null;
}

/** NZ company tax rate: imputation credits gross a dividend up by 28/72 of its imputed part. */
export const NZ_COMPANY_TAX = 0.28;
export const grossUp = (cash: number, imputed: number) => cash * (1 + (imputed * NZ_COMPANY_TAX) / (1 - NZ_COMPANY_TAX));

/** Dividends by calendar year of the ex-date, with yields, growth and payout. `imputed` is 0 to 1 (NZ shares only). */
export function dividends(h: PriceHistory | null, fin: Financials | null, imputed: number | null): Dividends | null {
  const ds = h?.dividends ?? [];
  if (!h || !ds.length || !h.closes.length) return null;
  const lastDate = h.dates[h.dates.length - 1], lastPrice = h.closes[h.closes.length - 1];
  const byYear = new Map<number, number[]>();
  for (const d of ds) {
    const y = Number(d.date.slice(0, 4));
    byYear.set(y, [...(byYear.get(y) ?? []), d.amount]);
  }
  const years = [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([year, payments]) => ({ year, payments, total: payments.reduce((s, x) => s + x, 0) }));
  const from = t(lastDate) - 365 * DAY;
  const last12 = ds.filter((d) => t(d.date) > from).reduce((s, d) => s + d.amount, 0);
  const yld = last12 > 0 ? last12 / lastPrice : null;
  // Growth over full years only: the current year may be part-paid.
  const full = years.filter((y) => y.year < Number(lastDate.slice(0, 4)) && y.total > 0);
  let growth: number | null = null;
  if (full.length >= 2) {
    const b = full[full.length - 1], a = full.find((y) => y.year >= b.year - 5) ?? full[0];
    if (b.year > a.year) growth = (b.total / a.total) ** (1 / (b.year - a.year)) - 1;
  }
  const fy = [...(fin?.years ?? [])].reverse().find((y) => ok(y.dps) && ok(y.eps) && y.eps! > 0);
  const sameCur = !fin || !h.currency || fin.currency === h.currency;
  return {
    years, last12, yield: yld,
    grossYield: yld != null && imputed != null && imputed > 0 ? grossUp(yld, imputed) : null,
    growth,
    payout: fy && sameCur ? fy.dps! / fy.eps! : null,
    last: ds[ds.length - 1] ?? null,
  };
}

/** The imputed share of a company's dividends from a Company figures row (metric "Imputation", as % or 0 to 1). */
export function imputationOf(rows: { metric: string; value: number; period: string }[]): number | null {
  const r = rows.filter((x) => /^imputation|imputed|imputation credits?/i.test(x.metric)).sort((a, b) => a.period.localeCompare(b.period)).at(-1);
  if (!r || !ok(r.value)) return null;
  const v = r.value > 1 ? r.value / 100 : r.value;
  return v >= 0 && v <= 1 ? v : null;
}

// ── Total return and comparisons ──────────────────────────────────────────────

/** Price with dividends reinvested on their ex-dates, starting at the first close. */
export function totalReturn(h: PriceHistory): number[] {
  const divs = new Map<string, number>();
  for (const d of h.dividends ?? []) divs.set(d.date, (divs.get(d.date) ?? 0) + d.amount);
  // A dividend on a day without a close goes on the next close.
  const sortedDivs = [...divs.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  let k = 0;
  const out: number[] = [];
  h.closes.forEach((c, i) => {
    if (i === 0) { while (k < sortedDivs.length && sortedDivs[k][0] <= h.dates[0]) k++; out.push(c); return; }
    let div = 0;
    while (k < sortedDivs.length && sortedDivs[k][0] <= h.dates[i]) { div += sortedDivs[k][1]; k++; }
    out.push(out[i - 1] * ((c + div) / h.closes[i - 1]));
  });
  return out;
}

/** The index to compare a share with: NZX 50 for NZX shares, ASX 200 for ASX shares, else the S&P 500. */
export function homeIndex(symbol: string): { symbol: string; label: string } {
  if (/\.NZ$/i.test(symbol)) return { symbol: '^NZ50', label: 'NZX 50' };
  if (/\.AX$/i.test(symbol)) return { symbol: '^AXJO', label: 'ASX 200' };
  return { symbol: '^GSPC', label: 'S&P 500' };
}

/** Lines on the dates of the first, each rebased to 100 at its first value (carrying the last close over gaps). */
export function rebaseOn(dates: string[], series: { dates: string[]; values: number[] }[]): number[][] {
  return series.map((s) => {
    const out: number[] = [];
    let j = 0, last = NaN, base = NaN;
    for (const d of dates) {
      while (j < s.dates.length && s.dates[j] <= d) { last = s.values[j]; j++; }
      if (Number.isNaN(base) && ok(last)) base = last;
      out.push(ok(last) && ok(base) ? (last / base) * 100 : NaN);
    }
    return out;
  });
}

/** Yearly rate of a change over the years between two dates (null under a year). */
export function perYear(change: number, from: string, to: string): number | null {
  const y = (t(to) - t(from)) / (365.25 * DAY);
  return y >= 1 ? (1 + change) ** (1 / y) - 1 : null;
}

// ── Beta, trading and your buys ───────────────────────────────────────────────

/** Weekly closes (the last close of each week) as date → close. */
export function weekly(h: PriceHistory, from: string): Map<string, number> {
  const out = new Map<string, number>();
  h.dates.forEach((d, i) => {
    if (d < from) return;
    const ms = t(d), day = new Date(ms).getUTCDay();
    const monday = new Date(ms - ((day + 6) % 7) * DAY).toISOString().slice(0, 10);
    out.set(monday, h.closes[i]);
  });
  return out;
}

/**
 * Beta: how much the share tends to move when the index moves, from weekly returns over up to
 * `years` (1 = moves with the market, 2 = twice as much). Null with under a year of shared weeks.
 */
export function beta(share: PriceHistory | null, index: PriceHistory | null, years = 5): { beta: number; weeks: number } | null {
  if (!share?.closes.length || !index?.closes.length) return null;
  const last = share.dates[share.dates.length - 1];
  const from = new Date(t(last) - years * 365.25 * DAY).toISOString().slice(0, 10);
  const a = weekly(share, from), b = weekly(index, from);
  const weeks = [...a.keys()].filter((k) => b.has(k)).sort();
  const ra: number[] = [], rb: number[] = [];
  for (let i = 1; i < weeks.length; i++) {
    ra.push(a.get(weeks[i])! / a.get(weeks[i - 1])! - 1);
    rb.push(b.get(weeks[i])! / b.get(weeks[i - 1])! - 1);
  }
  if (ra.length < 50) return null;
  const ma = ra.reduce((s, x) => s + x, 0) / ra.length, mb = rb.reduce((s, x) => s + x, 0) / rb.length;
  let cov = 0, vb = 0;
  for (let i = 0; i < ra.length; i++) { cov += (ra[i] - ma) * (rb[i] - mb); vb += (rb[i] - mb) ** 2; }
  return vb > 0 ? { beta: cov / vb, weeks: ra.length } : null;
}

/** Average shares traded a day over the last `days` (about 3 months), and that in money at the last price. */
export function trading(h: PriceHistory | null, days = 91): { shares: number; value: number } | null {
  if (!h?.volumes?.length) return null;
  const from = t(h.dates[h.dates.length - 1]) - days * DAY;
  const v = h.volumes.filter((x, i) => t(h.dates[i]) > from && Number.isFinite(x));
  if (!v.length) return null;
  const shares = v.reduce((s, x) => s + x, 0) / v.length;
  return { shares, value: shares * h.closes[h.closes.length - 1] };
}

/** Your purchases of a company as chart events, from holdings rows with a Bought date. */
export function buyEvents(holdings: Holding[], name: string, ticker: string): CompanyEvent[] {
  const n = normName(name), tk = bare(ticker);
  return holdings
    .filter((h) => h.bought && (() => { const x = nameAndTicker(h.name); return (tk && x.ticker && bare(x.ticker) === tk) || (n && normName(x.name) === n); })())
    .map((h) => ({
      date: h.bought!, kind: 'buy' as const,
      title: `You bought${h.units && Number.isFinite(h.units) ? ` ${h.units.toLocaleString('en-US')} shares` : ''}`,
      detail: h.platform ? `on ${h.platform}` : undefined,
    }));
}

/**
 * "Why it moved": for each big price move, the headline published closest to it (from two days
 * before to three days after), added as its link and detail.
 */
export function explainMoves(events: CompanyEvent[], news: { title: string; link: string; source: string; date: string }[]): CompanyEvent[] {
  return events.map((e) => {
    if (e.kind !== 'move' || e.url) return e;
    const hits = news
      .filter((x) => x.date && t(x.date) >= t(e.date) - 2 * DAY && t(x.date) <= t(e.date) + 3 * DAY)
      .sort((a, b) => Math.abs(t(a.date) - t(e.date)) - Math.abs(t(b.date) - t(e.date)));
    return hits.length ? { ...e, url: hits[0].link, detail: `News: ${hits[0].title}${hits[0].source ? ` (${hits[0].source})` : ''}` } : e;
  });
}
