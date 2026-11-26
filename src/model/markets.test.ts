import { describe, expect, it } from 'vitest';
import { DEFAULT_MARKETS, bigMoves, closeOn, moveAlertLimit, marketMoves, readMarkets, rebaseTogether } from './markets';
import type { PriceHistory } from './price';

const hist = (pairs: [string, number][]): PriceHistory => ({ symbol: 'X', currency: '', dates: pairs.map((p) => p[0]), closes: pairs.map((p) => p[1]) });

describe('market update', () => {
  it('reads the market list from the setting, with sensible defaults', () => {
    expect(readMarkets(undefined)).toEqual(readMarkets(DEFAULT_MARKETS));
    expect(readMarkets('').map((m) => m.symbol)).toEqual(['^NZ50', '^AXJO', '^GSPC', '^IXIC', '^DJI', 'URTH', '^FTSE', '^STOXX50E', '^GDAXI', '^N225', '^HSI', 'EEM', 'NZDUSD=X', 'NZDAUD=X', '^TNX', 'GC=F', 'CL=F', '^VIX']);
    expect(readMarkets('').find((m) => m.symbol === 'GC=F')?.noChart).toBe(true);
    expect(readMarkets('Japan (^n225), ^ftse, NZD/AUD (NZDAUD=X), bad (a b), ^FTSE')).toEqual([
      { label: 'Japan', symbol: '^N225', fx: false, rate: false, noChart: false },
      { label: '^ftse', symbol: '^FTSE', fx: false, rate: false, noChart: false },
      { label: 'NZD/AUD', symbol: 'NZDAUD=X', fx: true, rate: false, noChart: true },
    ]);
    expect(readMarkets('none')).toEqual([]);
    expect(readMarkets('US 10y (^tnx)')[0].rate).toBe(true);
  });
  it('finds the close on or before a date', () => {
    const h = hist([['2026-01-05', 10], ['2026-01-07', 12]]);
    expect(closeOn(h, '2026-01-04')).toBeNull();
    expect(closeOn(h, '2026-01-06')).toBe(10);
    expect(closeOn(h, '2026-02-01')).toBe(12);
  });
  it('works out day, week, month, year-to-date and one-year moves', () => {
    const m = marketMoves(hist([
      ['2025-11-27', 80], ['2025-12-31', 90], ['2026-10-26', 95], ['2026-11-18', 96], ['2026-11-24', 98], ['2026-11-25', 100],
    ]))!;
    expect(m.last).toBe(100);
    expect(m.day).toBeCloseTo(100 / 98 - 1);
    expect(m.week).toBeCloseTo(100 / 96 - 1);
    expect(m.month).toBeCloseTo(100 / 95 - 1);
    expect(m.ytd).toBeCloseTo(100 / 90 - 1);
    expect(m.year).toBeCloseTo(0.25);
    expect(m.fromHigh).toBe(0);
    const short = marketMoves(hist([['2026-11-20', 10], ['2026-11-25', 9]]))!;
    expect(short.year).toBeNull();
    expect(short.month).toBeNull();
    expect(short.fromHigh).toBeCloseTo(-0.1);
    expect(marketMoves(hist([['2026-11-25', 1]]))).toBeNull();
    const r = marketMoves(hist([['2026-11-24', 4.1], ['2026-11-25', 4.3]]), true)!;
    expect(r.day).toBeCloseTo(0.002);
  });
  it('rebases several markets to 100 from the first shared date', () => {
    const r = rebaseTogether([
      { key: 'a', h: hist([['2026-01-01', 10], ['2026-01-02', 20], ['2026-01-03', 30]]) },
      { key: 'b', h: hist([['2026-01-02', 5], ['2026-01-04', 10]]) },
    ]);
    expect(r.dates).toEqual(['2026-01-02', '2026-01-03', '2026-01-04']);
    expect(r.lines[0].values).toEqual([100, 150, 150]);
    expect(r.lines[1].values).toEqual([100, 100, 200]);
  });
  it('picks the big weekly movers for Home', () => {
    const r = bigMoves([{ name: 'A', week: 0.05 }, { name: 'B', week: -0.2 }, { name: 'C', week: 0.12 }, { name: 'D', week: null }], 0.1);
    expect(r.map((x) => x.name)).toEqual(['B', 'C']);
    expect(bigMoves([{ name: 'A', week: 0.5 }], 0)).toEqual([]);
    expect(moveAlertLimit(undefined)).toBe(0.1);
    expect(moveAlertLimit('15%')).toBeCloseTo(0.15);
    expect(moveAlertLimit('8')).toBeCloseTo(0.08);
    expect(moveAlertLimit('0.2')).toBeCloseTo(0.2);
    expect(moveAlertLimit('off')).toBe(0);
  });
});
