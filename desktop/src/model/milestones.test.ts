import { describe, expect, it } from 'vitest';
import type { Plan, PlanYear } from '../../../src/model/future';
import { loadedBook, sheetCopy, TODAY } from '../sample/loaded';
import { readBook, writeBook } from './book';
import { mergeGoogle } from './googleSync';
import { milestonesOf, monthsToPay, paidOff, setLoanEnd } from './milestones';

const book = loadedBook();
const loan = book.holdings.find((h) => h.name === 'House loan')!;

describe('when a loan is paid off', () => {
  it('works out how many months are left', () => {
    expect(monthsToPay(1200, 100, 0)).toBe(12);
    // 100,000 at half a percent a month with 1,000 in all: 139 months.
    expect(monthsToPay(100000, 500, 500)).toBe(139);
    expect(monthsToPay(1000, 0, 10)).toBeNull();
    expect(monthsToPay(1000, -5, 10)).toBeNull();
  });

  it('goes on like the forecasts, and by the year that you typed when there is one', () => {
    const [goesOn] = paidOff(book);
    expect(goesOn).toMatchObject({ key: loan.key, name: 'House loan', isAbout: true });
    expect(Number(goesOn.when.slice(0, 4))).toBeGreaterThan(2030);
    const typed = setLoanEnd(book, loan.key, '2041');
    expect(paidOff(typed)).toEqual([{ key: loan.key, name: 'House loan', when: '2041', isTyped: true }]);
    expect(setLoanEnd(typed, loan.key, null)).toEqual(book);
  });

  it('keeps that year in the master file, also when a fresh copy comes in', () => {
    const typed = setLoanEnd(book, loan.key, '2041');
    const read = readBook(writeBook(typed));
    expect(read.loanEnds).toEqual({ [loan.key]: '2041' });
    expect(mergeGoogle(read, sheetCopy(), 'copy.xlsx', TODAY).book.loanEnds).toEqual({ [loan.key]: '2041' });
    expect(writeBook(book)).not.toContain('"loanEnds"');
  });
});

describe('the ages that matter', () => {
  const ages = Array.from({ length: 31 }, (_, i) => 50 + i);
  const year = (age: number, y: Partial<PlanYear>): PlanYear => ({ age, year: 2026 + age - 50, income: 0, pension: 0, expenses: 0, inheritance: 0, other: 0, added: 0, balance: 0, parts: {} as PlanYear['parts'], ...y });
  const plan = { start: 0, years: ages.map((a) => year(a, { income: a < 58 ? 100 : a < 63 ? 40 : 0, pension: a >= 65 ? 20 : 0, inheritance: a === 60 ? 500 : 0 })) } as Plan;
  const given = { ages, worth: ages.map((a) => (a < 78 ? 10 : -1)), thisYear: 2026, plan, loans: [{ key: 'l', name: 'House loan', when: '2038-04', isAbout: true as const }, { key: 'm', name: 'Old loan', when: '2099' }] };
  const shown = (g: Parameters<typeof milestonesOf>[0]) => milestonesOf(g).map((m) => [m.age, m.name]);

  it('puts them in order, and leaves out what the plan doesn’t reach', () => {
    expect(shown(given).slice(0, 5)).toEqual([[58, 'You work less'], [60, 'An inheritance'], [62, 'House loan is paid off'], [63, 'You stop working'], [65, 'The pension starts']]);
    expect(milestonesOf(given).at(-1)).toMatchObject({ name: 'The money runs out', isBad: true });
    expect(milestonesOf(given).find((m) => m.loan === 'l')).toMatchObject({ isAbout: true });
  });

  it('goes by the plan’s own years, and by a cell for when you stop if the plan has no income', () => {
    expect(shown({ ...given, plan: null, worth: ages.map(() => 1), years: ages.map((_, i) => 2030 + i), stopAt: 61 })).toEqual([[58, 'House loan is paid off'], [61, 'You stop working']]);
  });
});
