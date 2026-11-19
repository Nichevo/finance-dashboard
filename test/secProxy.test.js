import { describe, expect, it } from 'vitest';
import { secUrl } from '../functions/api/sec/[[path]].js';

describe('SEC pass-through', () => {
  it('the SEC pass-through only allows its three endpoints', () => {
    expect(secUrl('tickers')).toBe('https://www.sec.gov/files/company_tickers.json');
    expect(secUrl('submissions/CIK0000002222')).toBe('https://data.sec.gov/submissions/CIK0000002222.json');
    expect(secUrl('facts/CIK0000002222')).toBe('https://data.sec.gov/api/xbrl/companyfacts/CIK0000002222.json');
    for (const bad of ['', 'facts/CIK12', 'submissions/../../x', 'https://evil.example', 'facts/CIK0000002222/x']) expect(secUrl(bad)).toBeNull();
  });
});

import { newsUrl } from '../functions/api/news.js';
describe('news pass-through', () => {
  it('only builds a Google News search for a short phrase', () => {
    expect(newsUrl('Chipmaker A')).toBe('https://news.google.com/rss/search?q=Chipmaker+A&hl=en-NZ&gl=NZ&ceid=NZ%3Aen');
    for (const bad of ['', 'x'.repeat(81), 'a\nb', '<script>']) expect(newsUrl(bad)).toBeNull();
  });
});
