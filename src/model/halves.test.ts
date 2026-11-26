import { describe, expect, it } from 'vitest';
import { readYahooHalves, secHalves } from './halves';

const fact = (start: string, end: string, val: number, form = '10-Q', filed = end) => ({ start, end, val, form, filed });

describe('half years', () => {
  it('splits SEC full years into first and second halves', () => {
    const json = { facts: { 'us-gaap': { Revenues: { units: { USD: [
      fact('2024-01-01', '2024-12-31', 100, '10-K'), fact('2024-01-01', '2024-06-30', 40),
      fact('2025-01-01', '2025-12-31', 130, '10-K'), fact('2025-01-01', '2025-06-30', 60),
      fact('2025-04-01', '2025-06-30', 31), // a quarter: ignored
      fact('2026-01-01', '2026-06-30', 70), // this year's first half, full year not out yet
    ] } }, NetIncomeLoss: { units: { USD: [fact('2025-01-01', '2025-12-31', 13, '10-K'), fact('2025-01-01', '2025-06-30', 5)] } } } } };
    const h = secHalves(json);
    expect(h.map((x) => [x.label, x.revenue])).toEqual([['H1 2024', 40], ['H2 2024', 60], ['H1 2025', 60], ['H2 2025', 70], ['H1 2026', 70]]);
    expect(h[3].netIncome).toBe(8);
  });
  it('handles a financial year ending in June', () => {
    const json = { facts: { 'us-gaap': { Revenues: { units: { USD: [fact('2024-07-01', '2025-06-30', 200, '10-K'), fact('2024-07-01', '2024-12-31', 90)] } } } } };
    expect(secHalves(json).map((x) => x.label)).toEqual(['H1 2025', 'H2 2025']);
  });
  it('reads Yahoo six-month periods', () => {
    const pt = (d: string, v: number) => ({ asOfDate: d, periodType: '6M', reportedValue: { raw: v } });
    const json = { timeseries: { result: [
      { meta: { type: ['quarterlyTotalRevenue'] }, quarterlyTotalRevenue: [pt('2025-03-31', 10), pt('2025-09-30', 12), null] },
      { meta: { type: ['quarterlyNetIncome'] }, quarterlyNetIncome: [pt('2025-09-30', 2)] },
    ] } };
    const h = readYahooHalves(json);
    expect(h).toEqual([
      { label: '6 mo to Mar 25', end: '2025-03-31', months: 6, revenue: 10 },
      { label: '6 mo to Sep 25', end: '2025-09-30', months: 6, revenue: 12, netIncome: 2 },
    ]);
  });
});
