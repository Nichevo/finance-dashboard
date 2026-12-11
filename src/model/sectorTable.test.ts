import { describe, expect, it } from 'vitest';
import { sectorRows, sortRows } from './sectorTable';
import type { PriceHistory } from './price';

const hist = (sym: string, from: number, to: number): PriceHistory => {
  const dates: string[] = [], closes: number[] = [];
  for (let i = 0; i <= 400; i++) { dates.push(new Date(Date.UTC(2025, 10, 1) + i * 864e5).toISOString().slice(0, 10)); closes.push(from + ((to - from) * i) / 400); }
  return { symbol: sym, currency: 'USD', dates, closes };
};

describe('sector table', () => {
  const rows = sectorRows({
    hs: { XLK: hist('XLK', 100, 120), XLE: hist('XLE', 100, 80) }, span: 'day',
    leaders: [{ label: 'Energy', symbol: 'XLE', m3: -0.05, m12: -0.1, trend: 'lagging' }],
    steps: { XLE: 'Out of step with the S&P 500 this month' },
    looks: [{ sector: 'Information technology', count: 3, average: 61, best: { name: 'Example Co', score: 67 } as never }],
    you: { 'Information technology': 0.3 }, world: { 'Information technology': 25, Energy: 5 },
  });
  const it_ = rows.find((r) => r.sector === 'Information technology')!;
  const en = rows.find((r) => r.sector === 'Energy')!;
  it('has one row per sector with its figures', () => {
    expect(rows).toHaveLength(11);
    expect(it_.y1).toBeGreaterThan(0.1);
    expect(it_.m3).toBeGreaterThan(0);
    expect(it_).toMatchObject({ score: 61, scored: 3, best: 'Example Co', you: 0.3 });
    expect(it_.world).toBeCloseTo(25 / 30);
    expect(en).toMatchObject({ trend: 'lagging', vs3: -0.05, step: 'Out of step with the S&P 500 this month', score: null, you: 0 });
    expect(rows.find((r) => r.sector === 'Utilities')!.now).toBeNull();
  });
  it('sorts by any column, missing figures last', () => {
    expect(sortRows(rows, 'y1').slice(0, 2).map((r) => r.sector)).toEqual(['Information technology', 'Energy']);
    expect(sortRows(rows, 'score')[0].sector).toBe('Information technology');
    expect(sortRows(rows, 'mix')[0].sector).toBe('Communication services');
    expect(sortRows(rows, 'name')[0].sector).toBe('Communication services');
  });
});
