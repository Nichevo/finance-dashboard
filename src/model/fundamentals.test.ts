import { describe, expect, it } from 'vitest';
import { companyChecks } from './company';
import { readYahooFundamentals, yahooTypes } from './fundamentals';

const series = (type: string, pts: [string, number][], cur = 'NZD') => ({
  meta: { symbol: ['ABC.NZ'], type: [type] },
  [type]: pts.map(([d, v]) => ({ asOfDate: d, periodType: '12M', currencyCode: cur, reportedValue: { raw: v } })),
});

describe('Yahoo yearly figures', () => {
  it('maps the series onto yearly figures, works out dividends per share, and skips gaps', () => {
    const json = { timeseries: { result: [
      series('annualTotalRevenue', [['2023-03-31', 1000], ['2024-03-31', 1200], ['2025-03-31', 1500]]),
      series('annualNetIncomeCommonStockholders', [['2023-03-31', 100], ['2024-03-31', 150], ['2025-03-31', 210]]),
      series('annualOperatingCashFlow', [['2025-03-31', 300]]),
      series('annualCapitalExpenditure', [['2025-03-31', -80]]),
      series('annualCashDividendsPaid', [['2024-03-31', -50], ['2025-03-31', -60]]),
      series('annualDilutedAverageShares', [['2024-03-31', 100], ['2025-03-31', 100]]),
      { meta: { type: ['annualTotalAssets'] }, annualTotalAssets: [null, { asOfDate: '2025-03-31' }] },
      { meta: { type: ['annualDilutedEPS'] } },
    ] } };
    const f = readYahooFundamentals(json);
    expect(f.currency).toBe('NZD');
    expect(f.years.map((y) => y.year)).toEqual([2023, 2024, 2025]);
    expect(f.years[2]).toMatchObject({ revenue: 1500, netIncome: 210, freeCashFlow: 220, dps: 0.6 });
    expect(f.years[2].assets).toBeUndefined();
    expect(companyChecks(f).length).toBeGreaterThan(0);
    expect(readYahooFundamentals({}).years).toEqual([]);
  });
  it('asks for every series it reads', () => {
    expect(yahooTypes()).toContain('annualTotalRevenue');
    expect(yahooTypes()).toContain('annualDilutedAverageShares');
  });
});
