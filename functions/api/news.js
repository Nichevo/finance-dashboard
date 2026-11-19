/**
 * Cloudflare Pages Function: recent news headlines for a company, from Google
 * News' public RSS search (browsers can't read it directly). Only a short search
 * phrase is accepted and only that one feed is fetched; behind Cloudflare Access.
 *   /api/news?q=Example%20Co  ->  news.google.com/rss/search?q=Example%20Co ...
 */

/** The feed URL for a search phrase, or null if the phrase isn't acceptable. */
export function newsUrl(q) {
  const s = String(q || '').trim();
  if (!s || s.length > 80 || /[\r\n<>]/.test(s)) return null;
  const p = new URLSearchParams({ q: s, hl: 'en-NZ', gl: 'NZ', ceid: 'NZ:en' });
  return `https://news.google.com/rss/search?${p}`;
}

export async function onRequestGet(context) {
  const target = newsUrl(new URL(context.request.url).searchParams.get('q'));
  if (!target) return new Response('Bad request', { status: 400 });
  const r = await fetch(target, { headers: { Accept: 'application/rss+xml' }, cf: { cacheTtl: 1800, cacheEverything: true } });
  return new Response(r.body, {
    status: r.status,
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': r.ok ? 'private, max-age=1800' : 'no-store' },
  });
}
