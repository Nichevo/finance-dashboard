/**
 * Cloudflare Pages Function: yearly company figures for one ticker from Yahoo
 * Finance's public fundamentals data, for companies the SEC doesn't cover (NZX,
 * ASX and others). Only a ticker is accepted; behind Cloudflare Access.
 *   /api/fundamentals?s=ABC.NZ         ->  yearly figures (query2.finance.yahoo.com/ws/fundamentals-timeseries/...)
 *   /api/fundamentals?s=ABC.NZ&k=half  ->  half-year (or quarterly) revenue, profit and EPS
 *   /api/fundamentals?s=ABC.NZ&k=value ->  P/E, forward P/E and market value
 */

const TYPES = [
  'annualTotalRevenue', 'annualOperatingRevenue', 'annualOperatingIncome', 'annualNetIncomeCommonStockholders', 'annualNetIncome',
  'annualOperatingCashFlow', 'annualCapitalExpenditure', 'annualFreeCashFlow', 'annualDilutedEPS', 'annualBasicEPS', 'annualTotalAssets',
  'annualCurrentAssets', 'annualTotalLiabilitiesNetMinorityInterest', 'annualCurrentLiabilities', 'annualStockholdersEquity',
  'annualCommonStockEquity', 'annualLongTermDebt', 'annualCurrentDebt', 'annualInterestExpense', 'annualCashAndCashEquivalents',
  'annualOtherShortTermInvestments', 'annualCashDividendsPaid', 'annualDilutedAverageShares',
  'annualCostOfRevenue', 'annualGrossProfit', 'annualResearchAndDevelopment', 'annualSellingGeneralAndAdministration',
  'annualStockBasedCompensation', 'annualInventory',
];

const HALF_TYPES = [
  'quarterlyTotalRevenue', 'quarterlyOperatingRevenue', 'quarterlyOperatingIncome', 'quarterlyNetIncomeCommonStockholders',
  'quarterlyNetIncome', 'quarterlyDilutedEPS', 'quarterlyBasicEPS', 'quarterlyFreeCashFlow',
];
const VALUE_TYPES = ['trailingPeRatio', 'trailingForwardPeRatio', 'trailingMarketCap', 'trailingPegRatio'];
const KINDS = { annual: [TYPES, 12 * 366], half: [HALF_TYPES, 4 * 366], value: [VALUE_TYPES, 120] };

/** The Yahoo URL for a ticker and kind (annual, half or value), or null if it isn't a plausible ticker. */
export function fundamentalsUrl(symbol, now = Date.now(), kind = 'annual') {
  const s = String(symbol || '').trim().toUpperCase();
  const k = KINDS[kind];
  if (!k || !/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(s)) return null;
  const p = new URLSearchParams({ symbol: s, type: k[0].join(','), period1: String(Math.floor(now / 1000) - k[1] * 86400), period2: String(Math.floor(now / 1000)) });
  return `https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(s)}?${p}`;
}

const HEADERS = { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; HomeFinanceDashboard/1.0)' };

export async function onRequestGet(context) {
  const q = new URL(context.request.url).searchParams;
  const target = fundamentalsUrl(q.get('s'), Date.now(), q.get('k') || 'annual');
  if (!target) return new Response('Bad request', { status: 400 });
  const fail = (body, status, reason) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Reason': reason } });
  try {
    const r = await fetch(target, { headers: HEADERS, cf: { cacheTtlByStatus: { '200-299': q.get('k') === 'value' ? 21600 : 86400, '400-599': 0 }, cacheEverything: true } });
    if (!r.ok) return fail(`Yahoo Finance answered ${r.status} for company figures.`, r.status, `fundamentals-${r.status}`);
    return new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=86400' } });
  } catch (e) {
    return fail(`Couldn't reach Yahoo Finance: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), 502, 'fundamentals-unreachable');
  }
}
