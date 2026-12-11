import { describe, expect, it } from 'vitest';
import { SEC_CACHE, secAgent, secUrl } from '../functions/api/sec/[[path]].js';

describe('SEC pass-through', () => {
  it('the SEC pass-through only allows its three endpoints', () => {
    expect(secUrl('tickers')).toBe('https://www.sec.gov/files/company_tickers.json');
    expect(secUrl('submissions/CIK0000002222')).toBe('https://data.sec.gov/submissions/CIK0000002222.json');
    expect(secUrl('facts/CIK0000002222')).toBe('https://data.sec.gov/api/xbrl/companyfacts/CIK0000002222.json');
    expect(secAgent(' Home dashboard me@example.com ')).toBe('Home dashboard me@example.com');
    expect(secAgent('Personal finance dashboard')).toBeNull();
    expect(secAgent(undefined)).toBeNull();
    expect(secAgent('Home dashboard\nme@example.com')).toBe('Home dashboard me@example.com');
    expect(secAgent('\u201CHome dashboard m\u0101 me@example.com\u201D')).toBe('Home dashboard m me@example.com');
    expect(SEC_CACHE['400-599']).toBe(0);
    for (const bad of ['', 'facts/CIK12', 'submissions/../../x', 'https://evil.example', 'facts/CIK0000002222/x']) expect(secUrl(bad)).toBeNull();
  });
});

import { newsUrl, newsUrls } from '../functions/api/news.js';
describe('news pass-through', () => {
  it('only builds a Google News search for a short phrase', () => {
    expect(newsUrl('Chipmaker A')).toBe('https://news.google.com/rss/search?q=Chipmaker+A&hl=en-NZ&gl=NZ&ceid=NZ%3Aen');
    expect(newsUrls('Chipmaker A')[1]).toBe('https://www.bing.com/news/search?q=Chipmaker+A&format=rss&setlang=en-NZ');
    for (const bad of ['', 'x'.repeat(81), 'a\nb', '<script>']) expect(newsUrl(bad)).toBeNull();
  });
});

import { priceUrls } from '../functions/api/price.js';
describe('price pass-through', () => {
  it('only builds price lookups for a ticker and a known range', () => {
    const u = priceUrls('chpa', '5y');
    expect(u[0]).toEqual({ source: 'yahoo', url: 'https://query1.finance.yahoo.com/v8/finance/chart/CHPA?range=5y&interval=1wk&events=div%2Csplits' });
    expect(u[1].url).toMatch(/^https:\/\/stooq\.com\/q\/d\/l\/\?s=chpa\.us&i=w&d1=\d{8}$/);
    expect(priceUrls('ABC.NZ', '1y')).toHaveLength(1);
    expect(priceUrls('^nz50', '1y')).toEqual([{ source: 'yahoo', url: 'https://query1.finance.yahoo.com/v8/finance/chart/%5ENZ50?range=1y&interval=1d&events=div%2Csplits' }]);
    expect(priceUrls('NZDUSD=X', '1y')).toHaveLength(1);
    expect(priceUrls('^GSPC', 'max')?.[0].url).toMatch(/period1=-2208988800&period2=\d+&interval=1mo/);
    expect(priceUrls('^GSPC', 'max')?.[1].url).toContain('range=max&interval=1mo');
    expect(priceUrls('spy', 'max')?.[2].url).toContain('d1=18700101');
    expect(priceUrls('GC=F', '1y')).toHaveLength(1);
    for (const [s, r] of [['', '5y'], ['CHPA', '2d'], ['../x', '5y'], ['A B', '1y'], ['x'.repeat(20), '1y'], ['^^X', '1y'], ['X^', '1y']]) expect(priceUrls(s, r)).toBeNull();
  });
});

import { lookupUrl } from '../functions/api/lookup.js';
describe('ticker lookup pass-through', () => {
  it('only builds a symbol search for a short name', () => {
    expect(lookupUrl('Robot maker H')).toBe('https://query1.finance.yahoo.com/v1/finance/search?q=Robot+maker+H&quotesCount=8&newsCount=0&listsCount=0');
    for (const bad of ['', 'x'.repeat(81), 'a\nb', '<x>']) expect(lookupUrl(bad)).toBeNull();
  });
});

import { fundamentalsUrl } from '../functions/api/fundamentals.js';
import { yahooTypes } from '../src/model/fundamentals.ts';
import { YAHOO_HALF_SERIES } from '../src/model/halves.ts';
const yahooHalfTypes = () => Object.values(YAHOO_HALF_SERIES).flat();
describe('fundamentals pass-through', () => {
  it('only builds a Yahoo request for a ticker, asking for every series the app reads', () => {
    const u = new URL(fundamentalsUrl('abc.nz', Date.UTC(2026, 10, 19)));
    expect(u.host).toBe('query2.finance.yahoo.com');
    expect(u.pathname).toBe('/ws/fundamentals-timeseries/v1/finance/timeseries/ABC.NZ');
    const types = u.searchParams.get('type').split(',');
    for (const t of yahooTypes()) expect(types).toContain(t);
    for (const bad of ['', '../x', 'A B', 'x'.repeat(20)]) expect(fundamentalsUrl(bad)).toBeNull();
    const half = new URL(fundamentalsUrl('ABC.NZ', Date.UTC(2026, 10, 19), 'half')).searchParams.get('type').split(',');
    for (const t of yahooHalfTypes()) expect(half).toContain(t);
    expect(new URL(fundamentalsUrl('ABC.NZ', Date.UTC(2026, 10, 19), 'value')).searchParams.get('type')).toContain('trailingPeRatio');
    expect(fundamentalsUrl('ABC.NZ', 0, 'other')).toBeNull();
  });
});

import { analystsUrl, cookiesFrom } from '../functions/api/analysts.js';

describe('analysts proxy', () => {
  it('builds the quoteSummary URL with the crumb and rejects odd tickers', () => {
    const u = new URL(analystsUrl('fph.nz', 'ab/c'));
    expect(u.pathname).toBe('/v10/finance/quoteSummary/FPH.NZ');
    expect(u.searchParams.get('crumb')).toBe('ab/c');
    expect(u.searchParams.get('modules')).toMatch(/financialData/);
    expect(analystsUrl('../x', 'c')).toBeNull();
  });
  it('turns Set-Cookie headers into a Cookie header', () => {
    const h = new Headers();
    h.append('set-cookie', 'A3=d=xyz; Expires=Wed, 01 Dec 2027 00:00:00 GMT; Domain=.yahoo.com');
    h.append('set-cookie', 'B=1; Path=/');
    expect(cookiesFrom(h)).toBe('A3=d=xyz; B=1');
  });
});
