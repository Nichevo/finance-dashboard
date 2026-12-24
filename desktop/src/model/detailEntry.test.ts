import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { misfit, readDetail, writeDetail } from './detailEntry';
import { detailBlocks } from './detailTable';
import { figuresOf } from './figures';
import { namesOf } from './names';

const book = loadedBook();
const f = figuresOf(book);
const names = namesOf(book);
const rate = { year: 'average', sign: '%', digits: 1 } as const;
const units = { year: 'sum', digits: 0 } as const;

describe('typing into a column that says more about another one', () => {
  it('reads a percentage where those go, and numbers and formulas everywhere', () => {
    expect(['3.5', '3.5%', '0.5', ' '].map((t) => readDetail(t, rate, names))).toEqual([0.035, 0.035, 0.005, null]);
    expect(['3.5', '1,234', '', 'some'].map((t) => readDetail(t, units, names))).toEqual([3.5, 1234, null, undefined]);
    for (const how of [rate, units]) expect(readDetail('=[Units]/[Days] last month', how, names)).toBe('[# units]/[# days] last month');
  });

  it('writes it back the way it is typed', () => {
    expect([writeDetail(0.035, rate, names), writeDetail(0.035, units, names), writeDetail(null, rate, names)]).toEqual(['3.5%', '0.035', '']);
    expect(writeDetail('[# units]*2', rate, names)).toBe('=[Units]*2');
    for (const n of [0.0425, -0.01, 0.3]) expect(readDetail(writeDetail(n, rate, names), rate, names)).toBeCloseTo(n, 12);
  });
});

describe('how badly a text fits in a column', () => {
  const columns = detailBlocks(book, { folded: new Set(), hidden: new Map() }).flatMap((b) => b.columns);
  const off = (name: string, text: string, month = '2026-12') => misfit(f, columns.find((c) => c.name === name)!, month, text, names);

  it('is least where the column had something like it', () => {
    expect(off('Price a unit', '0.3012')).toBe(0);
    expect(off('Price a unit', '$0.31')).toBeLessThan(0.05);
    expect(off('Price a unit', '55900')).toBe(3);
    expect(off('Meter', '55900')).toBeLessThan(0.01);
    // The plan's own figure stands among them.
    expect(off('Power', '180')).toBeLessThan(0.1);
  });

  it('is most where words and numbers don’t go together', () => {
    expect([off('Read by', '12.5'), off('Units', 'Us'), off('Read by', 'Us')]).toEqual([10, 10, 0]);
    expect([off('Read by', ''), off('Units', ' ')]).toEqual([0, 0]);
  });

  it('is in between where nothing says much', () => {
    expect([off('Units', '0'), off('Units', '-300'), off('Meter', '55900', '2005-01')]).toEqual([1, 1, 1]);
  });
});
