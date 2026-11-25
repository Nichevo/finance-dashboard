/**
 * Cloudflare Pages Function: yearly company figures for one ticker from Yahoo
 * Finance's public fundamentals data, for companies the SEC doesn't cover (NZX,
 * ASX and others). Only a ticker is accepted; behind Cloudflare Access.
 *   /api/fundamentals?s=ABC.NZ  ->  query2.finance.yahoo.com/ws/fundamentals-timeseries/...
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

/** The Yahoo URL for a ticker, or null if it isn't a plausible ticker. */
export function fundamentalsUrl(symbol, now = Date.now()) {
  const s = String(symbol || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(s)) return null;
  const p = new URLSearchParams({ symbol: s, type: TYPES.join(','), period1: String(Math.floor(now / 1000) - 12 * 366 * 86400), period2: String(Math.floor(now / 1000)) });
  return `https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(s)}?${p}`;
}

const HEADERS = { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; HomeFinanceDashboard/1.0)' };

export async function onRequestGet(context) {
  const target = fundamentalsUrl(new URL(context.request.url).searchParams.get('s'));
  if (!target) return new Response('Bad request', { status: 400 });
  const fail = (body, status, reason) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Reason': reason } });
  try {
    const r = await fetch(target, { headers: HEADERS, cf: { cacheTtlByStatus: { '200-299': 86400, '400-599': 0 }, cacheEverything: true } });
    if (!r.ok) return fail(`Yahoo Finance answered ${r.status} for company figures.`, r.status, `fundamentals-${r.status}`);
    return new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=86400' } });
  } catch (e) {
    return fail(`Couldn't reach Yahoo Finance: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), 502, 'fundamentals-unreachable');
  }
}
