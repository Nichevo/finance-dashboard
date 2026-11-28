/**
 * Cloudflare Pages Function: analyst price targets, ratings and results against forecast for one
 * ticker, from Yahoo Finance's quoteSummary. Yahoo only answers that with a session cookie and a
 * "crumb", so this gets both first (fc.yahoo.com sets the cookie; getcrumb returns the crumb) and
 * keeps them for a few hours. Only a ticker is accepted; behind Cloudflare Access.
 *   /api/analysts?s=ABC.NZ  ->  { financialData, recommendationTrend, earningsHistory }
 * If Yahoo refuses, the app falls back to Price target / EPS forecast rows in the Company figures tab.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MODULES = 'financialData,recommendationTrend,earningsHistory';
let session = null; // { cookie, crumb, at }

export function analystsUrl(symbol, crumb) {
  const s = String(symbol || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(s)) return null;
  return `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(s)}?modules=${MODULES}&crumb=${encodeURIComponent(crumb || '')}`;
}

/** The cookie pairs from Set-Cookie headers, as a Cookie header value. */
export function cookiesFrom(headers) {
  const all = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : String(headers.get('set-cookie') || '').split(/,(?=\s*[A-Za-z0-9_]+=)/);
  return all.map((c) => c.split(';')[0].trim()).filter((c) => /^[^=]+=.+/.test(c)).join('; ');
}

async function getSession(fresh) {
  if (!fresh && session && Date.now() - session.at < 4 * 3600e3) return session;
  const r = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': UA }, redirect: 'manual' });
  const cookie = cookiesFrom(r.headers);
  if (!cookie) throw new Error('Yahoo gave no session cookie.');
  const c = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, Cookie: cookie } });
  const crumb = (await c.text()).trim();
  if (!c.ok || !crumb || crumb.length > 40 || /[<{\s]/.test(crumb)) throw new Error(`Yahoo gave no crumb (${c.status}).`);
  session = { cookie, crumb, at: Date.now() };
  return session;
}

export async function onRequestGet(context) {
  const q = new URL(context.request.url).searchParams;
  if (!analystsUrl(q.get('s'), 'x')) return new Response('Bad request', { status: 400 });
  const fail = (body, status, reason) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Reason': reason } });
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`https://analysts.cache/${encodeURIComponent(q.get('s').toUpperCase())}`);
  try {
    const hit = cache && (await cache.match(key));
    if (hit) return hit;
    let r;
    for (const fresh of [false, true]) {
      const s = await getSession(fresh);
      r = await fetch(analystsUrl(q.get('s'), s.crumb), { headers: { 'User-Agent': UA, Cookie: s.cookie, Accept: 'application/json' } });
      if (r.status !== 401 && r.status !== 403) break;
    }
    if (!r.ok) return fail(`Yahoo Finance answered ${r.status} for analyst data.`, r.status, `analysts-${r.status}`);
    const out = new Response(await r.text(), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=21600' } });
    if (cache) context.waitUntil?.(cache.put(key, new Response(out.clone().body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' } })));
    return out;
  } catch (e) {
    return fail(`Couldn't get analyst data from Yahoo: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), 502, 'analysts-unreachable');
  }
}
