import { describe, expect, it } from 'vitest';
import { companyFiguresTab } from '../sample/sampleSheet';
import { changeFrom, figureTables, figuresFor, margins, periodOrder, readCompanyFigures } from './companyFigures';
import { noteEvents, noteSections, readCompanyNotes } from './events';
import { companyNotesTab } from '../sample/sampleSheet';
import type { Financials } from './company';

describe('company figures', () => {
  const rows = readCompanyFigures(companyFiguresTab());

  it('reads the tab and matches a company by ticker or name', () => {
    expect(rows.length).toBe(16);
    expect(figuresFor(rows, 'Robot maker H', '')).toHaveLength(15);
    expect(figuresFor(rows, 'Someone else', 'RBTH.NZ')).toHaveLength(15);
    expect(figuresFor(rows, 'Someone else', 'XYZ')).toHaveLength(0);
  });

  it('skips rows without a number and finds columns by name', () => {
    const r = readCompanyFigures([['Value', 'Metric', 'Company'], ['1,200', 'Employees', 'A'], ['n/a', 'Employees', 'B']]);
    expect(r).toEqual([expect.objectContaining({ company: 'A', metric: 'Employees', value: 1200, group: '' })]);
  });

  it('orders periods, putting a half year before its full year', () => {
    const ps = ['FY2025', 'HY2026', 'FY2024', 'FY2026', 'Q2 2026'].sort((a, b) => periodOrder(a) - periodOrder(b));
    expect(ps).toEqual(['FY2024', 'FY2025', 'HY2026', 'Q2 2026', 'FY2026']);
  });

  it('turns single figures into series and grouped ones into splits', () => {
    const { series, splits } = figureTables(rows);
    const staff = series.find((s) => s.metric === 'Employees')!;
    expect(staff.points.map((p) => p.value)).toEqual([1850, 2010, 1980, 2240]);
    expect(series.find((s) => s.metric === 'Order backlog')!.points).toHaveLength(1);
    const mk = splits.find((s) => s.metric === 'Revenue by market')!;
    expect(mk.periods.map((p) => p.period)).toEqual(['FY2024', 'FY2025']);
    expect(mk.periods[1].total).toBe(995);
    expect(mk.groups[0]).toBe('North America');
    expect(mk.groups[2]).toBe('Asia Pacific');
  });

  it('works out the change from the period before', () => {
    expect(changeFrom(110, 100)).toBeCloseTo(0.1);
    expect(changeFrom(-50, -100)).toBeCloseTo(0.5);
    expect(changeFrom(5, 0)).toBeNull();
    expect(changeFrom(5, undefined)).toBeNull();
  });
});

describe('margins', () => {
  it('works out margins, cost shares, stock days and share count change', () => {
    const f: Financials = { currency: 'USD', years: [
      { year: 2024, revenue: 1000, grossProfit: 400, costOfRevenue: 600, operatingIncome: 150, netIncome: 100, shares: 100, inventory: 120 },
      { year: 2025, revenue: 1200, grossProfit: 540, costOfRevenue: 660, operatingIncome: 240, netIncome: 180, freeCashFlow: 120, rnd: 120, sbc: 36, shares: 98, inventory: 110 },
    ] };
    const [a, b] = margins(f);
    expect(a.gross).toBeCloseTo(0.4);
    expect(a.sharesChange).toBeNull();
    expect(b.gross).toBeCloseTo(0.45);
    expect(b.operating).toBeCloseTo(0.2);
    expect(b.costOfSales).toBeCloseTo(0.55);
    expect(b.rnd).toBeCloseTo(0.1);
    expect(b.sbc).toBeCloseTo(0.03);
    expect(b.fcf).toBeCloseTo(0.1);
    expect(b.stockDays).toBeCloseTo((110 / 660) * 365);
    expect(b.sharesChange).toBeCloseTo(-0.02);
  });
});

describe('management changes in the notes', () => {
  const notes = readCompanyNotes([...companyNotesTab(), ['Robot maker H', 'RBTH', '2025-06-03', 'People', 'New chief financial officer', 'Joined from a rival.', 'https://example.com/cfo', 'FY2025', 'Me']]);
  it('get their own section and a chart marker', () => {
    const fy25 = noteSections(notes).find((p) => p.period === 'FY2025')!;
    expect(fy25.sections.find((s) => s.key === 'people')!.notes[0].title).toBe('New chief financial officer');
    expect(noteEvents(notes).some((e) => e.title === 'New chief financial officer')).toBe(true);
  });
});
