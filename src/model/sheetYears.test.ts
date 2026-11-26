import { describe, expect, it } from 'vitest';
import type { CompanyFigure } from './companyFigures';
import { mergeSheetYears, readPeriod, sheetHalves, unitScale } from './sheetYears';

const fig = (period: string, metric: string, value: number, unit = 'NZD m', group = ''): CompanyFigure =>
  ({ company: 'Example Co', ticker: 'EXC', period, metric, group, value, unit, date: '', url: '', by: '' });

describe('earlier years from the Company figures tab', () => {
  it('reads units and periods', () => {
    expect(unitScale('NZD m')).toBe(1e6);
    expect(unitScale('USD bn')).toBe(1e9);
    expect(unitScale('cents')).toBe(0.01);
    expect(unitScale('NZD')).toBe(1);
    expect(readPeriod('FY2019')).toEqual({ kind: 'FY', year: 2019 });
    expect(readPeriod('2019')).toEqual({ kind: 'FY', year: 2019 });
    expect(readPeriod('HY2026')).toEqual({ kind: 'H1', year: 2026 });
    expect(readPeriod('1H26')).toEqual({ kind: 'H1', year: 2026 });
    expect(readPeriod('H2 2025')).toEqual({ kind: 'H2', year: 2025 });
    expect(readPeriod('Q3 2025')).toBeNull();
  });
  it('fills years Yahoo lacks and keeps its own figures', () => {
    const fin = { currency: 'NZD', years: [{ year: 2024, revenue: 500e6 }, { year: 2025, revenue: 550e6 }] };
    const out = mergeSheetYears(fin, [fig('FY2020', 'Revenue', 400), fig('FY2020', 'Net profit', 40), fig('FY2025', 'Revenue', 999), fig('FY2020', 'Revenue by market', 1, 'NZD m', 'NZ'), fig('FY2020', 'EPS', 12, 'cents')])!;
    expect(out.years.map((y) => [y.year, y.revenue])).toEqual([[2020, 400e6], [2024, 500e6], [2025, 550e6]]);
    expect(out.years[0].netIncome).toBe(40e6);
    expect(out.years[0].eps).toBeCloseTo(0.12);
    expect(mergeSheetYears(fin, [fig('FY2020', 'Employees', 100, 'people')])).toBe(fin);
    expect(mergeSheetYears(null, [fig('FY2020', 'Revenue', 1, 'AUD m')])!.currency).toBe('AUD');
  });
  it('makes half years, with the second half from the full year when needed', () => {
    const h = sheetHalves([fig('HY2025', 'Revenue', 40), fig('FY2025', 'Revenue', 100), fig('HY2026', 'Revenue', 55), fig('HY2026', 'Net profit', 5)]);
    expect(h).toEqual([
      { label: 'H1 2025', end: '2025-06-30', months: 6, revenue: 40e6 },
      { label: 'H2 2025', end: '2025-12-31', months: 6, revenue: 60e6 },
      { label: 'H1 2026', end: '2026-06-30', months: 6, revenue: 55e6, netIncome: 5e6 },
    ]);
  });
});
