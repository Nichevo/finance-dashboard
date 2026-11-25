/**
 * Comparison companies ("peers") and a side-by-side table of their main numbers.
 *
 * Peers come from rows with Kind "Peer" in the Company notes tab (written by the notes writer or
 * by you: Headline = the peer's name with its ticker in brackets, Detail = why it's comparable),
 * and, when there are none, from Yahoo Finance's list of similar companies. Pure functions.
 */
import type { Financials, YearFigures } from './company';
import type { CompanyNote } from './events';

export interface Peer {
  name: string;
  ticker: string;
  why: string;
  url: string;
  from: 'notes' | 'yahoo';
}

export const PEER_KIND = /peer|compar|competitor|rival/i;

/** "Example Co (EXC)" → name and ticker; a bare ticker is taken as both. */
export function splitNameTicker(s: string): { name: string; ticker: string } {
  const t = s.trim();
  const m = /^(.*?)\s*\(([A-Za-z0-9.:\-]{1,14})\)\s*$/.exec(t);
  if (m) return { name: m[1].trim() || m[2].toUpperCase(), ticker: m[2].toUpperCase() };
  if (/^[A-Z0-9]{1,6}(\.[A-Z]{1,3})?$/.test(t)) return { name: t, ticker: t };
  return { name: t, ticker: '' };
}

/** Peer rows of a company's notes; the latest row for each peer wins. */
export function peersFromNotes(notes: CompanyNote[]): Peer[] {
  const out = new Map<string, Peer>();
  for (const n of notes.filter((x) => PEER_KIND.test(x.kind))) {
    const { name, ticker } = splitNameTicker(n.title || n.detail);
    if (!name) continue;
    out.set((ticker || name).toUpperCase(), { name, ticker, why: n.title ? n.detail : '', url: n.url, from: 'notes' });
  }
  return [...out.values()];
}

/** Yahoo's recommendationsbysymbol answer → similar tickers. */
export function readYahooPeers(json: unknown): string[] {
  const res = (json as { finance?: { result?: { recommendedSymbols?: { symbol?: string }[] }[] } })?.finance?.result ?? [];
  return [...new Set(res.flatMap((r) => (r.recommendedSymbols ?? []).map((x) => String(x.symbol ?? '').toUpperCase())).filter((s) => /^[A-Z0-9.\-]{1,15}$/.test(s)))];
}

/** Your peers first, then Yahoo's, without the company itself or duplicates, at most `max`. */
export function choosePeers(fromNotes: Peer[], yahoo: string[], self: string, max = 6): Peer[] {
  const bare = (t: string) => t.toUpperCase().replace(/\.(US)$/, '');
  const seen = new Set([bare(self)].filter(Boolean));
  const out: Peer[] = [];
  for (const p of [...fromNotes, ...yahoo.map((t) => ({ name: t, ticker: t, why: '', url: '', from: 'yahoo' as const }))]) {
    const k = bare(p.ticker || p.name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}

export type Measure = 'revenue' | 'grossMargin' | 'operatingMargin' | 'netIncome' | 'netMargin' | 'freeCashFlow' | 'eps';

export const MEASURES: { key: Measure; label: string; kind: 'amount' | 'ratio' | 'perShare' }[] = [
  { key: 'revenue', label: 'Revenue', kind: 'amount' },
  { key: 'operatingMargin', label: 'Operating margin', kind: 'ratio' },
  { key: 'netIncome', label: 'Profit', kind: 'amount' },
  { key: 'netMargin', label: 'Net margin', kind: 'ratio' },
  { key: 'grossMargin', label: 'Gross margin', kind: 'ratio' },
  { key: 'freeCashFlow', label: 'Free cash flow', kind: 'amount' },
  { key: 'eps', label: 'Earnings per share', kind: 'perShare' },
];

export function measureOf(y: YearFigures, m: Measure): number | null {
  const rev = y.revenue != null && y.revenue > 0 ? y.revenue : null;
  const r = (x: number | undefined) => (rev != null && x != null ? x / rev : null);
  const v = m === 'grossMargin' ? r(y.grossProfit) : m === 'operatingMargin' ? r(y.operatingIncome) : m === 'netMargin' ? r(y.netIncome) : y[m];
  return v == null || !Number.isFinite(v) ? null : v;
}

export interface CompareRow {
  name: string;
  ticker: string;
  currency: string;
  /** The latest year with figures, and the one `span` years before it (or the earliest there is). */
  year: number | null;
  fromYear: number | null;
  revenue: number | null;
  /** Change in revenue from fromYear to year, and the yearly rate. */
  revenueChange: number | null;
  revenueYearly: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  /** Change in operating margin, in points (fraction). */
  operatingMarginChange: number | null;
  netMargin: number | null;
  netIncomeChange: number | null;
  fcfMargin: number | null;
  epsChange: number | null;
}

const growth = (now: number | null, then: number | null) => (now == null || then == null || then <= 0 || now < 0 ? null : now / then - 1);

/** One summary row per company: latest numbers and changes over the last `span` years. */
export function compareRow(name: string, ticker: string, f: Financials | null, span = 3): CompareRow {
  const ys = (f?.years ?? []).filter((y) => y.revenue != null || y.netIncome != null);
  const last = ys[ys.length - 1];
  const empty: CompareRow = { name, ticker, currency: f?.currency ?? '', year: null, fromYear: null, revenue: null, revenueChange: null, revenueYearly: null, grossMargin: null, operatingMargin: null, operatingMarginChange: null, netMargin: null, netIncomeChange: null, fcfMargin: null, epsChange: null };
  if (!last) return empty;
  const from = ys.find((y) => y.year >= last.year - span) ?? ys[0];
  const n = last.year - from.year;
  const revCh = from !== last ? growth(last.revenue ?? null, from.revenue ?? null) : null;
  const om = measureOf(last, 'operatingMargin'), omFrom = from !== last ? measureOf(from, 'operatingMargin') : null;
  return {
    ...empty,
    year: last.year, fromYear: from !== last ? from.year : null,
    revenue: last.revenue ?? null,
    revenueChange: revCh,
    revenueYearly: revCh != null && n > 0 ? (1 + revCh) ** (1 / n) - 1 : null,
    grossMargin: measureOf(last, 'grossMargin'),
    operatingMargin: om,
    operatingMarginChange: om != null && omFrom != null ? om - omFrom : null,
    netMargin: measureOf(last, 'netMargin'),
    netIncomeChange: from !== last ? growth(last.netIncome ?? null, from.netIncome ?? null) : null,
    fcfMargin: last.freeCashFlow != null && last.revenue ? last.freeCashFlow / last.revenue : null,
    epsChange: from !== last ? growth(last.eps ?? null, from.eps ?? null) : null,
  };
}

/** A years × companies table of one measure over the last `span` years, with each company's change. */
export function measureTable(entries: { name: string; fin: Financials | null }[], m: Measure, span = 3) {
  const latest = Math.max(...entries.flatMap((e) => (e.fin?.years ?? []).map((y) => y.year)), -Infinity);
  if (!Number.isFinite(latest)) return { years: [] as number[], rows: [] as { name: string; values: (number | null)[]; change: number | null }[] };
  const years = Array.from({ length: span + 1 }, (_, i) => latest - span + i);
  const ratio = MEASURES.find((x) => x.key === m)!.kind === 'ratio';
  const rows = entries.map((e) => {
    const values = years.map((yr) => {
      const y = e.fin?.years.find((x) => x.year === yr);
      return y ? measureOf(y, m) : null;
    });
    const known = values.map((v, i) => ({ v, i })).filter((x) => x.v != null);
    const a = known[0], b = known[known.length - 1];
    const change = a && b && a !== b ? (ratio ? b.v! - a.v! : growth(b.v, a.v)) : null;
    return { name: e.name, values, change };
  });
  return { years, rows };
}
