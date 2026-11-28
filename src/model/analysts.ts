/**
 * Analyst price targets, ratings and results against forecast. From Yahoo Finance's quoteSummary
 * when it answers, else from Company figures rows: Metric `Price target` (Group `Low`, `Average`,
 * `High`, `Analysts`) and `EPS forecast` (per Period, compared with the `EPS` rows or Yahoo's figures).
 */
import type { CompanyFigure } from './companyFigures';

export interface Analysts {
  low: number | null;
  mean: number | null;
  high: number | null;
  count: number | null;
  currency: string;
  /** Yahoo's 1 (strong buy) to 5 (sell) average, and its word for it. */
  rating: number | null;
  ratingKey: string;
  /** This month's buy / hold / sell counts. */
  trend: { buy: number; hold: number; sell: number } | null;
  /** Latest results against the forecast, oldest first. */
  beats: { period: string; actual: number; estimate: number; surprise: number }[];
  source: 'Yahoo Finance' | 'Company figures';
}

type Raw = { raw?: number } | number | undefined | null;
const num = (x: Raw): number | null => {
  const v = typeof x === 'number' ? x : x?.raw;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export function readYahooAnalysts(json: any): Analysts | null {
  const r = json?.quoteSummary?.result?.[0];
  if (!r) return null;
  const f = r.financialData ?? {};
  const t = (r.recommendationTrend?.trend ?? []).find((x: any) => x?.period === '0m');
  const trend = t ? { buy: (t.strongBuy ?? 0) + (t.buy ?? 0), hold: t.hold ?? 0, sell: (t.sell ?? 0) + (t.strongSell ?? 0) } : null;
  const beats = (r.earningsHistory?.history ?? [])
    .map((h: any) => ({ period: String(h?.quarter?.fmt ?? h?.period ?? ''), actual: num(h?.epsActual), estimate: num(h?.epsEstimate) }))
    .filter((h: any) => h.actual != null && h.estimate != null && h.estimate !== 0)
    .map((h: any) => ({ period: h.period, actual: h.actual, estimate: h.estimate, surprise: h.actual / h.estimate - 1 }));
  const a: Analysts = {
    low: num(f.targetLowPrice), mean: num(f.targetMeanPrice), high: num(f.targetHighPrice), count: num(f.numberOfAnalystOpinions),
    currency: String(f.financialCurrency ?? ''), rating: num(f.recommendationMean), ratingKey: String(f.recommendationKey ?? '').replace(/_/g, ' '),
    trend: trend && trend.buy + trend.hold + trend.sell > 0 ? trend : null, beats, source: 'Yahoo Finance',
  };
  return a.mean != null || a.trend || beats.length ? a : null;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** The same from Company figures rows, using the latest Period with a Price target. */
export function sheetAnalysts(figures: CompanyFigure[], eps: { period: string; value: number }[] = []): Analysts | null {
  const targets = figures.filter((f) => /^(price )?target/i.test(f.metric));
  const latest = [...new Set(targets.map((f) => f.period))].sort().at(-1);
  const at = (re: RegExp) => targets.find((f) => f.period === latest && re.test(f.group))?.value ?? null;
  const forecasts = figures.filter((f) => /^eps forecast/i.test(f.metric));
  const actual = [...eps, ...figures.filter((f) => /^(diluted )?eps$/i.test(f.metric) && !f.group).map((f) => ({ period: f.period, value: f.value }))];
  const beats = forecasts.flatMap((f) => {
    const a = actual.find((x) => x.period.toUpperCase() === f.period.toUpperCase());
    return a && f.value ? [{ period: f.period, actual: a.value, estimate: f.value, surprise: a.value / f.value - 1 }] : [];
  }).sort((x, y) => x.period.localeCompare(y.period)).slice(-4);
  const mean = at(/^(average|mean|median)?$/i);
  if (mean == null && !beats.length) return null;
  return {
    low: at(/^low/i), mean, high: at(/^high/i), count: at(/^(analysts|count|number)/i),
    currency: targets.find((f) => f.period === latest)?.unit ?? '', rating: null, ratingKey: '', trend: null, beats, source: 'Company figures',
  };
}

/** Yahoo first; the sheet fills what Yahoo lacks. */
export function mergeAnalysts(y: Analysts | null, s: Analysts | null): Analysts | null {
  if (!y) return s;
  if (!s) return y;
  return { ...y, beats: y.beats.length ? y.beats : s.beats, ...(y.mean == null ? { low: s.low, mean: s.mean, high: s.high, count: s.count } : {}) };
}
