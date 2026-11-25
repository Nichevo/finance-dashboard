/**
 * Similar companies for a ticker, from Yahoo Finance's public "recommendations by symbol"
 * list (companies people also look at, mostly in the same industry). Only the ticker is sent.
 *   /api/peers?s=ABC.NZ  ->  query2.finance.yahoo.com/v6/finance/recommendationsbysymbol/ABC.NZ
 */

/** The Yahoo URL for a ticker, or null if it isn't a plausible ticker. */
export function peersUrl(symbol) {
  const s = String(symbol || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(s)) return null;
  return `https://query2.finance.yahoo.com/v6/finance/recommendationsbysymbol/${encodeURIComponent(s)}`;
}

const HEADERS = { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; HomeFinanceDashboard/1.0)' };

export async function onRequestGet(context) {
  const target = peersUrl(new URL(context.request.url).searchParams.get('s'));
  if (!target) return new Response('Bad request', { status: 400 });
  const fail = (body, status, reason) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Reason': reason } });
  try {
    const r = await fetch(target, { headers: HEADERS, cf: { cacheTtlByStatus: { '200-299': 86400, '400-599': 0 }, cacheEverything: true } });
    if (!r.ok) return fail(`Yahoo Finance answered ${r.status} for similar companies.`, r.status, `peers-${r.status}`);
    return new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=86400' } });
  } catch (e) {
    return fail(`Couldn't reach Yahoo Finance: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), 502, 'peers-unreachable');
  }
}
