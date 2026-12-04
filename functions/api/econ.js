/**
 * Cloudflare Pages Function: public economic figures for Market update, from free sources
 * that browsers can't call directly. Only series codes, country codes and years are accepted,
 * nothing about the person; behind Cloudflare Access.
 *   /api/econ?src=fred&id=IRLTLT01NZM156N  ->  FRED's public CSV for one series (St. Louis Fed)
 *   /api/econ?src=imf&ind=NGDP_RPCH&c=NZL,AUS&y=2026,2027  ->  IMF World Economic Outlook figures and forecasts
 *   /api/econ?src=hol&y=2027&c=NZ  ->  public holidays from Nager.Date
 * The answer carries X-Source so the app knows how to read it.
 */

const CODE = /^[A-Z0-9_]{2,40}$/;
const ISO3 = /^[A-Z]{3,4}$/;
const ISO2 = /^[A-Z]{2}$/;
const YEAR = /^(19|20)\d\d$/;

/** The upstream URL for a request, or null if anything in it isn't acceptable. */
export function econUrl(params) {
  const get = (k) => String(params.get(k) || '').trim().toUpperCase();
  const src = get('src');
  if (src === 'FRED') {
    const id = get('id');
    return CODE.test(id) ? { source: 'fred', url: `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}` } : null;
  }
  if (src === 'IMF') {
    const ind = get('ind');
    const cs = get('c').split(',').filter(Boolean);
    const ys = get('y').split(',').filter(Boolean);
    if (!CODE.test(ind) || !cs.length || cs.length > 12 || !cs.every((c) => ISO3.test(c)) || ys.length > 12 || !ys.every((y) => YEAR.test(y))) return null;
    return { source: 'imf', url: `https://www.imf.org/external/datamapper/api/v1/${ind}/${cs.join('/')}${ys.length ? `?periods=${ys.join(',')}` : ''}` };
  }
  if (src === 'HOL') {
    const y = get('y'), c = get('c');
    return YEAR.test(y) && ISO2.test(c) ? { source: 'hol', url: `https://date.nager.at/api/v3/PublicHolidays/${y}/${c}` } : null;
  }
  return null;
}

/** True if the text looks like an answer from that source (not an error page). */
export function looksRight(source, text) {
  const t = String(text || '').trim();
  if (source === 'fred') return /^observation_date,|^DATE,/i.test(t);
  if (source === 'imf') return /"values"\s*:/.test(t);
  return t.startsWith('[');
}

const HEADERS = { Accept: 'application/json, text/csv;q=0.9, */*;q=0.5', 'User-Agent': 'Mozilla/5.0 (compatible; HomeFinanceDashboard/1.0)' };
const CACHE = { '200-299': 43200, '400-599': 0 };

export async function onRequestGet(context) {
  const up = econUrl(new URL(context.request.url).searchParams);
  if (!up) return new Response('Bad request', { status: 400 });
  try {
    const r = await fetch(up.url, { headers: HEADERS, cf: { cacheTtlByStatus: CACHE, cacheEverything: true } });
    const text = r.ok ? await r.text() : '';
    if (looksRight(up.source, text)) {
      return new Response(text, {
        headers: {
          'Content-Type': up.source === 'fred' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
          'Cache-Control': 'private, max-age=43200', 'X-Source': up.source,
        },
      });
    }
    return new Response('The source gave no figures.', { status: r.ok ? 404 : r.status, headers: { 'Cache-Control': 'no-store', 'X-Source': up.source } });
  } catch {
    return new Response('The source did not answer.', { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}
