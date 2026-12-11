import type { Analysts } from '../model/analysts';
import { readYahooAnalysts } from '../model/analysts';
/**
 * Fetches public company information for the drill-down. Only the company's
 * name or ticker leaves the device, never amounts or holdings:
 * - SEC figures and filings through this site's own /api/sec function
 *   (functions/api/sec), because the SEC doesn't allow browsers to call it.
 * - A short description from Wikipedia's public API.
 * - Yearly figures for non-US companies from Yahoo Finance through /api/fundamentals (ticker only).
 * - Share price history through this site's /api/price function (ticker only).
 * Results are kept in memory for the session.
 */
import type { Financials, Profile, TickerEntry } from '../model/company';
import { cikPad, findCompany, readFinancials, readProfile, readTickers } from '../model/company';
import type { NewsItem } from '../model/news';
import { readRss } from '../model/news';
import type { Valuation } from '../model/fundamentals';
import { readYahooFundamentals, readYahooValuation } from '../model/fundamentals';
import type { HalfFigures } from '../model/halves';
import { readYahooHalves, secHalves } from '../model/halves';
import { readYahooPeers } from '../model/peers';
import type { PriceHistory, TickerGuess } from '../model/price';
import { pickTicker, readStooqCsv, readYahooChart } from '../model/price';

const memo = new Map<string, Promise<unknown>>();
function once<T>(key: string, f: () => Promise<T>): Promise<T> {
  if (!memo.has(key)) memo.set(key, f().catch((e) => { memo.delete(key); throw e; }));
  return memo.get(key) as Promise<T>;
}

/**
 * Calls to this site's Yahoo-backed functions go through a small queue (a few at a time) and are
 * retried after a pause when Yahoo answers "too many requests", so opening Companies with many
 * companies and their comparison companies doesn't get the site throttled.
 */
const YAHOO_AT_ONCE = 4;
let running = 0;
const waiting: (() => void)[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function yahooFetch(url: string, tries = 3): Promise<Response> {
  if (running >= YAHOO_AT_ONCE) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    for (let i = 0; ; i++) {
      const r = await fetch(url, { credentials: 'same-origin' });
      if (i >= tries - 1 || ![429, 502, 503].includes(r.status)) return r;
      await sleep(1500 * 2 ** i + Math.random() * 500);
    }
  } finally {
    running--;
    waiting.shift()?.();
  }
}

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (r.status === 404 && url.startsWith('/api/')) throw new Error('Company figures need the site to be running on Cloudflare (not available in local preview).');
  if (r.headers.get('X-Reason') === 'sec-user-agent') throw new Error('Company figures need the SEC_USER_AGENT setting in Cloudflare Pages (a name and an email address), then a redeploy.');
  if (r.status === 403 && !r.headers.get('X-Reason')) throw new Error('The SEC refused the request (403). Check SEC_USER_AGENT in Cloudflare Pages is a name and an email address, then redeploy.');
  if (!r.ok) {
    const why = r.headers.get('X-Reason') ? (await r.text().catch(() => '')).slice(0, 300) : '';
    const hint = r.status === 403 ? ' Check SEC_USER_AGENT is a name and your real email address (not an example one), then redeploy.' : '';
    throw new Error(why ? `Couldn't load company data. ${why}${hint}` : `Couldn't load company data (${r.status}).${hint}`);
  }
  return r.json();
}

/** The SEC's ticker list: the copy saved when the site was built, else asked of the SEC now. */
async function bundledTickers() {
  try {
    const r = await fetch('/sec-tickers.json', { credentials: 'same-origin' });
    if (!r.ok || !/json/.test(r.headers.get('Content-Type') ?? '')) return [];
    return readTickers(await r.json());
  } catch {
    return [];
  }
}
const tickers = () => once('tickers', async () => {
  const saved = await bundledTickers();
  return saved.length ? saved : readTickers(await getJson('/api/sec/tickers'));
});

export interface SecCompany {
  entry: TickerEntry;
  profile: Profile;
  financials: Financials;
  halves: HalfFigures[];
}

/** The SEC's figures for a company, or null when it doesn't file with the SEC (or can't be matched). */
export function secCompany(name: string, ticker?: string): Promise<SecCompany | null> {
  return once(`sec:${name}|${ticker ?? ''}`, async () => {
    const entry = findCompany(await tickers(), name, ticker);
    if (!entry) return null;
    const id = cikPad(entry.cik);
    const [subs, facts] = await Promise.all([getJson(`/api/sec/submissions/${id}`), getJson(`/api/sec/facts/${id}`).catch(() => ({}))]);
    return { entry, profile: readProfile(subs, entry.cik), financials: readFinancials(facts), halves: secHalves(facts) };
  });
}

/** Just the SEC filing list for a company (no yearly figures), or null when it doesn't file with the SEC. */
export function secProfile(name: string, ticker?: string): Promise<Profile | null> {
  return once(`secprofile:${name}|${ticker ?? ''}`, async () => {
    const entry = findCompany(await tickers(), name, ticker);
    if (!entry) return null;
    return readProfile(await getJson(`/api/sec/submissions/${cikPad(entry.cik)}`), entry.cik);
  });
}

export interface WikiSummary {
  title: string;
  description: string;
  extract: string;
  url: string;
}

/** A short "what they do" from Wikipedia: the best search hit for the company, then its summary. */
export function wikiSummary(query: string): Promise<WikiSummary | null> {
  return once(`wiki:${query}`, async () => {
    const q = new URLSearchParams({ action: 'query', list: 'search', srsearch: `${query} company`, srlimit: '1', format: 'json', origin: '*' });
    const s = (await (await fetch(`https://en.wikipedia.org/w/api.php?${q}`)).json()) as { query?: { search?: { title: string }[] } };
    const title = s.query?.search?.[0]?.title;
    if (!title) return null;
    const p = (await (await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)).json()) as {
      title?: string; description?: string; extract?: string; content_urls?: { desktop?: { page?: string } };
    };
    return { title: p.title ?? title, description: p.description ?? '', extract: p.extract ?? '', url: p.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}` };
  });
}

/** Recent headlines about a company (through this site's /api/news function). */
export function news(query: string): Promise<NewsItem[]> {
  return once(`news:${query}`, async () => {
    const r = await fetch(`/api/news?q=${encodeURIComponent(query)}`, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(r.status === 404 ? 'News needs the site to be running on Cloudflare.' : `No news source answered (${r.status}). Try again later.`);
    return readRss(await r.text());
  });
}

/** Share price history for a ticker (through this site's /api/price function). */
export function priceHistory(symbol: string, range: '1y' | '5y' | '10y' | 'max'): Promise<PriceHistory | null> {
  return once(`price:${symbol}|${range}`, async () => {
    const r = await yahooFetch(`/api/price?s=${encodeURIComponent(symbol)}&r=${range}`);
    if (r.status === 404 && !r.headers.get('X-Source')) {
      const t = await r.text();
      if (/No price source/.test(t)) return null;
      throw new Error('Share prices need the site to be running on Cloudflare.');
    }
    if (!r.ok) throw new Error(`No price source answered (${r.status}). Try again later.`);
    return r.headers.get('X-Source') === 'stooq' ? readStooqCsv(await r.text(), symbol) : readYahooChart(await r.json());
  });
}

/** A best guess at a company's ticker from its name (through this site's /api/lookup function), or null. */
export function guessTicker(name: string, country?: string): Promise<TickerGuess | null> {
  return once(`lookup:${name}|${country ?? ''}`, async () => {
    const r = await yahooFetch(`/api/lookup?q=${encodeURIComponent(name)}`);
    if (!r.ok) return null;
    return pickTicker(await r.json(), country);
  });
}

/** Similar companies' tickers from Yahoo Finance (through /api/peers). */
export function similarTickers(symbol: string): Promise<string[]> {
  return once(`peers:${symbol}`, async () => {
    const r = await yahooFetch(`/api/peers?s=${encodeURIComponent(symbol)}`);
    if (!r.ok) throw new Error(r.headers.get('X-Reason') ? (await r.text()).slice(0, 300) : `Couldn't load similar companies (${r.status}).`);
    return readYahooPeers(await r.json());
  });
}

/** Yearly figures for any company: from the SEC when it files there (and isn't an NZX or ASX listing), else Yahoo. */
export function anyFinancials(name: string, ticker: string): Promise<{ fin: Financials | null; source: 'sec' | 'yahoo' | '' }> {
  return once(`anyfin:${name}|${ticker}`, async () => {
    const abroad = /\.(NZ|AX)$/i.test(ticker);
    if (!abroad) {
      const sec = await secCompany(name, ticker).catch(() => null);
      if (sec && sec.financials.years.length) return { fin: sec.financials, source: 'sec' as const };
    }
    if (!ticker) return { fin: null, source: '' as const };
    // A failed Yahoo call (e.g. too many requests) is thrown, not remembered, so it can be retried.
    const y = await yahooFinancials(ticker);
    return y && y.years.length ? { fin: y, source: 'yahoo' as const } : { fin: null, source: '' as const };
  });
}

/** Half-year (or quarterly) figures from Yahoo Finance for a ticker; [] if it has none. */
export function yahooHalves(symbol: string): Promise<HalfFigures[]> {
  return once(`halves:${symbol}`, async () => {
    const r = await yahooFetch(`/api/fundamentals?s=${encodeURIComponent(symbol)}&k=half`);
    if (!r.ok) throw new Error(r.headers.get('X-Reason') ? (await r.text()).slice(0, 300) : `Couldn't load half-year figures (${r.status}).`);
    return readYahooHalves(await r.json());
  });
}

/** P/E, forward P/E and market value from Yahoo Finance for a ticker, or null. */
export function valuation(symbol: string): Promise<Valuation | null> {
  return once(`value:${symbol}`, async () => {
    const r = await yahooFetch(`/api/fundamentals?s=${encodeURIComponent(symbol)}&k=value`);
    if (!r.ok) return null;
    return readYahooValuation(await r.json());
  });
}

/** Yearly figures from Yahoo Finance for a ticker (through /api/fundamentals), for companies outside the SEC. */
export function yahooFinancials(symbol: string): Promise<Financials> {
  return once(`fund:${symbol}`, async () => {
    const r = await yahooFetch(`/api/fundamentals?s=${encodeURIComponent(symbol)}`);
    if (r.status === 404 && !r.headers.get('X-Reason')) throw new Error('Company figures need the site to be running on Cloudflare.');
    if (!r.ok) throw new Error(r.headers.get('X-Reason') ? (await r.text()).slice(0, 300) : `Couldn't load company figures (${r.status}).`);
    return readYahooFundamentals(await r.json());
  });
}

/** Analyst targets, ratings and results against forecast (through /api/analysts); null when Yahoo won't say. */
export function analysts(symbol: string): Promise<Analysts | null> {
  return once(`analysts:${symbol}`, async () => {
    const r = await yahooFetch(`/api/analysts?s=${encodeURIComponent(symbol)}`);
    if (!r.ok) return null;
    return readYahooAnalysts(await r.json());
  });
}
