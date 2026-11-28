import { describe, expect, it } from 'vitest';
import type { CompanyFigure } from './companyFigures';
import { mergeAnalysts, readYahooAnalysts, sheetAnalysts } from './analysts';

const fig = (metric: string, group: string, value: number, period = '2026-11', unit = 'NZD'): CompanyFigure =>
  ({ company: 'Sample Health', ticker: 'SMH', period, metric, group, value, unit, date: '' } as CompanyFigure);

describe('analysts', () => {
  it('reads Yahoo quoteSummary targets, ratings and earnings surprises', () => {
    const a = readYahooAnalysts({ quoteSummary: { result: [{
      financialData: { targetLowPrice: { raw: 24 }, targetMeanPrice: { raw: 31 }, targetHighPrice: { raw: 36 }, numberOfAnalystOpinions: { raw: 8 }, recommendationMean: { raw: 2.4 }, recommendationKey: 'buy', financialCurrency: 'NZD' },
      recommendationTrend: { trend: [{ period: '0m', strongBuy: 1, buy: 3, hold: 3, sell: 1, strongSell: 0 }, { period: '-1m', buy: 9 }] },
      earningsHistory: { history: [{ quarter: { fmt: '2026-03-31' }, epsActual: { raw: 0.22 }, epsEstimate: { raw: 0.2 } }, { quarter: { fmt: '2026-09-30' }, epsActual: { raw: 0.18 }, epsEstimate: { raw: 0 } }] },
    }] } })!;
    expect(a).toMatchObject({ low: 24, mean: 31, high: 36, count: 8, currency: 'NZD', ratingKey: 'buy', trend: { buy: 4, hold: 3, sell: 1 } });
    expect(a.beats).toHaveLength(1);
    expect(a.beats[0].surprise).toBeCloseTo(0.1);
    expect(readYahooAnalysts({ quoteSummary: { result: [] } })).toBeNull();
    expect(readYahooAnalysts({ quoteSummary: { result: [{ financialData: {} }] } })).toBeNull();
  });
  it('reads Price target and EPS forecast rows from Company figures', () => {
    const a = sheetAnalysts([
      fig('Price target', 'Low', 20, '2026-05'), fig('Price target', 'Average', 25, '2026-05'),
      fig('Price target', 'Low', 26), fig('Price target', 'Average', 30), fig('Price target', 'High', 34), fig('Price target', 'Analysts', 5),
      fig('EPS forecast', '', 0.5, 'FY2025'), fig('EPS', '', 0.45, 'HY2026'), fig('EPS forecast', '', 0.4, 'HY2026'),
    ], [{ period: 'FY2025', value: 0.55 }])!;
    expect(a).toMatchObject({ low: 26, mean: 30, high: 34, count: 5, source: 'Company figures' });
    expect(a.beats.map((b) => b.period)).toEqual(['FY2025', 'HY2026']);
    expect(a.beats[0].surprise).toBeCloseTo(0.1);
    expect(sheetAnalysts([fig('Employees', '', 10)])).toBeNull();
  });
  it('prefers Yahoo and fills gaps from the sheet', () => {
    const s = sheetAnalysts([fig('Price target', 'Average', 30), fig('EPS forecast', '', 0.5, 'FY2025')], [{ period: 'FY2025', value: 0.55 }]);
    const y = { low: null, mean: null, high: null, count: null, currency: '', rating: 2, ratingKey: 'buy', trend: { buy: 1, hold: 0, sell: 0 }, beats: [], source: 'Yahoo Finance' as const };
    const m = mergeAnalysts(y, s)!;
    expect(m.mean).toBe(30);
    expect(m.beats).toHaveLength(1);
    expect(m.ratingKey).toBe('buy');
    expect(mergeAnalysts(null, s)).toBe(s);
  });
});
