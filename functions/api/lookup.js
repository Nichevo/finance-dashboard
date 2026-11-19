/**
 * Cloudflare Pages Function: guesses a company's ticker from its name, using
 * Yahoo Finance's public symbol search. Only a short name is accepted and only
 * that one search is fetched; behind Cloudflare Access.
 *   /api/lookup?q=Example%20Co  ->  query1.finance.yahoo.com/v1/finance/search?q=Example%20Co ...
 */

/** The search URL for a company name, or null if the name isn't acceptable. */
export function lookupUrl(q) {
  const s = String(q || '').trim();
  if (!s || s.length > 80 || /[\r\n<>]/.test(s)) return null;
  const p = new URLSearchParams({ q: s, quotesCount: '8', newsCount: '0', listsCount: '0' });
  return `https://query1.finance.yahoo.com/v1/finance/search?${p}`;
}

const HEADERS = { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; HomeFinanceDashboard/1.0)' };

export async function onRequestGet(context) {
  const target = lookupUrl(new URL(context.request.url).searchParams.get('q'));
  if (!target) return new Response('Bad request', { status: 400 });
  try {
    const r = await fetch(target, { headers: HEADERS, cf: { cacheTtlByStatus: { '200-299': 604800, '400-599': 0 }, cacheEverything: true } });
    if (!r.ok) return new Response(`The ticker search answered ${r.status}.`, { status: r.status, headers: { 'Cache-Control': 'no-store', 'X-Reason': `lookup-${r.status}` } });
    return new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=604800' } });
  } catch (e) {
    return new Response(`Couldn't reach the ticker search: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), { status: 502, headers: { 'Cache-Control': 'no-store', 'X-Reason': 'lookup-unreachable' } });
  }
}
