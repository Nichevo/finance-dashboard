/**
 * Cloudflare Pages Function: recent news headlines for a company, from public
 * RSS news searches (browsers can't read them directly). Only a short search
 * phrase is accepted and only these feeds are fetched; behind Cloudflare Access.
 *   /api/news?q=Example%20Co  ->  Google News RSS search, or Bing News RSS if Google refuses
 * Google often refuses requests from cloud servers (503), hence the second source.
 */

/** The feed URLs to try for a search phrase, in order, or null if the phrase isn't acceptable. */
export function newsUrls(q) {
  const s = String(q || '').trim();
  if (!s || s.length > 80 || /[\r\n<>]/.test(s)) return null;
  const g = new URLSearchParams({ q: s, hl: 'en-NZ', gl: 'NZ', ceid: 'NZ:en' });
  const b = new URLSearchParams({ q: s, format: 'rss', setlang: 'en-NZ' });
  return [`https://news.google.com/rss/search?${g}`, `https://www.bing.com/news/search?${b}`];
}

/** Kept for older callers: the first feed URL. */
export function newsUrl(q) {
  return newsUrls(q)?.[0] ?? null;
}

const HEADERS = { Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.5', 'User-Agent': 'Mozilla/5.0 (compatible; HomeFinanceDashboard/1.0)' };
const CACHE = { '200-299': 1800, '400-599': 0 };

export async function onRequestGet(context) {
  const urls = newsUrls(new URL(context.request.url).searchParams.get('q'));
  if (!urls) return new Response('Bad request', { status: 400 });
  let last = 502;
  for (const target of urls) {
    try {
      const r = await fetch(target, { headers: HEADERS, cf: { cacheTtlByStatus: CACHE, cacheEverything: true } });
      const text = r.ok ? await r.text() : '';
      if (r.ok && /<item[\s>]/.test(text)) {
        return new Response(text, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'private, max-age=1800' } });
      }
      last = r.ok ? 204 : r.status;
    } catch {
      last = 502;
    }
  }
  if (last === 204) return new Response('<rss><channel></channel></rss>', { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' } });
  return new Response('No news source answered.', { status: last, headers: { 'Cache-Control': 'no-store' } });
}
