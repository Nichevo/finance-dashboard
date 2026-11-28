import { describe, expect, it } from 'vitest';
import type { PriceHistory } from './price';
import { peMemo, shareAlerts } from './shareAlerts';

/** Daily closes for a year to 2026-11-27 ending at `last`, with a high of 40 in the middle. */
function year(last: number, dividends: { date: string; amount: number }[] = []): PriceHistory {
  const end = Date.UTC(2026, 10, 27), dates: string[] = [], closes: number[] = [];
  for (let d = 364; d >= 0; d--) {
    dates.push(new Date(end - d * 864e5).toISOString().slice(0, 10));
    closes.push(d === 0 ? last : d === 180 ? 40 : 30);
  }
  return { symbol: 'X', currency: 'NZD', dates, closes, dividends };
}

describe('Home share alerts', () => {
  const memo = { eps: 2, low: 14, median: 18, high: 22, currency: 'NZD', asOf: '2026-10-01' };
  it('backs earnings per share out of the P/E band', () => {
    expect(peMemo({ now: 15, low: 10, median: 14, high: 20 }, year(30))).toMatchObject({ eps: 2, low: 10, asOf: '2026-11-27' });
    expect(peMemo(null, year(30))).toBeNull();
  });
  it('flags a P/E below its usual range and a price near the low', () => {
    const a = shareAlerts([{ name: 'Sample Health', held: false, h: year(26), pe: memo }], '2026-11-28');
    expect(a.map((x) => x.kind)).toEqual(['pe-low', 'near-low']); // 26 / 2 = 13, below 14; 26 is the year's low
    expect(a[0].title).toBe('Sample Health P/E 13.0, below its usual range');
  });
  it('orders alerts and keeps ex-dividend and dear P/E to held shares', () => {
    const h = year(29.5, [{ date: '2025-12-04', amount: 0.2 }]);
    const watch = shareAlerts([{ name: 'A', held: false, h, pe: { ...memo, low: 10, high: 12 } }], '2026-11-28');
    expect(watch.map((x) => x.kind)).toEqual(['near-low']);
    const held = shareAlerts([{ name: 'A', held: true, h, pe: { ...memo, low: 10, high: 12 } }], '2026-11-28');
    expect(held.map((x) => x.kind)).toEqual(['near-low', 'ex-div', 'pe-high']);
    expect(held[1].title).toBe('A ex-dividend about 2026-12-03');
  });
  it('ignores old memos and other currencies', () => {
    expect(shareAlerts([{ name: 'A', held: true, h: year(20), pe: { ...memo, asOf: '2025-01-01' } }], '2026-11-28').map((x) => x.kind)).toEqual(['near-low']);
    expect(shareAlerts([{ name: 'A', held: true, h: year(20), pe: { ...memo, currency: 'USD' } }], '2026-11-28').map((x) => x.kind)).toEqual(['near-low']);
  });
});
