/**
 * Company drill-down: turns the SEC's free company data (EDGAR) into yearly
 * revenue, profit and cash flow, a few simple checks, and links to annual
 * reports. Pure functions of the JSON the SEC returns, so they can be tested
 * without the network.
 *
 * Only companies that file with the SEC (US-listed, and some others that file
 * 20-F/40-F) have figures; for the rest the drill-down shows the description
 * and links only.
 */

export interface TickerEntry {
  cik: number;
  ticker: string;
  title: string;
}

/** company_tickers.json: {"0": {"cik_str": 320193, "ticker": "AAPL", "title": "Apple Inc."}, ...} */
export function readTickers(json: unknown): TickerEntry[] {
  if (!json || typeof json !== 'object') return [];
  return Object.values(json as Record<string, { cik_str?: number; ticker?: string; title?: string }>)
    .filter((x) => x && Number.isFinite(x.cik_str) && x.ticker)
    .map((x) => ({ cik: Number(x.cik_str), ticker: String(x.ticker).toUpperCase(), title: String(x.title ?? '') }));
}

const STOP = /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|holdings?|group|class [a-c]|the|ag|sa|nv|se|adr)\b/g;
export const normName = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(STOP, ' ').replace(/\s+/g, ' ').trim();

/** Finds a company by ticker (exact) or by name (same name once "Inc", "Corp" etc. are dropped, or a name that starts with it). */
export function findCompany(list: TickerEntry[], name: string, ticker?: string): TickerEntry | null {
  const t = (ticker ?? '').trim().toUpperCase().replace(/\.US$/, '');
  if (t) {
    const hit = list.find((x) => x.ticker === t);
    if (hit) return hit;
  }
  const n = normName(name);
  if (n.length < 3) return null;
  return list.find((x) => normName(x.title) === n)
    ?? list.find((x) => normName(x.title).startsWith(`${n} `))
    ?? null;
}

export const cikPad = (cik: number) => `CIK${String(cik).padStart(10, '0')}`;

export interface YearFigures {
  year: number;
  revenue?: number;
  operatingIncome?: number;
  netIncome?: number;
  operatingCashFlow?: number;
  capex?: number;
  freeCashFlow?: number;
  eps?: number;
}

export interface Financials {
  currency: string;
  years: YearFigures[];
}

type Fact = { end?: string; start?: string; val?: number; fy?: number; fp?: string; form?: string; frame?: string; filed?: string };
type Facts = { facts?: Record<string, Record<string, { units?: Record<string, Fact[]> }>> };

/** Concepts tried in order for each figure; companies switch between them over the years. */
const CONCEPTS: Record<Exclude<keyof YearFigures, 'year' | 'freeCashFlow'>, string[]> = {
  revenue: ['us-gaap:Revenues', 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:SalesRevenueNet', 'us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax', 'ifrs-full:Revenue'],
  operatingIncome: ['us-gaap:OperatingIncomeLoss', 'ifrs-full:ProfitLossFromOperatingActivities'],
  netIncome: ['us-gaap:NetIncomeLoss', 'us-gaap:ProfitLoss', 'ifrs-full:ProfitLossAttributableToOwnersOfParent', 'ifrs-full:ProfitLoss'],
  operatingCashFlow: ['us-gaap:NetCashProvidedByUsedInOperatingActivities', 'ifrs-full:CashFlowsFromUsedInOperatingActivities'],
  capex: ['us-gaap:PaymentsToAcquirePropertyPlantAndEquipment', 'ifrs-full:PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities'],
  eps: ['us-gaap:EarningsPerShareDiluted', 'us-gaap:EarningsPerShareBasic', 'ifrs-full:DilutedEarningsPerShare'],
};

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;

/** Yearly values of one concept: full-year figures from annual reports, one per fiscal year end (the latest filed wins). */
function yearly(facts: Facts, concept: string): { byYear: Map<number, number>; unit: string } {
  const [tax, name] = concept.split(':');
  const units = facts.facts?.[tax]?.[name]?.units ?? {};
  const unit = Object.keys(units)[0] ?? '';
  const byYear = new Map<number, { val: number; filed: string }>();
  for (const f of units[unit] ?? []) {
    if (!f.end || !Number.isFinite(f.val) || !/^(10-K|20-F|40-F)/.test(f.form ?? '')) continue;
    if (f.start && Math.abs(days(f.start, f.end) - 365) > 20) continue;
    const year = Number(f.end.slice(0, 4));
    const was = byYear.get(year);
    if (!was || (f.filed ?? '') > was.filed) byYear.set(year, { val: f.val!, filed: f.filed ?? '' });
  }
  return { byYear: new Map([...byYear].map(([y, v]) => [y, v.val])), unit };
}

/** Yearly figures for the last `keep` fiscal years (by the calendar year the year ends in). */
export function readFinancials(json: unknown, keep = 10): Financials {
  const facts = (json ?? {}) as Facts;
  const rows = new Map<number, YearFigures>();
  let currency = '';
  for (const [key, list] of Object.entries(CONCEPTS) as [keyof typeof CONCEPTS, string[]][]) {
    for (const concept of list) {
      const { byYear, unit } = yearly(facts, concept);
      if (key === 'revenue' && !currency && byYear.size) currency = unit;
      for (const [year, val] of byYear) {
        const r = rows.get(year) ?? { year };
        if (r[key] == null) r[key] = val;
        rows.set(year, r);
      }
    }
  }
  const years = [...rows.values()].filter((r) => r.revenue != null || r.netIncome != null).sort((a, b) => a.year - b.year).slice(-keep);
  for (const r of years) if (r.operatingCashFlow != null && r.capex != null) r.freeCashFlow = r.operatingCashFlow - Math.abs(r.capex);
  return { currency: currency.split('/')[0] || 'USD', years };
}

export interface Checks {
  /** Yearly revenue growth over up to five years. */
  revenueGrowth: number | null;
  growthYears: number;
  netMargin: number | null;
  operatingMargin: number | null;
  fcfMargin: number | null;
  /** Years out of those shown with a loss. */
  lossYears: number;
}

export function checks(f: Financials): Checks {
  const ys = f.years;
  const last = ys[ys.length - 1];
  const withRev = ys.filter((y) => (y.revenue ?? 0) > 0);
  const lastRev = withRev[withRev.length - 1];
  const back = withRev.length > 1 ? withRev[Math.max(0, withRev.length - 6)] : null;
  const n = back && lastRev ? lastRev.year - back.year : 0;
  const ratio = (x: number | undefined) => (last && x != null && last.revenue ? x / last.revenue : null);
  return {
    revenueGrowth: back && lastRev && n > 0 ? (lastRev.revenue! / back.revenue!) ** (1 / n) - 1 : null,
    growthYears: n,
    netMargin: ratio(last?.netIncome),
    operatingMargin: ratio(last?.operatingIncome),
    fcfMargin: ratio(last?.freeCashFlow),
    lossYears: ys.filter((y) => y.netIncome != null && y.netIncome < 0).length,
  };
}

export interface Filing {
  form: string;
  filed: string;
  period: string;
  url: string;
}

export interface Profile {
  name: string;
  tickers: string[];
  exchanges: string[];
  industry: string;
  website: string;
  /** Annual reports, newest first. */
  annual: Filing[];
  filingsUrl: string;
}

/** submissions/CIK##########.json: the company's details and its recent annual reports. */
export function readProfile(json: unknown, cik: number): Profile {
  const s = (json ?? {}) as {
    name?: string; tickers?: string[]; exchanges?: string[]; sicDescription?: string; website?: string;
    filings?: { recent?: { form?: string[]; accessionNumber?: string[]; primaryDocument?: string[]; filingDate?: string[]; reportDate?: string[] } };
  };
  const r = s.filings?.recent ?? {};
  const annual: Filing[] = [];
  (r.form ?? []).forEach((form, i) => {
    if (!/^(10-K|20-F|40-F)$/.test(form) || annual.length >= 6) return;
    const acc = (r.accessionNumber?.[i] ?? '').replace(/-/g, '');
    const doc = r.primaryDocument?.[i] ?? '';
    if (!acc) return;
    annual.push({
      form, filed: r.filingDate?.[i] ?? '', period: r.reportDate?.[i] ?? '',
      url: `https://www.sec.gov/Archives/edgar/data/${cik}/${acc}/${doc}`,
    });
  });
  return {
    name: s.name ?? '', tickers: s.tickers ?? [], exchanges: s.exchanges ?? [], industry: s.sicDescription ?? '',
    website: s.website ?? '', annual,
    filingsUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-K&dateb=&owner=include&count=40`,
  };
}
