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
    expect(u[0]).toEqual({ source: 'yahoo', url: 'https://query1.finance.yahoo.com/v8/finance/chart/CHPA?range=5y&interval=1wk' });
    expect(u[1].url).toMatch(/^https:\/\/stooq\.com\/q\/d\/l\/\?s=chpa\.us&i=w&d1=\d{8}$/);
    expect(priceUrls('ABC.NZ', '1y')).toHaveLength(1);
    for (const [s, r] of [['', '5y'], ['CHPA', '2d'], ['../x', '5y'], ['A B', '1y'], ['x'.repeat(20), '1y']]) expect(priceUrls(s, r)).toBeNull();
  });
});

import { lookupUrl } from '../functions/api/lookup.js';
describe('ticker lookup pass-through', () => {
  it('only builds a symbol search for a short name', () => {
    expect(lookupUrl('Robot maker H')).toBe('https://query1.finance.yahoo.com/v1/finance/search?q=Robot+maker+H&quotesCount=8&newsCount=0&listsCount=0');
    for (const bad of ['', 'x'.repeat(81), 'a\nb', '<x>']) expect(lookupUrl(bad)).toBeNull();
  });
});
