import { describe, expect, it } from 'vitest';
import { thingsAtHome } from '../sample/atHome';
import type { Book } from './book';
import { figuresOf } from './figures';
import { costColumns, plannedAs, putInPlan } from './planAhead';

const { book } = await thingsAtHome(new Date('2026-12-01T00:00:00Z'));
const f = figuresOf(book);
const columns = costColumns(book, f);
const [oneOff] = columns;
const put = (b: Book, month: string, amount: number, what: string, column = oneOff) => putInPlan(b, figuresOf(b), column, month, amount, what);

describe('the columns that a purchase can go in', () => {
  it('starts with the one for one-off costs, which has notes beside it', () => {
    expect(oneOff).toEqual({ key: '# one-off costs', name: 'One-off costs', notes: '# comment' });
    expect(columns[1]).toMatchObject({ key: 'gifts', notes: '# gift notes' });
    const names = columns.map((c) => c.name);
    expect(names).toContain('House');
    // No income, notes or totals.
    expect(['Salary', 'Comment', 'All spending', 'Left over'].filter((n) => names.includes(n))).toEqual([]);
  });
});

describe('a purchase in the plan', () => {
  it('goes in its month with a note, and counts in the totals', () => {
    const next = put(book, '2027-06', 1249, 'Dishwasher');
    expect([next.entered['2027-06'][oneOff.key], next.words['2027-06'][oneOff.notes!]]).toEqual([1249, 'Dishwasher']);
    expect(plannedAs(next, figuresOf(next), 'dishwasher')).toEqual([{ month: '2027-06', cost: 1249 }]);
    expect(figuresOf(next).at('2027-06', '= left over')! - f.at('2027-06', '= left over')!).toBeCloseTo(-1249, 6);
    expect(Object.keys(next.changed['2027-06']).sort()).toEqual([oneOff.key, oneOff.notes].sort());
  });

  it('comes on top of what is there', () => {
    const next = put(book, '2027-02', 80, 'Toaster');
    expect([next.entered['2027-02'][oneOff.key], next.words['2027-02'][oneOff.notes!]]).toEqual(['1800+80', 'New fridge, Toaster']);
    expect(figuresOf(next).at('2027-02', oneOff.key)).toBe(1880);
    // Also when that is worked out from other months.
    const house = columns.find((c) => c.key === 'house')!;
    const rule = put(put(book, '2027-06', 0, '', house), '2027-06', 500, 'Paint', house);
    expect(figuresOf(rule).at('2027-06', 'house')! - f.at('2027-06', 'house')!).toBeCloseTo(500, 2);
  });

  it('is found by whole words only', () => {
    expect(plannedAs(book, f, 'Heat pump')).toEqual([{ month: '2028-05', cost: 2500 }]);
    expect([plannedAs(book, f, 'pum'), plannedAs(book, f, 'C++ (old'), plannedAs(book, f, ' ')]).toEqual([[], [], []]);
  });
});
