/**
 * Cloudflare Pages Function: share price history for one ticker, for the
 * company drill-down's price chart. Browsers can't call these sources directly.
 * Only a ticker symbol (or an index / exchange-rate symbol such as ^NZ50 or NZDUSD=X) and a range are accepted; behind Cloudflare Access.
 *   /api/price?s=NVDA&r=5y  (1y, 5y, 10y or max) ->  Yahoo Finance's public chart data,
 *                               or Stooq's daily CSV (US tickers) if Yahoo refuses.
 * The answer carries an X-Source header (yahoo or stooq) so the app knows how to read it.
 */

/** Range -> [Yahoo interval, Stooq interval]. 'max' is the whole history, monthly (for yearly returns). */
export const RANGES = { '1y': ['1d', 'd'], '5y': ['1wk', 'w'], '10y': ['1mo', 'm'], max: ['1mo', 'm'] };

/** The sources to try for a ticker and range, in order, or null if either isn't acceptable. */
export function priceUrls(symbol, range) {
  const s = String(symbol || '').trim().toUpperCase();
  const r = RANGES[range] ? range : null;
  if (!r || !/^\^?[A-Z0-9][A-Z0-9.\-=]{0,14}$/.test(s)) return null;
  const [yi, si] = RANGES[r];
  const base = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}`;
  const out = [{ source: 'yahoo', url: `${base}?range=${r}&interval=${yi}&events=div%2Csplits` }];
  // For the whole history ask from 1900 explicitly first (range=max can come back shorter); period2 is the end of today (UTC) so answers cache for the day.
  if (r === 'max') out.unshift({ source: 'yahoo', url: `${base}?period1=-2208988800&period2=${(Math.floor(Date.now() / 864e5) + 1) * 86400}&interval=${yi}&events=div%2Csplits` });
  if (!/[.^=]/.test(s)) {
    const from = r === 'max' ? '18700101' : new Date(Date.now() - parseInt(r, 10) * 366 * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
    out.push({ source: 'stooq', url: `https://stooq.com/q/d/l/?s=${encodeURIComponent(s.toLowerCase())}.us&i=${si}&d1=${from}` });
  }
  return out;
}

const HEADERS = { Accept: 'application/json, text/csv;q=0.9, */*;q=0.5', 'User-Agent': 'Mozilla/5.0 (compatible; HomeFinanceDashboard/1.0)' };
const CACHE = { '200-299': 21600, '400-599': 0 };

export async function onRequestGet(context) {
  const p = new URL(context.request.url).searchParams;
  const urls = priceUrls(p.get('s'), p.get('r') || '5y');
  if (!urls) return new Response('Bad request', { status: 400 });
  let last = 502;
  for (const { source, url } of urls) {
    try {
      const r = await fetch(url, { headers: HEADERS, cf: { cacheTtlByStatus: CACHE, cacheEverything: true } });
      const text = r.ok ? await r.text() : '';
      const good = source === 'yahoo' ? /"timestamp"\s*:/.test(text) : /^Date,/i.test(text.trim());
      if (good) {
        return new Response(text, {
          headers: { 'Content-Type': source === 'yahoo' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8', 'Cache-Control': 'private, max-age=21600', 'X-Source': source },
        });
      }
      last = r.ok ? 404 : r.status;
    } catch {
      last = 502;
    }
  }
  return new Response('No price source answered.', { status: last, headers: { 'Cache-Control': 'no-store' } });
}
