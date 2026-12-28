import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import type { Book } from './book';
import { figuresOf } from './figures';
import { furthestOff, pastForecasts } from './pastForecasts';

/** December 2026 is still ahead in this one. */
const start = { ...loadedBook(), forecast: {} };
const f = figuresOf(start);
const at = (m: string, key: string) => f.at(m, key) ?? 0;
/** What the forecasts of these months were, as far off as this. */
const said = (off: Record<string, Record<string, number>>): Book => ({ ...start, forecast: Object.fromEntries(Object.entries(off).map(([m, keys]) => [m, Object.fromEntries(Object.entries(keys).map(([k, n]) => [k, at(m, k) - n]))])) });

describe('how good the forecasts were', () => {
  it('has the months that are over beside what the plan said, and adds up those that have both', () => {
    const p = pastForecasts(said({ '2026-09': { groceries: 40 }, '2026-10': { groceries: -10 }, '2026-12': { groceries: 0 } }), f, 'groceries', '2026')!;
    expect([p.name, p.year, p.months.length, p.isIn]).toEqual(['Groceries', '2026', 12, false]);
    expect(p.said.map(Number.isNaN)).toEqual([true, true, true, true, true, true, true, true, false, false, true, true]);
    expect([p.came[0], p.came[11]]).toEqual([at('2026-01', 'groceries'), NaN]);
    expect([p.all.months, p.all.more]).toEqual([2, 1]);
    expect(p.all.came - p.all.said).toBeCloseTo(30, 6);
  });

  it('adds up the parts of a group, and goes to the category for what only says more about one', () => {
    const p = pastForecasts(said({ '2026-09': { groceries: 40, lunches: 5 } }), f, '= food', '2026')!;
    expect(p.said[8]).toBeCloseTo(at('2026-09', 'groceries') + at('2026-09', 'lunches') - 45, 6);
    expect(pastForecasts(said({ '2026-09': { power: 1 } }), f, '# units', '2026')!.name).toBe('Power');
  });

  it('shows a year that has forecasts when this one doesn’t, and nothing when none was kept', () => {
    const b = said({ '2026-02': { salary: 100 } });
    expect(['2025', '2026', '2027'].map((y) => pastForecasts(b, f, 'salary', y)!.year)).toEqual(['2026', '2026', '2026']);
    expect(pastForecasts(b, f, 'salary', '2026')!.isIn).toBe(true);
    expect(pastForecasts(b, f, 'groceries', '2026')).toBeNull();
    expect(pastForecasts(start, f, 'groceries', '2026')).toBeNull();
  });

  it('knows which categories were furthest off', () => {
    const b = said({ '2026-08': { groceries: 60, fuel: -30, clothes: 5, salary: -200 }, '2026-09': { groceries: 60, gifts: 50 }, '2026-12': { house: 900 } });
    expect(furthestOff(b, f, '2026').map((o) => [o.name, Math.round(o.by), o.isIn])).toEqual([['Salary', -200, true], ['Groceries', 120, false], ['Gifts', 50, false]]);
    expect(furthestOff(b, f, '2025')).toEqual([]);
  });
});
