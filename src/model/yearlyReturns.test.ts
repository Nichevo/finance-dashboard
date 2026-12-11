import { describe, expect, it } from 'vitest';
import { bands, inNzd, leadCount, nzdPair, quilt, readYearlyTab, yearlyReturns, yearStory } from './yearlyReturns';
import type { YearReturn } from './yearlyReturns';

const yr = (pairs: [number, number][], partialYear?: number): YearReturn[] => pairs.map(([year, ret]) => ({ year, ret, partial: year === partialYear }));

describe('yearlyReturns', () => {
  it('compares year-end closes and marks the running year', () => {
    const h = {
      dates: ['2023-11-01', '2023-12-01', '2024-06-01', '2024-12-01', '2025-12-01', '2026-03-01', '2026-11-01'],
      closes: [90, 100, 105, 110, 99, 120, 108.9],
    };
    expect(yearlyReturns(h, '2026-12-11')).toEqual([
      { year: 2024, ret: 10, partial: false },
      { year: 2025, ret: -10, partial: false },
      { year: 2026, ret: 10, partial: true },
    ]);
  });
  it('skips a year when the year before has no December close or is missing', () => {
    const h = { dates: ['2020-06-01', '2021-12-01', '2023-12-01', '2024-12-01'], closes: [1, 2, 3, 6] };
    expect(yearlyReturns(h, '2025-01-05')).toEqual([{ year: 2024, ret: 100, partial: false }]);
  });
});

describe('currency', () => {
  it('converts to NZD using the NZD exchange rate change', () => {
    // US market +10%, NZD up 10% against USD: about 0% in NZD.
    expect(inNzd(yr([[2024, 10], [2025, 21]]), yr([[2024, 10]]))).toEqual([{ year: 2024, ret: 0, partial: false }]);
    expect(nzdPair('USD')).toBe('NZDUSD=X');
    expect(nzdPair('nzd')).toBe('');
  });
});

describe('bands', () => {
  it('stacks years oldest first, outer bands open-ended', () => {
    const b = bands(yr([[2002, -60], [2001, 12], [2000, 15], [2003, 50], [2004, 0]]));
    expect(b).toHaveLength(10);
    expect(b[0].rows.map((r) => r.year)).toEqual([2002]);
    expect(b[0].label).toBe('under -40%');
    expect(b[9].rows.map((r) => r.year)).toEqual([2003]);
    expect(b[6].rows.map((r) => r.year)).toEqual([2000, 2001]);
    expect(b[5].rows.map((r) => r.year)).toEqual([2004]);
    expect(bands([], 5)).toHaveLength(20);
  });
});

describe('yearStory', () => {
  const rows = yr([[2010, 12], [2011, 15], [2012, -5], [2013, 30], [2014, 11], [2015, 13], [2016, 2], [2017, 18], [2018, -6], [2019, 25], [2020, 16], [2021, 22], [2022, -19], [2023, 24], [2024, 23], [2025, 16], [2026, 14]], 2026);
  it('places the running year among the finished ones', () => {
    const s = yearStory(rows)!;
    expect(s.year).toBe(2026);
    expect(s.n).toBe(16);
    expect(s.inBand).toBe(7);
    expect(s.mostCommon).toBe(true);
    expect(s.streak).toBe(4);
    expect(s.rank).toBe(10);
    expect(s.upShare).toBeCloseTo(13 / 16);
    expect(s.median).toBe(15.5);
    expect(s.lines[0]).toBe('In the most common band (10 to 20%), where 7 of 16 years ended.');
    expect(s.lines[1]).toBe('4th up year in a row.');
  });
  it('says best or worst since', () => {
    const r = yr([[2000, -30], ...Array.from({ length: 12 }, (_, i) => [2001 + i, 5] as [number, number]), [2013, -25]]);
    expect(yearStory(r)!.lines).toContain('Worst year since 2000.');
    expect(yearStory(r, 2013)!.streak).toBe(-1);
    expect(yearStory([])).toBeNull();
  });
});

describe('quilt', () => {
  it('ranks each year best first and counts leaders', () => {
    const q = quilt([{ name: 'A', rows: yr([[2024, 5], [2025, 30]]) }, { name: 'B', rows: yr([[2024, 9], [2025, -2], [2026, 4]], 2026) }], 2);
    expect(q.map((y) => y.year)).toEqual([2025, 2026]);
    expect(q[0].cells.map((c) => c.name)).toEqual(['A', 'B']);
    expect(q[1].cells).toEqual([{ name: 'B', ret: 4, partial: true }]);
    expect(leadCount(q, 'B')).toEqual({ top: 1, years: 2, lastFive: 1 });
  });
});

describe('readYearlyTab', () => {
  it('reads a Year column and one column per series', () => {
    const t = readYearlyTab([['Year', 'NZ cash', 'Fund X'], ['2024', '5.5%', ''], ['2025', '4', '-3.2'], ['2026*', '3', '7'], ['note', '1', '1']]);
    expect(t).toEqual([
      { name: 'NZ cash', rows: [{ year: 2024, ret: 5.5, partial: false }, { year: 2025, ret: 4, partial: false }, { year: 2026, ret: 3, partial: true }] },
      { name: 'Fund X', rows: [{ year: 2025, ret: -3.2, partial: false }, { year: 2026, ret: 7, partial: true }] },
    ]);
    expect(readYearlyTab([['A', 'B']])).toEqual([]);
  });
});
