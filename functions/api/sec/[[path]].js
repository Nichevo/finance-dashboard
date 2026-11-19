/**
 * Cloudflare Pages Function: a narrow, read-only pass-through to the SEC's
 * free company data (EDGAR), which browsers can't call directly (no CORS).
 * It sits behind Cloudflare Access with the rest of the site.
 *
 * Only three kinds of request are passed on:
 *   /api/sec/tickers                    -> www.sec.gov/files/company_tickers.json
 *   /api/sec/submissions/CIK##########  -> data.sec.gov/submissions/CIK##########.json
 *   /api/sec/facts/CIK##########        -> data.sec.gov/api/xbrl/companyfacts/CIK##########.json
 * Everything else is a 404. Good responses are cached at the edge for a day; errors are not.
 *
 * The SEC asks every caller to name itself in the User-Agent. Set the Pages
 * environment variable SEC_USER_AGENT (e.g. "Home dashboard you@example.com");
 * it is never committed.
 */

/** The SEC URL for an /api/sec/... path, or null if it isn't allowed. */
export function secUrl(path) {
  const p = String(path || '').replace(/^\/+|\/+$/g, '');
  if (p === 'tickers') return 'https://www.sec.gov/files/company_tickers.json';
  let m = /^submissions\/(CIK\d{10})$/.exec(p);
  if (m) return `https://data.sec.gov/submissions/${m[1]}.json`;
  m = /^facts\/(CIK\d{10})$/.exec(p);
  if (m) return `https://data.sec.gov/api/xbrl/companyfacts/${m[1]}.json`;
  return null;
}

/** Edge caching: keep good answers a day, never keep errors (so a fixed setting works at once). */
export const SEC_CACHE = { '200-299': 86400, '404': 3600, '400-599': 0 };

/** The User-Agent to send, or null when SEC_USER_AGENT is missing or has no email address. */
export function secAgent(value) {
  // Header values must be plain ASCII: drop quotes (including curly ones a phone keyboard adds) and any other characters.
  const ua = String(value || '').replace(/[\u2018\u2019\u201C\u201D"']/g, '').replace(/\s+/g, ' ').replace(/[^\x20-\x7E]/g, '').trim();
  return /\S+@\S+\.\S+/.test(ua) ? ua : null;
}

const text = (body, status, reason) => new Response(body, {
  status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...(reason ? { 'X-Reason': reason } : {}) },
});

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const target = secUrl(url.pathname.replace(/^\/api\/sec\//, ''));
  if (!target) return new Response('Not found', { status: 404 });
  const ua = secAgent(context.env.SEC_USER_AGENT);
  if (!ua) return text('SEC_USER_AGENT is not set (or has no email address) in Cloudflare Pages. Add it, then redeploy.', 500, 'sec-user-agent');
  try {
    const r = await fetch(target, {
      headers: { 'User-Agent': ua, Accept: 'application/json', 'Accept-Encoding': 'gzip, deflate' },
      cf: { cacheTtlByStatus: SEC_CACHE, cacheEverything: true },
    });
    if (!r.ok) {
      // Say which address failed and what the SEC's page says (e.g. "Undeclared Automated Tool"), as plain text.
      const page = (await r.text().catch(() => '')).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      return text(`The SEC answered ${r.status} for ${new URL(target).host}${new URL(target).pathname}${page ? `: "${page}"` : ''}`, r.status, `sec-${r.status}`);
    }
    return new Response(r.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=86400' } });
  } catch (e) {
    return text(`Couldn't reach the SEC: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), 502, 'sec-unreachable');
  }
}
