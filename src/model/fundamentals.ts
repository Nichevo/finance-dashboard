/**
 * Yearly company figures from Yahoo Finance's public "fundamentals timeseries", for
 * companies the SEC doesn't cover (NZX, ASX and other listings). Mapped onto the same
 * Financials shape as the SEC figures, so the same charts and checks apply. Pure.
 */
import type { Financials, YearFigures } from './company';
import { fillGross } from './company';

type Field = Exclude<keyof YearFigures, 'year' | 'dps'>;

/** Yahoo series used for each figure (first one present wins). */
export const YAHOO_SERIES: Partial<Record<Field, string[]>> = {
  revenue: ['annualTotalRevenue', 'annualOperatingRevenue'],
  operatingIncome: ['annualOperatingIncome'],
  netIncome: ['annualNetIncomeCommonStockholders', 'annualNetIncome'],
  operatingCashFlow: ['annualOperatingCashFlow'],
  capex: ['annualCapitalExpenditure'],
  freeCashFlow: ['annualFreeCashFlow'],
  eps: ['annualDilutedEPS', 'annualBasicEPS'],
  assets: ['annualTotalAssets'],
  assetsCurrent: ['annualCurrentAssets'],
  liabilities: ['annualTotalLiabilitiesNetMinorityInterest'],
  liabilitiesCurrent: ['annualCurrentLiabilities'],
  equity: ['annualStockholdersEquity', 'annualCommonStockEquity'],
  longTermDebt: ['annualLongTermDebt'],
  debtCurrent: ['annualCurrentDebt'],
  interest: ['annualInterestExpense'],
  cash: ['annualCashAndCashEquivalents'],
  shortInvestments: ['annualOtherShortTermInvestments'],
  costOfRevenue: ['annualCostOfRevenue'],
  grossProfit: ['annualGrossProfit'],
  rnd: ['annualResearchAndDevelopment'],
  sga: ['annualSellingGeneralAndAdministration'],
  sbc: ['annualStockBasedCompensation'],
  inventory: ['annualInventory'],
  shares: ['annualDilutedAverageShares'],
};
/** Also fetched, to work out dividends per share. */
export const YAHOO_EXTRA = ['annualCashDividendsPaid', 'annualDilutedAverageShares'];
export const yahooTypes = () => [...new Set([...Object.values(YAHOO_SERIES).flatMap((x) => x ?? []), ...YAHOO_EXTRA])];

type Point = { asOfDate?: string; currencyCode?: string; reportedValue?: { raw?: number } } | null;

export function readYahooFundamentals(json: unknown, keep = 10): Financials {
  const results = ((json as { timeseries?: { result?: unknown[] } })?.timeseries?.result ?? []) as Record<string, unknown>[];
  const series = new Map<string, Map<number, number>>();
  const curCount = new Map<string, number>();
  for (const r of results) {
    const type = ((r.meta as { type?: string[] })?.type ?? [])[0];
    const pts = type ? (r[type] as Point[] | undefined) : undefined;
    if (!type || !Array.isArray(pts)) continue;
    const byYear = new Map<number, number>();
    for (const p of pts) {
      const v = p?.reportedValue?.raw, d = p?.asOfDate;
      if (typeof v !== 'number' || !Number.isFinite(v) || !d || !/^\d{4}-/.test(d)) continue;
      byYear.set(Number(d.slice(0, 4)), v);
      if (p?.currencyCode && type === 'annualTotalRevenue') curCount.set(p.currencyCode, (curCount.get(p.currencyCode) ?? 0) + 1);
    }
    if (byYear.size) series.set(type, byYear);
  }
  const rows = new Map<number, YearFigures>();
  const row = (y: number) => rows.get(y) ?? rows.set(y, { year: y }).get(y)!;
  for (const [field, names] of Object.entries(YAHOO_SERIES) as [Field, string[]][]) {
    const s = (names ?? []).map((n) => series.get(n)).find(Boolean);
    if (s) for (const [y, v] of s) row(y)[field] = v;
  }
  const paid = series.get('annualCashDividendsPaid'), shares = series.get('annualDilutedAverageShares');
  if (paid && shares) for (const [y, v] of paid) { const n = shares.get(y); if (n && n > 0 && v !== 0) row(y).dps = Math.abs(v) / n; }
  const years = [...rows.values()].filter((r) => r.revenue != null || r.netIncome != null).sort((a, b) => a.year - b.year).slice(-keep);
  for (const r of years) {
    if (r.freeCashFlow == null && r.operatingCashFlow != null && r.capex != null) r.freeCashFlow = r.operatingCashFlow - Math.abs(r.capex);
    fillGross(r);
  }
  const currency = [...curCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  return { currency, years };
}

export interface Valuation {
  /** Price ÷ the last 12 months' earnings per share. */
  pe: number | null;
  /** Price ÷ the earnings per share analysts expect over the next 12 months. */
  forwardPe: number | null;
  marketCap: number | null;
  currency: string;
  /** The date of the market value. */
  capAsOf: string;
  asOf: string;
}

/** The latest P/E, forward P/E and market value from Yahoo's valuation series, or null if it has none. */
export function readYahooValuation(json: unknown): Valuation | null {
  const results = ((json as { timeseries?: { result?: unknown[] } })?.timeseries?.result ?? []) as Record<string, unknown>[];
  const latest = (type: string) => {
    const r = results.find((x) => ((x.meta as { type?: string[] })?.type ?? [])[0] === type);
    const pts = ((r?.[type] as Point[] | undefined) ?? []).filter((p) => typeof p?.reportedValue?.raw === 'number' && Number.isFinite(p.reportedValue.raw) && p.asOfDate);
    return pts.sort((a, b) => a!.asOfDate!.localeCompare(b!.asOfDate!)).at(-1) ?? null;
  };
  const pe = latest('trailingPeRatio'), fwd = latest('trailingForwardPeRatio'), cap = latest('trailingMarketCap');
  if (!pe && !fwd && !cap) return null;
  const pos = (p: Point) => (p && p.reportedValue!.raw! > 0 ? p.reportedValue!.raw! : null);
  return {
    pe: pos(pe), forwardPe: pos(fwd), marketCap: cap ? cap.reportedValue!.raw! : null,
    currency: cap?.currencyCode ?? '', capAsOf: cap?.asOfDate ?? '', asOf: [pe, fwd, cap].map((p) => p?.asOfDate ?? '').sort().at(-1) ?? '',
  };
}
