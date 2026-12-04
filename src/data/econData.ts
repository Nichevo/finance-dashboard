/**
 * Public economic figures for Market update, through this site's /api/econ function.
 * Only series codes, country codes and years leave the device. Kept in memory for the session
 * (the function caches answers for 12 hours).
 */
import type { Obs } from '../model/economy';
import { readFredCsv, readImf } from '../model/economy';
import { readNagerHolidays } from '../model/marketHours';

const memo = new Map<string, Promise<unknown>>();
function once<T>(key: string, f: () => Promise<T>): Promise<T> {
  if (!memo.has(key)) memo.set(key, f().catch((e) => { memo.delete(key); throw e; }));
  return memo.get(key) as Promise<T>;
}

async function get(url: string): Promise<Response> {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (r.status === 404 && !r.headers.get('X-Source')) throw new Error('Economic figures need the site to be running on Cloudflare.');
  return r;
}

/** One FRED series, oldest first; empty if FRED has nothing for it. */
export function fredSeries(id: string): Promise<Obs[]> {
  return once(`fred:${id}`, async () => {
    const r = await get(`/api/econ?src=fred&id=${encodeURIComponent(id)}`);
    return r.ok ? readFredCsv(await r.text()) : [];
  });
}

/** IMF World Economic Outlook values for one indicator: country → year → value. */
export function imfIndicator(ind: string, countries: string[], years: string[]): Promise<Record<string, Record<string, number>>> {
  return once(`imf:${ind}|${countries.join(',')}|${years.join(',')}`, async () => {
    const r = await get(`/api/econ?src=imf&ind=${encodeURIComponent(ind)}&c=${countries.join(',')}&y=${years.join(',')}`);
    return r.ok ? readImf(await r.json(), ind) : {};
  });
}

/** A country's public holidays for a year (only those that close the whole country, or the region given). */
export function publicHolidays(country: string, year: number, region?: string): Promise<string[]> {
  return once(`hol:${country}|${year}|${region ?? ''}`, async () => {
    const r = await get(`/api/econ?src=hol&c=${country}&y=${year}`);
    return r.ok ? readNagerHolidays(await r.json(), region) : [];
  });
}
