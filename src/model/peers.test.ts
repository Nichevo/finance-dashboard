import { describe, expect, it } from 'vitest';
import type { Financials } from './company';
import type { CompanyNote } from './events';
import { noteSections } from './events';
import { choosePeers, compareRow, measureTable, peersFromNotes, readYahooPeers, splitNameTicker } from './peers';

const note = (kind: string, title: string, detail = ''): CompanyNote => ({ company: 'Robot maker H', ticker: 'RBTH', date: '2025-09-01', kind, title, detail, url: 'https://example.com', period: 'FY2025', by: 'Me' });

describe('peers', () => {
  it('splits a name and ticker', () => {
    expect(splitNameTicker('Example Co (EXC.NZ)')).toEqual({ name: 'Example Co', ticker: 'EXC.NZ' });
    expect(splitNameTicker('ABCD')).toEqual({ name: 'ABCD', ticker: 'ABCD' });
    expect(splitNameTicker('Some Private Ltd')).toEqual({ name: 'Some Private Ltd', ticker: '' });
  });

  it('reads Peer rows and keeps them out of the notes sections', () => {
    const notes = [note('Summary', 'A year'), note('Peer', 'Robot maker K (RBTK)', 'Same warehouse market'), note('Competitor', 'Arm maker L (ARML)')];
    expect(peersFromNotes(notes).map((p) => p.ticker)).toEqual(['RBTK', 'ARML']);
    expect(peersFromNotes(notes)[0].why).toBe('Same warehouse market');
    expect(noteSections(notes)[0].sections.flatMap((s) => s.notes)).toHaveLength(1);
  });

  it('reads Yahoo similar tickers and puts your own peers first', () => {
    const y = readYahooPeers({ finance: { result: [{ symbol: 'RBTH', recommendedSymbols: [{ symbol: 'rbtk' }, { symbol: 'ZZZ' }, { symbol: 'RBTH' }] }] } });
    expect(y).toEqual(['RBTK', 'ZZZ', 'RBTH']);
    const mine = peersFromNotes([note('Peer', 'Robot maker K (RBTK)')]);
    expect(choosePeers(mine, y, 'RBTH').map((p) => [p.ticker, p.from])).toEqual([['RBTK', 'notes'], ['ZZZ', 'yahoo']]);
    expect(readYahooPeers(null)).toEqual([]);
  });
});

describe('comparison', () => {
  const f: Financials = { currency: 'USD', years: [
    { year: 2021, revenue: 100, operatingIncome: 10, netIncome: 8, eps: 1 },
    { year: 2022, revenue: 110, operatingIncome: 12, netIncome: 9, eps: 1.1 },
    { year: 2023, revenue: 121, operatingIncome: 15, netIncome: 10, eps: 1.2 },
    { year: 2024, revenue: 133.1, grossProfit: 66.55, operatingIncome: 20, netIncome: 12, freeCashFlow: 13.31, eps: 1.5 },
  ] };

  it('works out the changes over the span', () => {
    const r = compareRow('A', 'AAA', f, 3);
    expect(r.year).toBe(2024);
    expect(r.fromYear).toBe(2021);
    expect(r.revenueChange).toBeCloseTo(0.331);
    expect(r.revenueYearly).toBeCloseTo(0.1);
    expect(r.operatingMarginChange).toBeCloseTo(20 / 133.1 - 0.1);
    expect(r.netIncomeChange).toBeCloseTo(0.5);
    expect(r.epsChange).toBeCloseTo(0.5);
    expect(r.grossMargin).toBeCloseTo(0.5);
    expect(r.fcfMargin).toBeCloseTo(0.1);
  });

  it('uses the earliest year when there are fewer years, and copes with none', () => {
    expect(compareRow('A', 'AAA', f, 5).fromYear).toBe(2021);
    expect(compareRow('B', 'BBB', null).year).toBeNull();
  });

  it('lays out one measure year by year', () => {
    const t = measureTable([{ name: 'A', fin: f }, { name: 'B', fin: null }], 'operatingMargin', 2);
    expect(t.years).toEqual([2022, 2023, 2024]);
    expect(t.rows[0].values[0]).toBeCloseTo(12 / 110);
    expect(t.rows[0].change).toBeCloseTo(20 / 133.1 - 12 / 110);
    expect(t.rows[1].values).toEqual([null, null, null]);
    expect(measureTable([{ name: 'A', fin: f }], 'revenue', 2).rows[0].change).toBeCloseTo(133.1 / 110 - 1);
  });
});
