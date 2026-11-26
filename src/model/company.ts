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
  assets?: number;
  assetsCurrent?: number;
  liabilities?: number;
  liabilitiesCurrent?: number;
  equity?: number;
  longTermDebt?: number;
  debtCurrent?: number;
  interest?: number;
  cash?: number;
  shortInvestments?: number;
  dps?: number;
  /** Cost of sales (cost of goods or services sold). */
  costOfRevenue?: number;
  grossProfit?: number;
  /** Research and development spending. */
  rnd?: number;
  /** Selling, general and administrative costs. */
  sga?: number;
  /** Share-based pay: the cost of shares and options given to staff. */
  sbc?: number;
  /** Stock on hand (inventory) at the year end. */
  inventory?: number;
  /** Average number of shares (diluted), to see buybacks or dilution. */
  shares?: number;
}

export interface Financials {
  currency: string;
  years: YearFigures[];
}

type Fact = { end?: string; start?: string; val?: number; fy?: number; fp?: string; form?: string; frame?: string; filed?: string };
type Facts = { facts?: Record<string, Record<string, { units?: Record<string, Fact[]> }>> };

/** Concepts tried in order for each figure; companies switch between them over the years. */
export const CONCEPTS: Record<Exclude<keyof YearFigures, 'year' | 'freeCashFlow'>, string[]> = {
  revenue: ['us-gaap:Revenues', 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:SalesRevenueNet', 'us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax', 'ifrs-full:Revenue'],
  operatingIncome: ['us-gaap:OperatingIncomeLoss', 'ifrs-full:ProfitLossFromOperatingActivities'],
  netIncome: ['us-gaap:NetIncomeLoss', 'us-gaap:ProfitLoss', 'ifrs-full:ProfitLossAttributableToOwnersOfParent', 'ifrs-full:ProfitLoss'],
  operatingCashFlow: ['us-gaap:NetCashProvidedByUsedInOperatingActivities', 'ifrs-full:CashFlowsFromUsedInOperatingActivities'],
  capex: ['us-gaap:PaymentsToAcquirePropertyPlantAndEquipment', 'ifrs-full:PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities'],
  eps: ['us-gaap:EarningsPerShareDiluted', 'us-gaap:EarningsPerShareBasic', 'ifrs-full:DilutedEarningsPerShare'],
  assets: ['us-gaap:Assets', 'ifrs-full:Assets'],
  assetsCurrent: ['us-gaap:AssetsCurrent', 'ifrs-full:CurrentAssets'],
  liabilities: ['us-gaap:Liabilities', 'ifrs-full:Liabilities'],
  liabilitiesCurrent: ['us-gaap:LiabilitiesCurrent', 'ifrs-full:CurrentLiabilities'],
  equity: ['us-gaap:StockholdersEquity', 'us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'ifrs-full:EquityAttributableToOwnersOfParent', 'ifrs-full:Equity'],
  longTermDebt: ['us-gaap:LongTermDebtNoncurrent', 'us-gaap:LongTermDebt', 'ifrs-full:NoncurrentPortionOfNoncurrentBorrowings'],
  debtCurrent: ['us-gaap:LongTermDebtCurrent', 'us-gaap:DebtCurrent', 'ifrs-full:CurrentPortionOfNoncurrentBorrowings'],
  interest: ['us-gaap:InterestExpense', 'us-gaap:InterestExpenseNonoperating', 'us-gaap:InterestExpenseDebt', 'ifrs-full:FinanceCosts'],
  cash: ['us-gaap:CashAndCashEquivalentsAtCarryingValue', 'us-gaap:CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'ifrs-full:CashAndCashEquivalents'],
  shortInvestments: ['us-gaap:ShortTermInvestments', 'us-gaap:MarketableSecuritiesCurrent', 'us-gaap:AvailableForSaleSecuritiesDebtSecuritiesCurrent'],
  dps: ['us-gaap:CommonStockDividendsPerShareDeclared', 'us-gaap:CommonStockDividendsPerShareCashPaid'],
  costOfRevenue: ['us-gaap:CostOfRevenue', 'us-gaap:CostOfGoodsAndServicesSold', 'us-gaap:CostOfGoodsSold', 'us-gaap:CostOfServices', 'ifrs-full:CostOfSales'],
  grossProfit: ['us-gaap:GrossProfit', 'ifrs-full:GrossProfit'],
  rnd: ['us-gaap:ResearchAndDevelopmentExpense', 'us-gaap:ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost', 'ifrs-full:ResearchAndDevelopmentExpense'],
  sga: ['us-gaap:SellingGeneralAndAdministrativeExpense', 'ifrs-full:SellingGeneralAndAdministrativeExpense'],
  sbc: ['us-gaap:ShareBasedCompensation', 'us-gaap:AllocatedShareBasedCompensationExpense'],
  inventory: ['us-gaap:InventoryNet', 'ifrs-full:Inventories'],
  shares: ['us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding', 'us-gaap:WeightedAverageNumberOfSharesOutstandingBasic', 'ifrs-full:WeightedAverageNumberOfSharesOutstandingDiluted'],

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
  for (const r of years) {
    if (r.operatingCashFlow != null && r.capex != null) r.freeCashFlow = r.operatingCashFlow - Math.abs(r.capex);
    fillGross(r);
  }
  return { currency: currency.split('/')[0] || 'USD', years };
}

/** Gross profit from revenue less cost of sales, or the other way round, when only one is given. */
export function fillGross(r: YearFigures): void {
  if (r.revenue == null) return;
  if (r.grossProfit == null && r.costOfRevenue != null) r.grossProfit = r.revenue - Math.abs(r.costOfRevenue);
  else if (r.costOfRevenue == null && r.grossProfit != null) r.costOfRevenue = r.revenue - r.grossProfit;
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

export interface Announcement {
  form: string;
  filed: string;
  /** What it's about, from the 8-K item numbers or the filing's own description. */
  about: string;
  url: string;
  /** The 8-K item numbers, e.g. ["2.02", "9.01"] (empty for 6-K). */
  items?: string[];
}

/** 8-K item numbers in plain words. */
export const ITEMS: Record<string, string> = {
  '1.01': 'New major agreement', '1.02': 'Major agreement ended', '1.05': 'Cybersecurity incident',
  '2.01': 'Bought or sold a business or assets', '2.02': 'Results announced', '2.03': 'New debt',
  '2.05': 'Restructuring or job cuts', '2.06': 'Write-down (impairment)', '3.01': 'Listing problem',
  '3.02': 'Shares sold privately', '3.03': "Shareholders' rights changed", '4.01': 'Auditor changed',
  '4.02': 'Earlier accounts no longer reliable', '5.01': 'Change of control', '5.02': 'Director or executive change',
  '5.03': 'Company rules changed', '5.07': 'Shareholder vote results', '7.01': 'Announcement to investors',
  '8.01': 'Other news',
};

export interface Profile {
  name: string;
  tickers: string[];
  exchanges: string[];
  industry: string;
  website: string;
  /** Annual reports, newest first. */
  annual: Filing[];
  /** Recent announcements (8-K, or 6-K for companies based abroad), newest first. */
  announcements: Announcement[];
  filingsUrl: string;
}

/** submissions/CIK##########.json: the company's details and its recent annual reports. */
export function readProfile(json: unknown, cik: number): Profile {
  const s = (json ?? {}) as {
    name?: string; tickers?: string[]; exchanges?: string[]; sicDescription?: string; website?: string;
    filings?: { recent?: { form?: string[]; accessionNumber?: string[]; primaryDocument?: string[]; filingDate?: string[]; reportDate?: string[]; items?: string[]; primaryDocDescription?: string[] } };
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
  const announcements: Announcement[] = [];
  (r.form ?? []).forEach((form, i) => {
    if (!/^(8-K|6-K)$/.test(form) || announcements.length >= 10) return;
    const acc = (r.accessionNumber?.[i] ?? '').replace(/-/g, '');
    if (!acc) return;
    const all = (r.items?.[i] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const items = all.filter((x) => ITEMS[x]);
    const desc = (r.primaryDocDescription?.[i] ?? '').trim();
    announcements.push({
      form, filed: r.filingDate?.[i] ?? '',
      about: items.length ? items.map((x) => ITEMS[x]).join(' · ') : desc && !/^(8-K|6-K|form)/i.test(desc) ? desc : 'Announcement',
      url: `https://www.sec.gov/Archives/edgar/data/${cik}/${acc}/${r.primaryDocument?.[i] ?? ''}`,
      items: all,
    });
  });
  return {
    name: s.name ?? '', tickers: s.tickers ?? [], exchanges: s.exchanges ?? [], industry: s.sicDescription ?? '',
    website: s.website ?? '', annual, announcements,
    filingsUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-K&dateb=&owner=include&count=40`,
  };
}

export type CheckArea = 'past' | 'health' | 'dividends';

export interface Check {
  area: CheckArea;
  label: string;
  /** null when the figures needed aren't there. */
  pass: boolean | null;
  detail: string;
}

const p1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const ok = (n: number | undefined): n is number => n != null && Number.isFinite(n);

/**
 * Simple yes/no checks from past annual figures only (no share price or
 * forecasts), in three areas: past performance, financial health and dividends.
 * The ideas follow common stock-screening rules of thumb; the thresholds are plain
 * and shown with each check.
 */
export function companyChecks(f: Financials): Check[] {
  const ys = f.years;
  if (!ys.length) return [];
  const L = ys[ys.length - 1];
  const ago = (n: number) => ys.find((y) => y.year === L.year - n);
  const out: Check[] = [];
  const add = (area: CheckArea, label: string, pass: boolean | null, detail: string) => out.push({ area, label, pass, detail });

  // Past performance
  const e5 = ago(5)?.eps, e1 = ago(1)?.eps;
  add('past', 'Earnings per share higher than 5 years ago',
    ok(L.eps) && ok(e5) ? L.eps > e5 : null,
    ok(L.eps) && ok(e5) ? `${L.eps.toFixed(2)} against ${e5.toFixed(2)} in ${L.year - 5}` : 'Needs 5 years of EPS');
  const g1 = ok(L.eps) && ok(e1) && e1 > 0 ? L.eps / e1 - 1 : null;
  const g5 = ok(L.eps) && ok(e5) && e5 > 0 && L.eps > 0 ? (L.eps / e5) ** (1 / 5) - 1 : null;
  add('past', "Last year's EPS growth beat its 5-year average",
    g1 != null && g5 != null ? g1 > g5 : null,
    g1 != null && g5 != null ? `${p1(g1)} against ${p1(g5)} a year` : 'Needs positive EPS 1 and 5 years ago');
  const roe = ok(L.netIncome) && ok(L.equity) && L.equity > 0 ? L.netIncome / L.equity : null;
  add('past', 'Return on equity above 20%', roe != null ? roe > 0.2 : null, roe != null ? `${p1(roe)} (profit ÷ shareholders' equity)` : 'Needs profit and equity');
  const roce = (y?: YearFigures) => (y && ok(y.operatingIncome) && ok(y.assets) && ok(y.liabilitiesCurrent) && y.assets - y.liabilitiesCurrent > 0
    ? y.operatingIncome / (y.assets - y.liabilitiesCurrent) : null);
  const r0 = roce(L), r3 = roce(ago(3));
  add('past', 'Return on capital higher than 3 years ago', r0 != null && r3 != null ? r0 > r3 : null,
    r0 != null && r3 != null ? `${p1(r0)} against ${p1(r3)} (operating profit ÷ capital employed)` : 'Needs 3 years of balance sheets');

  // Financial health
  const ltLiab = ok(L.liabilities) && ok(L.liabilitiesCurrent) ? L.liabilities - L.liabilitiesCurrent : undefined;
  add('health', 'Short-term assets cover short-term liabilities',
    ok(L.assetsCurrent) && ok(L.liabilitiesCurrent) ? L.assetsCurrent > L.liabilitiesCurrent : null,
    ok(L.assetsCurrent) && ok(L.liabilitiesCurrent) ? `${(L.assetsCurrent / L.liabilitiesCurrent).toFixed(2)} times` : 'Not reported');
  add('health', 'Short-term assets cover long-term liabilities',
    ok(L.assetsCurrent) && ok(ltLiab) ? L.assetsCurrent > ltLiab : null,
    ok(L.assetsCurrent) && ok(ltLiab) && ltLiab > 0 ? `${(L.assetsCurrent / ltLiab).toFixed(2)} times` : ok(ltLiab) ? 'No long-term liabilities' : 'Not reported');
  const debt = (y?: YearFigures) => (y && (ok(y.longTermDebt) || ok(y.debtCurrent)) ? (y.longTermDebt ?? 0) + (y.debtCurrent ?? 0) : undefined);
  const de = (y?: YearFigures) => { const d = debt(y); return y && ok(d) && ok(y.equity) && y.equity > 0 ? d / y.equity : null; };
  const d0 = de(L), d5 = de(ago(5));
  add('health', 'Debt below 40% of equity', d0 != null ? d0 < 0.4 : null, d0 != null ? `${p1(d0)}` : 'Needs debt and equity');
  add('health', 'Debt to equity not up over 5 years', d0 != null && d5 != null ? d0 <= d5 : null, d0 != null && d5 != null ? `${p1(d0)} against ${p1(d5)}` : 'Needs 5 years of balance sheets');
  const D = debt(L);
  const losing = ok(L.netIncome) && L.netIncome < 0 && ok(L.freeCashFlow) && L.freeCashFlow < 0;
  if (!losing) {
    add('health', 'Operating cash flow covers 20% of debt',
      ok(L.operatingCashFlow) && ok(D) ? (D <= 0 || L.operatingCashFlow > 0.2 * D) : null,
      ok(L.operatingCashFlow) && ok(D) ? (D > 0 ? `${p1(L.operatingCashFlow / D)} of debt` : 'No debt') : 'Needs cash flow and debt');
    add('health', 'Operating profit covers interest 5 times',
      ok(L.operatingIncome) ? (!ok(L.interest) || L.interest <= 0 ? true : L.operatingIncome > 5 * L.interest) : null,
      ok(L.operatingIncome) ? (ok(L.interest) && L.interest > 0 ? `${(L.operatingIncome / L.interest).toFixed(1)} times` : 'No interest reported') : 'Needs operating profit');
  } else {
    const cash = (L.cash ?? 0) + (L.shortInvestments ?? 0);
    const burn = -L.freeCashFlow!;
    add('health', 'Cash lasts a year at today’s burn', ok(L.cash) ? cash >= burn : null, ok(L.cash) ? `${(cash / burn).toFixed(1)} years of cash` : 'Needs cash');
    const f3 = ago(3)?.freeCashFlow;
    const grow = ok(f3) && f3 < 0 ? (burn / -f3) ** (1 / 3) : null;
    add('health', 'Cash lasts a year if the burn keeps growing', ok(L.cash) && grow != null ? cash >= burn * grow : null,
      grow != null ? `burn growing ${p1(grow - 1)} a year` : 'Needs 3 years of cash burn');
  }

  // Dividends
  const div = ys.filter((y) => ok(y.dps) && y.dps > 0);
  if (div.length) {
    const cut = div.slice(1).some((y, i) => y.dps! < div[i].dps! * 0.9 || y.year - div[i].year > 1);
    add('dividends', `No dividend cut of over 10% in ${div.length} years`, div.length >= 2 ? !cut : null, div.length >= 2 ? (cut ? 'Cut, or skipped a year' : 'Steady or rising') : 'Only one year');
    const first = div[0];
    add('dividends', `Dividend higher than ${L.year - first.year} years ago`, first.year < L.year && ok(L.dps) ? L.dps > first.dps! : null,
      ok(L.dps) ? `${L.dps.toFixed(2)} against ${first.dps!.toFixed(2)} in ${first.year}` : 'No dividend last year');
    const pay = ok(L.dps) && ok(L.eps) && L.eps > 0 ? L.dps / L.eps : null;
    add('dividends', 'Pays out under 90% of earnings', pay != null ? pay > 0 && pay < 0.9 : null, pay != null ? `${p1(pay)} of EPS` : 'Needs EPS and dividend');
  }
  return out;
}

export interface YearChange {
  label: string;
  text: string;
  /** Whether the change is good news, or null when it's neither. */
  good: boolean | null;
}

/** What changed in the latest annual figures against the year before. */
export function latestChanges(f: Financials): { year: number; changes: YearChange[] } | null {
  const ys = f.years;
  if (ys.length < 2) return null;
  const a = ys[ys.length - 1], b = ys[ys.length - 2];
  if (a.year - b.year !== 1) return null;
  const out: YearChange[] = [];
  const rel = (x?: number, y?: number) => (ok(x) && ok(y) && y !== 0 ? x / y - 1 : null);
  const sign = (x: number) => (x >= 0 ? '+' : '−') + p1(Math.abs(x));
  const pts = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} points`;
  const pct = (label: string, x?: number, y?: number, upGood = true) => {
    const r = rel(x, y);
    if (r == null || !ok(y)) return;
    out.push({ label, text: y < 0 ? (x! >= 0 ? 'back to positive' : `${sign(r)} (still negative)`) : sign(r), good: Math.abs(r) < 0.01 ? null : (r > 0) === upGood && y > 0 });
  };
  pct('Revenue', a.revenue, b.revenue);
  pct('Profit', a.netIncome, b.netIncome);
  pct('Earnings per share', a.eps, b.eps);
  const m = (y: YearFigures) => (ok(y.operatingIncome) && ok(y.revenue) && y.revenue ? y.operatingIncome / y.revenue : null);
  const ma = m(a), mb = m(b);
  if (ma != null && mb != null) out.push({ label: 'Operating margin', text: `${p1(ma)} (${pts(ma - mb)})`, good: Math.abs(ma - mb) < 0.005 ? null : ma > mb });
  pct('Free cash flow', a.freeCashFlow, b.freeCashFlow);
  const debt = (y: YearFigures) => (ok(y.longTermDebt) || ok(y.debtCurrent) ? (y.longTermDebt ?? 0) + (y.debtCurrent ?? 0) : undefined);
  pct('Debt', debt(a), debt(b), false);
  pct('Cash', a.cash, b.cash);
  pct('Dividend per share', a.dps, b.dps);
  return { year: a.year, changes: out };
}
