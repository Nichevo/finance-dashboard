/**
 * Earlier years (and half years) of revenue, profit and EPS typed into the Company figures tab,
 * merged with the SEC or Yahoo figures. Yahoo only keeps about four years for NZX and ASX
 * companies; annual reports usually carry a five- or ten-year summary, which the notes writer
 * copies into the tab. Pure, so it runs in tests.
 */
import type { Financials, YearFigures } from './company';
import { fillGross } from './company';
import type { CompanyFigure } from './companyFigures';
import type { HalfFigures } from './halves';

type Field = 'revenue' | 'operatingIncome' | 'netIncome' | 'eps' | 'freeCashFlow' | 'dps' | 'capex';
const METRICS: [Field, RegExp][] = [
  ['revenue', /^(total )?(revenue|sales|operating revenue|turnover)$/i],
  ['operatingIncome', /^(operating (profit|income|earnings)|ebit)$/i],
  ['netIncome', /^(net (profit|income|earnings)( after tax)?|profit( after tax)?|npat|reported net profit)$/i],
  ['eps', /^(eps|(diluted |basic )?earnings per share)$/i],
  ['freeCashFlow', /^free cash ?flow$/i],
  ['dps', /^(dps|dividends? per share)$/i],
  ['capex', /^(capex|capital (expenditure|spending))$/i],
];

/** How much one unit is worth: "NZD m" → 1e6, "USD bn" → 1e9, "cents" → 0.01. */
export function unitScale(unit: string): number {
  const u = unit.toLowerCase();
  if (/\b(bn|billions?|b)\b/.test(u)) return 1e9;
  if (/\b(m|mn|millions?)\b/.test(u)) return 1e6;
  if (/\b(k|thousands?|000s?)\b/.test(u)) return 1e3;
  if (/\b(cents?|c|cps)\b/.test(u)) return 0.01;
  return 1;
}

const fieldOf = (metric: string): Field | null => METRICS.find(([, re]) => re.test(metric.trim()))?.[0] ?? null;

/** FY2025 / 2025 → 2025; HY2026, H1 2026, 1H26 → ['H1', 2026]; H2 2026 → ['H2', 2026]. */
export function readPeriod(p: string): { kind: 'FY' | 'H1' | 'H2'; year: number } | null {
  const s = p.trim().toUpperCase().replace(/\s+/g, '');
  const yr = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  let m = /^(?:FY)?(\d{4}|\d{2})$/.exec(s);
  if (m && (m[1].length === 4 || s.startsWith('FY'))) return { kind: 'FY', year: yr(m[1]) };
  m = /^(?:HY|H1|1H)(?:FY)?(\d{4}|\d{2})$/.exec(s);
  if (m) return { kind: 'H1', year: yr(m[1]) };
  m = /^(?:H2|2H)(?:FY)?(\d{4}|\d{2})$/.exec(s);
  if (m) return { kind: 'H2', year: yr(m[1]) };
  return null;
}

/** Fills years (and figures) the SEC or Yahoo lack from the tab. Returns null only when neither has anything. */
export function mergeSheetYears(fin: Financials | null, figures: CompanyFigure[], keep = 12): Financials | null {
  const rows = new Map<number, YearFigures>((fin?.years ?? []).map((y) => [y.year, { ...y }]));
  let currency = fin?.currency ?? '';
  let added = false;
  for (const f of figures) {
    const field = fieldOf(f.metric), per = readPeriod(f.period);
    if (!field || !per || per.kind !== 'FY' || f.group.trim() || !Number.isFinite(f.value)) continue;
    const r = rows.get(per.year) ?? { year: per.year };
    if (r[field] == null) { r[field] = f.value * unitScale(f.unit); added = true; }
    rows.set(per.year, r);
    if (!currency && field !== 'eps' && field !== 'dps') currency = /^[A-Z]{3}\b/i.exec(f.unit.trim())?.[0].toUpperCase() ?? '';
  }
  if (!added) return fin;
  const years = [...rows.values()].filter((r) => r.revenue != null || r.netIncome != null).sort((a, b) => a.year - b.year).slice(-keep);
  for (const r of years) fillGross(r);
  return { currency: currency || 'NZD', years };
}

/** Half years from the tab: H1 rows as given, H2 from H2 rows or the full year less the first half. Oldest first. */
export function sheetHalves(figures: CompanyFigure[]): HalfFigures[] {
  const cell = new Map<string, Partial<Record<Field, number>>>();
  for (const f of figures) {
    const field = fieldOf(f.metric), per = readPeriod(f.period);
    if (!field || !per || f.group.trim() || !Number.isFinite(f.value)) continue;
    const k = `${per.kind}|${per.year}`;
    const c = cell.get(k) ?? {};
    c[field] ??= f.value * unitScale(f.unit);
    cell.set(k, c);
  }
  const out: HalfFigures[] = [];
  const years = [...new Set([...cell.keys()].map((k) => Number(k.split('|')[1])))].sort();
  for (const y of years) {
    const h1 = cell.get(`H1|${y}`), h2 = cell.get(`H2|${y}`), fy = cell.get(`FY|${y}`);
    const pick = (c: Partial<Record<Field, number>>) => ({ revenue: c.revenue, operatingIncome: c.operatingIncome, netIncome: c.netIncome, eps: c.eps });
    const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as T;
    if (h1) out.push({ label: `H1 ${y}`, end: `${y}-06-30`, months: 6, ...clean(pick(h1)) });
    const second = h2 ? pick(h2) : h1 && fy ? {
      revenue: fy.revenue != null && h1.revenue != null ? fy.revenue - h1.revenue : undefined,
      operatingIncome: fy.operatingIncome != null && h1.operatingIncome != null ? fy.operatingIncome - h1.operatingIncome : undefined,
      netIncome: fy.netIncome != null && h1.netIncome != null ? fy.netIncome - h1.netIncome : undefined,
      eps: fy.eps != null && h1.eps != null ? fy.eps - h1.eps : undefined,
    } : null;
    if (second && Object.values(second).some((v) => v != null)) out.push({ label: `H2 ${y}`, end: `${y}-12-31`, months: 6, ...clean(second) });
  }
  return out;
}
