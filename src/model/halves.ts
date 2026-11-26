/**
 * Half-year figures, so the first and second half of each year can be compared.
 * - SEC: the six-month figure in the half-year (Q2) report is the first half; the full year less
 *   that is the second half.
 * - Yahoo: its "quarterly" series hold six-month periods for companies that report twice a year
 *   (most NZX and ASX listings) and three-month periods for those that report quarterly.
 * - The Company figures tab: rows with Period HY2026 (and FY2026) for Revenue, Net profit, … .
 * Pure, so it runs in tests.
 */
import { CONCEPTS } from './company';

export interface HalfFigures {
  /** e.g. "H1 2026" (the half ending in that calendar year), or "Q to Mar 26" for quarters. */
  label: string;
  end: string;          // yyyy-mm-dd
  months: number;       // 6, or 3 for quarters
  revenue?: number;
  operatingIncome?: number;
  netIncome?: number;
  eps?: number;
  freeCashFlow?: number;
}

type Key = 'revenue' | 'operatingIncome' | 'netIncome' | 'eps';
const KEYS: Key[] = ['revenue', 'operatingIncome', 'netIncome', 'eps'];
type Fact = { end?: string; start?: string; val?: number; form?: string; filed?: string };
type Facts = { facts?: Record<string, Record<string, { units?: Record<string, Fact[]> }>> };

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monYY = (d: string) => `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`;

/** Half years from the SEC's company facts: newest `keep`, oldest first. */
export function secHalves(json: unknown, keep = 12): HalfFigures[] {
  const facts = (json ?? {}) as Facts;
  const out = new Map<string, HalfFigures>(); // by end date
  for (const key of KEYS) {
    for (const concept of CONCEPTS[key]) {
      const [tax, name] = concept.split(':');
      const units = facts.facts?.[tax]?.[name]?.units ?? {};
      const list = units[Object.keys(units)[0] ?? ''] ?? [];
      // Latest filed value for each (start, end) pair.
      const by = new Map<string, Fact>();
      for (const f of list) {
        if (!f.start || !f.end || !Number.isFinite(f.val)) continue;
        const k = `${f.start}|${f.end}`, was = by.get(k);
        if (!was || (f.filed ?? '') > (was.filed ?? '')) by.set(k, f);
      }
      const all = [...by.values()];
      const halves = all.filter((f) => Math.abs(days(f.start!, f.end!) - 182) <= 12);
      const years = all.filter((f) => Math.abs(days(f.start!, f.end!) - 365) <= 12);
      const put = (end: string, label: string, v: number) => {
        const h = out.get(end) ?? { label, end, months: 6 };
        if (h[key] == null) h[key] = v;
        out.set(end, h);
      };
      for (const h1 of halves) {
        // Only a first half: one that starts when a financial year starts.
        const fy = years.find((y) => Math.abs(days(y.start!, h1.start!)) <= 5);
        const opensYear = fy || !years.length || years.some((y) => Math.abs(days(y.end!, h1.start!)) <= 5);
        if (!opensYear) continue;
        put(h1.end!, `H1 ${fy ? fy.end!.slice(0, 4) : String(Number(h1.end!.slice(0, 4)) + (Number(h1.end!.slice(5, 7)) >= 7 ? 1 : 0))}`, h1.val!);
        // EPS doesn't add up across halves exactly (share counts change), but it's close enough to show.
        if (fy) put(fy.end!, `H2 ${fy.end!.slice(0, 4)}`, fy.val! - h1.val!);
      }
    }
  }
  return [...out.values()].sort((a, b) => a.end.localeCompare(b.end)).slice(-keep);
}

/** The Yahoo series read for half years (or quarters). */
export const YAHOO_HALF_SERIES: Record<Key | 'freeCashFlow', string[]> = {
  revenue: ['quarterlyTotalRevenue', 'quarterlyOperatingRevenue'],
  operatingIncome: ['quarterlyOperatingIncome'],
  netIncome: ['quarterlyNetIncomeCommonStockholders', 'quarterlyNetIncome'],
  eps: ['quarterlyDilutedEPS', 'quarterlyBasicEPS'],
  freeCashFlow: ['quarterlyFreeCashFlow'],
};

type Point = { asOfDate?: string; periodType?: string; reportedValue?: { raw?: number } } | null;

/** Yahoo's quarterly series: six-month periods for half-yearly reporters, else three-month ones. Oldest first. */
export function readYahooHalves(json: unknown): HalfFigures[] {
  const results = ((json as { timeseries?: { result?: unknown[] } })?.timeseries?.result ?? []) as Record<string, unknown>[];
  const series = new Map<string, Point[]>();
  for (const r of results) {
    const type = ((r.meta as { type?: string[] })?.type ?? [])[0];
    const pts = type ? (r[type] as Point[] | undefined) : undefined;
    if (type && Array.isArray(pts)) series.set(type, pts);
  }
  const out = new Map<string, HalfFigures>();
  for (const [field, names] of Object.entries(YAHOO_HALF_SERIES) as [keyof typeof YAHOO_HALF_SERIES, string[]][]) {
    const pts = names.map((n) => series.get(n)).find((p) => p && p.length);
    for (const p of pts ?? []) {
      const v = p?.reportedValue?.raw, d = p?.asOfDate;
      if (typeof v !== 'number' || !Number.isFinite(v) || !d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const h = out.get(d) ?? { label: '', end: d, months: /6M/i.test(p?.periodType ?? '') ? 6 : 3 };
      if (h[field] == null) h[field] = v;
      out.set(d, h);
    }
  }
  const list = [...out.values()].sort((a, b) => a.end.localeCompare(b.end));
  // Without a period type, judge by the gap between period ends.
  const gaps = list.slice(1).map((h, i) => days(list[i].end, h.end));
  if (gaps.length && list.every((h) => h.months === 3) && gaps.every((g) => g > 150)) for (const h of list) h.months = 6;
  for (const h of list) h.label = h.months === 6 ? `6 mo to ${monYY(h.end)}` : `3 mo to ${monYY(h.end)}`;
  return list;
}
