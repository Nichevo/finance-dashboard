import { describe, expect, it } from 'vitest';
import type { MarketMoves } from './markets';
import {
  biggestMoves, currencyEffect, exposureCurrency, inNzd, kindOf, marketSummary, moveQuery, moveSplit, movers, pickHeadline, proxySymbol, movesInNzd, nearHighs, nzdPair, periodStart,
  quoteCurrency, readMarketDates, readOcr, regionMoves, regionOf, upcomingDates, usualRange,
} from './marketView';

const mv = (o: Partial<MarketMoves>): MarketMoves => ({ last: 1, lastDate: '2026-11-27', day: null, week: null, month: null, ytd: null, year: null, fromHigh: 0, ...o });

describe('market view', () => {
  it('knows each symbol’s region, kind and currency', () => {
    expect(regionOf('^nz50')).toBe('NZ');
    expect(regionOf('URTH')).toBe('World');
    expect(regionOf('GC=F')).toBeNull();
    expect(kindOf({ symbol: 'NZDUSD=X', fx: true, rate: false })).toBe('currencies');
    expect(kindOf({ symbol: '^TNX', fx: false, rate: true })).toBe('rates');
    expect(kindOf({ symbol: 'GC=F', fx: false, rate: false })).toBe('commodities');
    expect(kindOf({ symbol: '^VIX', fx: false, rate: false })).toBe('mood');
    expect(kindOf({ symbol: '^GSPC', fx: false, rate: false })).toBe('shares');
    expect(quoteCurrency('^AXJO', '')).toBe('AUD');
    expect(quoteCurrency('^N225', 'jpy')).toBe('JPY');
    expect(nzdPair('USD')).toBe('NZDUSD=X');
    expect(nzdPair('NZD')).toBeNull();
  });

  it('converts moves to NZD', () => {
    // US shares +10% while the NZD rose 10% against the dollar: flat in NZD.
    expect(inNzd(0.1, 'USD', 0.1)).toBeCloseTo(0);
    expect(inNzd(0.1, 'NZD', null)).toBe(0.1);
    expect(inNzd(0.1, 'USD', null)).toBeNull();
    const m = movesInNzd(mv({ day: 0.02, year: 0.21, fromHigh: -0.03 }), 'USD', mv({ day: 0.02, year: 0.1 }));
    expect(m.day).toBeCloseTo(0);
    expect(m.year).toBeCloseTo(0.1);
    expect(m.fromHigh).toBe(-0.03);
    expect(m.week).toBeNull();
  });

  it('averages regions and writes a summary from the numbers', () => {
    const regions = regionMoves([
      { symbol: '^GSPC', moves: mv({ day: 0.01 }) }, { symbol: '^IXIC', moves: mv({ day: 0.03 }) },
      { symbol: '^NZ50', moves: mv({ day: 0.005 }) }, { symbol: '^N225', moves: mv({ day: -0.01 }) }, { symbol: 'GC=F', moves: mv({ day: 0.5 }) },
    ], 'day');
    expect(regions.map((r) => r.region)).toEqual(['NZ', 'US', 'Asia']);
    expect(regions.find((r) => r.region === 'US')!.move).toBeCloseTo(0.02);
    const s = marketSummary({ regions, nzdUsd: 0.005, us10: -0.0006, mood: { vix: 14.1, vixLow: 15, vixHigh: 22, nearHigh: 0, shareCount: 0 }, period: 'day' });
    expect(s).toContain('Shares rose in most regions on the day, led by US (+2.0%) with Asia weakest (−1.0%).');
    expect(s).toContain('The NZD rose 0.5% against the US dollar');
    expect(s).toContain('US 10-year rates fell 6 basis points.');
    expect(s).toContain('calm, below its usual range');
    expect(marketSummary({ regions: [], nzdUsd: null, us10: null, mood: null, period: 'week' })).toBe('');
  });

  it('finds the usual range, indexes near their highs, movers', () => {
    const r = usualRange(Array.from({ length: 101 }, (_, i) => i))!;
    expect(r.low).toBeCloseTo(10);
    expect(r.high).toBeCloseTo(90);
    expect(usualRange([1, 2])).toBeNull();
    expect(nearHighs([{ kind: 'shares', moves: mv({ fromHigh: -0.01 }) }, { kind: 'shares', moves: mv({ fromHigh: -0.2 }) }, { kind: 'rates', moves: mv({}) }])).toEqual({ near: 1, count: 2 });
    const m = movers([{ n: 'a', move: 0.03 }, { n: 'b', move: -0.02 }, { n: 'c', move: 0.01 }, { n: 'd', move: null }], 1);
    expect(m.up.map((x) => x.n)).toEqual(['a']);
    expect(m.down.map((x) => x.n)).toEqual(['b']);
  });

  it('works out the currency effect on overseas holdings', () => {
    expect(exposureCurrency({ currency: 'USD', assetClass: '' })).toBe('USD');
    expect(exposureCurrency({ currency: 'Global mix, unhedged', assetClass: '' })).toBe('USD');
    expect(exposureCurrency({ currency: 'NZD', assetClass: '' })).toBe('NZD');
    const e = currencyEffect([
      { currency: 'USD', assetClass: '', value: 1100 }, { currency: 'NZD', assetClass: '', value: 5000 }, { currency: 'AUD', assetClass: '', value: 500 },
    ], { USD: 0.1, AUD: null });
    expect(e.rows).toHaveLength(1);
    expect(e.total).toBeCloseTo(-100); // 1100 / 1.1 − 1100
    expect(e.exposed).toBe(1100);
  });

  it('reads key dates, the OCR and chart periods', () => {
    const ds = readMarketDates('2027-02-18 RBNZ OCR decision; bad; 2026-12-10 Fed rate decision');
    expect(ds.map((d) => d.date)).toEqual(['2026-12-10', '2027-02-18']);
    expect(upcomingDates(ds, '2026-11-28', 30).map((d) => d.title)).toEqual(['Fed rate decision']);
    expect(readOcr({ ocr: '2.25%', ocr_next: '2027-02-18' })).toEqual({ rate: 2.25, next: '2027-02-18' });
    expect(readOcr({})).toEqual({ rate: null, next: '' });
    expect(periodStart('ytd', '2026-11-27')).toBe('2025-12-31');
    expect(periodStart('1m', '2026-11-27')).toBe('2026-10-28');
  });
});

describe('your move split into share prices and currency', () => {
  const h = (name: string, assetClass: string, currency: string, value: number, region = '') => ({ name, assetClass, currency, value, region });
  it('picks a price for each holding', () => {
    expect(proxySymbol(h('Sample Health (SMH) – ordinary shares', 'NZ shares', 'NZD', 1))).toBe('SMH.NZ');
    expect(proxySymbol(h('Sample Rockets (SRKT)', 'US shares', 'USD', 1))).toBe('SRKT');
    expect(proxySymbol(h('World index fund', 'Global shares', 'Global mix, unhedged', 1))).toBe('URTH');
    expect(proxySymbol(h('US index fund', 'US shares', 'USD', 1))).toBe('^GSPC');
    expect(proxySymbol(h('Home market fund', 'NZ shares', 'NZD', 1))).toBe('^NZ50');
    expect(proxySymbol(h('Term deposit', 'Cash / term deposit', 'NZD', 1))).toBe('');
  });
  it('adds share price and currency effects', () => {
    const s = moveSplit([
      h('World index fund', 'Global shares', 'Global mix, unhedged', 1000),
      h('Hedged world', 'Global shares', 'NZD', 1000),
      h('Home market fund', 'NZ shares', 'NZD', 500),
      h('Term deposit', 'Cash / term deposit', 'NZD', 2000),
    ], { URTH: 0.02, '^NZ50': -0.01 }, { USD: 0.01 });
    expect(s.shares).toBeCloseTo(2000 * 0.02 - 5);
    expect(s.currency).toBeCloseTo(1000 * (1 / 1.01 - 1));
    expect(s.covered).toBe(2500);
    expect(s.left).toBe(2000);
    expect(s.rows[0]).toMatchObject({ symbol: 'URTH', value: 2000 });
  });
});

describe('headlines behind the moves', () => {
  it('builds searches and picks the newest useful headline', () => {
    expect(moveQuery('Utilities', 'day', 'sector')).toBe('Utilities stocks when:2d');
    expect(moveQuery('Sample Health', 'week', 'company')).toBe('"Sample Health" shares when:7d');
    const rows = [{ k: 'a', move: 0.03 }, { k: 'b', move: 0.01 }, { k: 'c', move: 0.02 }, { k: 'd', move: -0.04 }, { k: 'e', move: null }];
    expect(biggestMoves(rows, 2).map((r) => r.k)).toEqual(['a', 'c', 'd']);
    const items = [
      { title: 'Old story', date: '2026-11-01' },
      { title: 'SMH stock price today', date: '2026-11-27' },
      { title: 'Power prices lift utilities', date: '2026-11-26' },
      { title: 'Rates fall', date: '2026-11-25' },
    ];
    expect(pickHeadline(items, '2026-11-28', 3)?.title).toBe('Power prices lift utilities');
    expect(pickHeadline(items.slice(0, 1), '2026-11-28', 3)).toBeNull();
  });
});
