import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { sampleConfig, taxTab } from '../sample/sampleSheet';
import { findColumn, groupTotals, readTax, taxChecklist, taxYearOf } from './tax';

const cfg = parseConfig(sampleConfig());

describe('tax', () => {
  it('finds columns by header, nth header or letter', () => {
    const head = ['Year', 'Name', 'Total', 'Total'];
    expect(findColumn(head, 'total')).toBe(2);
    expect(findColumn(head, 'Total#2')).toBe(3);
    expect(findColumn(head, 'F')).toBe(5);
    expect(findColumn(head, 'Nope')).toBe(-1);
  });

  it('reads items by tax year, grouping by the kind or the first filled amount', () => {
    const years = readTax(taxTab(), cfg);
    expect(years.map((y) => y.year)).toEqual([2025, 2026, 2027]);
    const y = years.find((x) => x.year === 2026)!;
    expect(y.items).toHaveLength(6);
    const fund = y.items.find((i) => i.name === 'Fund A')!;
    expect(fund).toMatchObject({ group: 'PIE', amount: 1900, tax: 530, filled: true });
    expect(y.items.find((i) => i.name === 'Company Y')!.group).toBe('Overseas');
    expect(y.items.find((i) => i.name === 'Bank A')!.document).toBe(true);
    expect(y.summary?.map((s) => s.label)).toEqual(['Total income', 'PAYE', 'Tax credits', 'Tax to pay (refund if negative)']);
    expect(y.summary?.[3].value).toBe(48);
  });

  it('names a tax year by the year it ends', () => {
    expect(taxYearOf(new Date(2026, 2, 31))).toBe(2026);
    expect(taxYearOf(new Date(2026, 3, 1))).toBe(2027);
  });

  it('lists what came in last year against this year', () => {
    const c = taxChecklist(readTax(taxTab(), cfg), 2027);
    const x = c.items.find((i) => i.name === 'Company X')!;
    expect(x).toMatchObject({ expected: 2, have: 1, started: true, months: [7, 12] });
    expect(c.items.find((i) => i.name === 'Fund A')).toMatchObject({ have: 0, months: [] });
    expect(c.extra.map((i) => i.name)).toEqual(['Bank B']);
    expect(c.done).toBe(0);
    expect(c.total).toBe(5);
    // Outstanding items sort by the month they usually arrive; yearly statements last.
    expect(c.items.map((i) => i.name)).toEqual(['Company X', 'Company Y', 'Charity', 'Bank A', 'Fund A']);
  });

  it('totals each group per year', () => {
    const t = groupTotals(readTax(taxTab(), cfg)).find((x) => x.year === 2026)!;
    expect(t.groups.Dividends).toEqual({ amount: 590, tax: 165 });
  });
});
