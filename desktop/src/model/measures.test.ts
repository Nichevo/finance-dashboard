import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { emptyBook, type Book } from './book';
import { monthRange } from './dates';
import { figuresOf } from './figures';
import { measureAt, measureName, measuresOf, withMeasures, type Measure } from './measures';
import { incomeTotal, spendingTotal } from './planColumns';
import type { TableRow } from './planTable';
import { shape } from './shape';

const book = loadedBook();
const f = figuresOf(book);
const income = incomeTotal(book.plan)!.key;
const at = (m: Measure, row: TableRow, b: Book = book) => measureAt(b, f, row, m, income);
const month = (when: string): TableRow => ({ is: 'month', when, ahead: when > f.over });
const SPENT: Measure = { of: '= all spending', as: 'share', months: 6 };

describe('percentages and averages', () => {
  it('are about spending and what is put away, until you choose others', () => {
    expect([incomeTotal(book.plan)!.name, spendingTotal(book.plan)!.name]).toEqual(['All income', 'All spending']);
    expect(measuresOf(book)).toEqual([{ ...SPENT, months: 1 }, SPENT, { of: '= savings', as: 'share', months: 1 }, { of: '= savings', as: 'share', months: 6 }, { of: '= all spending', as: 'average', months: 12 }]);
    // A total for what is put away goes before the groups that it adds up.
    const invested = { ...book, plan: [...book.plan, { key: '= invested', name: 'Invested', income: false, holds: 'total' as const, adds: ['index fund'] }] };
    expect(measuresOf(invested).map((m) => m.of)).toEqual(['= all spending', '= all spending', '= invested', '= invested', '= all spending']);
    expect(measuresOf(emptyBook())).toEqual([]);
  });

  it('go over the months up to the one that they stand beside', () => {
    const months = monthRange('2026-09', '2027-02');
    expect(at(SPENT, month('2027-02'))).toBeCloseTo(f.sum(months, '= all spending') / f.sum(months, '= all income'), 9);
    expect(at({ of: 'fuel', as: 'average', months: 2 }, month('2027-02'))).toBeCloseTo((f.at('2027-01', 'fuel')! + f.at('2027-02', 'fuel')!) / 2, 9);
  });

  it('are empty while there are too few months, or no income', () => {
    expect([at(SPENT, month('2026-02')), at(SPENT, month('2026-03'))]).toEqual([undefined, expect.any(Number)]);
    expect(measureAt(book, f, month('2027-02'), SPENT, undefined)).toBeUndefined();
    expect(measureAt(book, f, month('2027-02'), SPENT, 'gym')).toBeUndefined();
  });

  it('go over the year in the row of a year, and over what is budgeted in that of a budget', () => {
    const year = monthRange('2027-01', '2027-12');
    expect(at(SPENT, { is: 'year', when: '2027' })).toBeCloseTo(f.sum(year, '= all spending') / f.sum(year, '= all income'), 9);
    expect(at({ of: 'salary', as: 'share', months: 1 }, { is: 'budget', when: '2027' })).toBe(1);
    expect(at({ of: 'groceries', as: 'average', months: 6 }, { is: 'budget', when: '2027' })).toBe(600);
    expect([at(SPENT, { is: 'budget', when: '2028' }), at(SPENT, { is: 'left', when: '2027' }), at(SPENT, { is: 'now', when: '2026-12' })]).toEqual([undefined, undefined, undefined]);
  });

  it('are remembered only when they aren’t the usual ones', () => {
    const mine = withMeasures(book, [SPENT]);
    expect(mine.measures).toEqual([SPENT]);
    expect(withMeasures(mine, [SPENT])).toBe(mine);
    expect(withMeasures(mine, measuresOf(book))).toEqual(book);
    expect(withMeasures(book, measuresOf(book))).toBe(book);
    expect(measuresOf(withMeasures(book, []))).toEqual([]);
    // One about something that is gone is left out.
    expect(measuresOf(shape(withMeasures(book, [SPENT, { of: 'fuel', as: 'share', months: 6 }]), [{ do: 'remove', key: 'fuel' }]))).toEqual([SPENT]);
  });

  it('have a name that says what they are', () => {
    expect([measureName(SPENT, 'All spending'), measureName({ ...SPENT, months: 1 }, 'All spending'), measureName({ of: 'fuel', as: 'average', months: 12 }, 'Fuel')]).toEqual([
      'All spending, % of income, 6 months', 'All spending, % of income, that month', 'Fuel, 12-month average',
    ]);
  });
});
