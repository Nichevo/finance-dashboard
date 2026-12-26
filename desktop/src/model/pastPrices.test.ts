import { describe, expect, it } from 'vitest';
import { fromSerial, toSerial } from './dates';
import { pastTable, weekOf, type Asked } from './pastPrices';
import { rateSymbol, readPrices } from './prices';

/** From Monday 4 January 2027 on. The holiday is a Friday, and the last day a Wednesday. */
const CLOSES = {
  '2027-01-04': 10, '2027-01-05': 11, '2027-01-08': 14, '2027-01-11': 15, '2027-01-14': 18, '2027-01-18': 20, '2027-01-20': 22,
};
const file = (closes: Record<string, unknown>) => JSON.stringify({ app: 'MarketMonitor', saved: '2027-01-20T09:00:00Z', closes });
const now = JSON.stringify({
  app: 'MarketMonitor',
  saved: '2027-01-20T09:00:00Z',
  prices: [{ symbol: 'ZZKL.NZ', currency: 'NZD', closes: { '2027-01-20': 22 } }, { symbol: 'NZDUSD=X', currency: 'USD', closes: {} }],
});
const prices = readPrices(now, file({
  'ZZKL.NZ': { ...CLOSES, '2027-01-20': 21 },
  'NZDUSD=X': { '2027-01-08': 0.5, '2027-01-11': 0.4, '2027-01-12': 0.8, '2027-01-18': 0.5 },
  'NZDAUD=X': { '2027-01-11': 0.8, '2027-01-12': 0.8 },
}))!;

const table = (asked: Asked, from: string, to: string, isWeekly = false) => {
  const block = pastTable(prices, asked, { from: toSerial(from), to: toSerial(to), isWeekly }, rateSymbol);
  if (!block) return undefined;
  expect([block.cols, block.cells[0], block.cells[1]]).toEqual([2, 'Date', 'Close']);
  return Object.fromEntries(Array.from({ length: block.rows - 1 }, (_, i) => [fromSerial(block.cells[2 + i * 2] as number), block.cells[3 + i * 2]]));
};
const SHARE = { symbol: 'ZZKL.NZ' };

describe('prices of earlier days', () => {
  it('are there by day, up to the start of the last one', () => {
    expect(table(SHARE, '2027-01-05', '2027-01-14')).toEqual({ '2027-01-05': 11, '2027-01-08': 14, '2027-01-11': 15 });
    // What MarketMonitor saved last is what counts.
    expect(table(SHARE, '2027-01-15', '2027-01-21')).toEqual({ '2027-01-18': 20, '2027-01-20': 22 });
    expect(table(SHARE, '2027-02-01', '2027-02-10')).toBeUndefined();
    expect(table({ symbol: 'QZZX' }, '2027-01-01', '2027-01-21')).toBeUndefined();
  });

  it('have the time at which the exchange closes', () => {
    const at = pastTable(prices, SHARE, { from: toSerial('2027-01-04'), to: toSerial('2027-01-05'), isWeekly: false }, rateSymbol)!.cells[2] as number;
    expect((at % 1) * 24).toBeCloseTo(16.75, 6);
  });

  it('are there by week, with the last day that had a price', () => {
    // The week of the first day comes along from its start. Those without a Friday count once they are over.
    expect(table(SHARE, '2027-01-07', '2027-01-20', true)).toEqual({ '2027-01-08': 14, '2027-01-14': 18 });
    expect(table(SHARE, '2027-01-07', '2027-01-16', true)).toEqual({ '2027-01-08': 14 });
    expect(table(SHARE, '2027-01-07', '2027-01-17', true)).toEqual({ '2027-01-08': 14, '2027-01-14': 18 });
    expect(table(SHARE, '2027-01-07', '2027-01-24', true)).toEqual({ '2027-01-08': 14, '2027-01-14': 18, '2027-01-20': 22 });
    expect(weekOf(toSerial('2027-01-09'))).toBe(weekOf(toSerial('2027-01-03')));
    expect(weekOf(toSerial('2027-01-10'))).toBe(weekOf(toSerial('2027-01-09')) + 1);
  });

  it('go by the start of the next day for a currency', () => {
    const [toKiwi, both] = [{ from: 'USD', to: 'NZD' }, { from: 'USD', to: 'AUD' }];
    // Nothing is known about the end of the 18th yet.
    expect(table(toKiwi, '2027-01-09', '2027-01-21')).toEqual({ '2027-01-09': 2.5, '2027-01-10': 2.5, '2027-01-11': 1.25, '2027-01-12': 2, '2027-01-13': 2, '2027-01-14': 2, '2027-01-15': 2, '2027-01-16': 2, '2027-01-17': 2 });
    expect(table(both, '2027-01-10', '2027-01-21')).toEqual({ '2027-01-10': 2, '2027-01-11': 1 });
    expect(table(toKiwi, '2027-01-04', '2027-01-21', true)).toEqual({ '2027-01-09': 2.5, '2027-01-16': 2 });
    expect(table({ from: 'EUR', to: 'NZD' }, '2027-01-04', '2027-01-21')).toBeUndefined();
  });
});
