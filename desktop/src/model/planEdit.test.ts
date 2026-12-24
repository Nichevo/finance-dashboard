import { describe, expect, it } from 'vitest';
import { loadedBook, sheetCopy } from '../sample/loaded';
import type { Book } from './book';
import { budgetAt, figuresOf } from './figures';
import { mergeGoogle } from './googleSync';
import { canEnter, enter, forYear, spread } from './planEdit';

const book = loadedBook();
const f = figuresOf(book);
const column = (key: string) => book.plan.find((c) => c.key === key)!;
const again = (b: Book, copy = sheetCopy()) => mergeGoogle(b, copy, 'later.xlsx', '2026-12-02T09:00:00Z');

describe('typing into the planning table', () => {
  it('changes a month ahead, and everything that looks back at it', () => {
    const b = enter(book, [{ when: '2027-01', key: 'loan', entry: 900 }]);
    const g = figuresOf(b);
    expect([g.at('2026-12', 'loan'), g.at('2027-01', 'loan'), g.at('2028-12', 'loan')]).toEqual([f.at('2026-12', 'loan'), 900, 900]);
    expect(g.at('2027-01', '= left over')).toBeCloseTo(f.at('2027-01', '= left over')! - 900 + f.at('2027-01', 'loan')!, 6);
    expect(b.changed).toEqual({ '2027-01': { loan: { was: 'last month' } } });
  });

  it('forgets a change that is taken back, and does nothing when nothing changes', () => {
    const b = enter(book, [{ when: '2027-01', key: 'loan', entry: 900 }]);
    expect(enter(b, [{ when: '2027-01', key: 'loan', entry: 'last month' }]).changed).toEqual({});
    expect(enter(book, [{ when: '2027-01', key: 'loan', entry: 'Last month' }])).toBe(book);
  });

  it('empties a cell', () => {
    const b = enter(book, [{ when: '2027-02', key: '# one-off costs', entry: null }, { when: '2027-02', key: '# comment', entry: null }]);
    expect([figuresOf(b).at('2027-02', '# one-off costs'), b.words['2027-02']]).toEqual([undefined, undefined]);
    expect(b.changed['2027-02']).toEqual({ '# one-off costs': { was: 1800 }, '# comment': { was: 'New fridge' } });
  });

  it('keeps the figure for a month that is over, and not the rule', () => {
    const b = enter(book, [{ when: '2026-05', key: 'power', entry: '=last month*1.1'.slice(1) }, { when: '2026-06', key: 'fuel', entry: 'average 3' }]);
    expect(b.typed['2026-05'].power).toBeCloseTo(f.at('2026-04', 'power')! * 1.1, 2);
    expect(b.typed['2026-06'].fuel).toBeCloseTo((f.at('2026-03', 'fuel')! + f.at('2026-04', 'fuel')! + f.at('2026-05', 'fuel')!) / 3, 2);
  });

  it('leaves totals alone, except for their budget', () => {
    expect([canEnter(column('= food'), '2027-01'), canEnter(column('= food'), '2027'), canEnter(column('# comment'), '2027'), canEnter(column('# comment'), '2027-01')]).toEqual([false, true, false, true]);
    expect(enter(book, [{ when: '2027-01', key: '= food', entry: 1 }, { when: '2027-01', key: 'not there', entry: 1 }])).toBe(book);
    expect(budgetAt(enter(book, [{ when: '2027', key: '= food', entry: 9000 }]), '2027', '= food')).toBe(9000);
  });
});

describe('typing in what is behind the figures', () => {
  it('stays entered in a month that is over, and formulas go on from there', () => {
    const b = enter(book, [{ when: '2026-11', key: '# days', entry: 31 }, { when: '2026-10', key: '# bill', entry: '[# units]*0.3' }]);
    expect([b.entered['2026-11']['# days'], b.entered['2026-10']['# bill'], b.typed]).toEqual([31, '[# units]*0.3', book.typed]);
    expect(figuresOf(b).at('2026-11', '# bill')).toBeCloseTo(f.at('2026-11', '# bill')! + 0.95, 6);
    expect(figuresOf(b).at('2026-10', '# bill')).toBeCloseTo(f.at('2026-10', '# units')! * 0.3, 6);
    expect(b.changed).toEqual({ '2026-11': { '# days': { was: 30 } }, '2026-10': { '# bill': { was: book.entered['2026-10']['# bill'] } } });
    expect(enter(b, [{ when: '2026-11', key: '# days', entry: 30 }, { when: '2026-10', key: '# bill', entry: book.entered['2026-10']['# bill'] }]).changed).toEqual({});
  });

  it('knows a small difference in a price, and there is no budget for it', () => {
    const b = enter(book, [{ when: '2026-11', key: '# price a unit', entry: 0.3016 }]);
    expect(b.changed).toEqual({ '2026-11': { '# price a unit': { was: 0.3012 } } });
    expect([canEnter(column('# days'), '2026-11'), canEnter(column('# days'), '2026'), canEnter(column('# read by'), '2026-11')]).toEqual([true, false, true]);
    expect(enter(book, [{ when: '2026', key: '# days', entry: 365 }])).toBe(book);
  });

  it('is kept through a fresh copy of the sheet, also for a month that is over', () => {
    const mine = enter(book, [{ when: '2026-11', key: '# price a unit', entry: 0.3016 }, { when: '2026-12', key: '# days', entry: 31 }]);
    const { book: b, clashes } = again(mine);
    expect([b.changed, b.entered, clashes]).toEqual([mine.changed, mine.entered, []]);
    const later = sheetCopy({ to: '2026-12' });
    const next = again(mine, later);
    // The sheet has 31 days for December as well by now.
    expect(next.book.changed).toEqual({ '2026-11': { '# price a unit': { was: 0.3012 } } });
    expect(next.clashes).toEqual([]);
  });
});

describe('a rule for a whole year', () => {
  const year = (y: string, key: string) => f.sum(f.months.filter((m) => m.startsWith(y)), key);

  it('looks back at the whole year before it, and stays what it was', () => {
    const b = enter(book, [{ when: '2027', key: 'groceries', entry: 'last year*1.05' }, { when: '2027', key: 'fuel', entry: 'last month' }]);
    expect(b.entered['2027'].groceries).toBeCloseTo(year('2026', 'groceries') * 1.05, 2);
    // Last month says nothing about a year.
    expect(b.entered['2027'].fuel).toBe(1800);
    expect(forYear(f, '2028', 'lunches', 'last year + 100')).toBeCloseTo(year('2027', 'lunches') + 100, 2);
    expect(forYear(f, '2028', 'lunches', 'average 12')).toBeNull();
  });

  it('spreads a year’s total over the months ahead, in the proportions that they have', () => {
    const cells = spread(f, '2027', 'holidays', 4600)!;
    const by = Object.fromEntries(cells.map((c) => [c.when, c.entry]));
    expect([by['2027-01'], by['2027-02'], by['2027-07']]).toEqual([1800, 0, 2800]);
    expect(cells.reduce((n, c) => n + (c.entry as number), 0)).toBe(4600);
  });

  it('takes off what the months that are over came to', () => {
    const spent = f.sum(f.months.filter((m) => m.startsWith('2026') && m <= f.over), 'groceries');
    expect(spread(f, '2026', 'groceries', Math.ceil(spent) + 100)).toEqual([{ when: '2026-12', key: 'groceries', entry: expect.closeTo(Math.ceil(spent) + 100 - spent, 2) }]);
    expect(spread(f, '2026', 'groceries', 100)).toBeNull();
    expect(spread(f, '2025', 'groceries', 9000)).toBeNull();
  });

  it('splits evenly when there is nothing to go by, to the cent', () => {
    const cells = spread(f, '2028', '# car service', 100)!;
    expect(cells).toHaveLength(12);
    const even = spread(figuresOf(enter(book, [{ when: '2028-03', key: '# car service', entry: null }])), '2028', '# car service', 100)!;
    expect(even.map((c) => c.entry)).toEqual([...Array(11).fill(8.33), 8.37]);
  });
});

describe('a fresh copy of the sheet', () => {
  const mine = enter(book, [{ when: '2027-01', key: 'loan', entry: 900 }, { when: '2027', key: 'groceries', entry: 7300 }, { when: '2027-02', key: '# comment', entry: 'New fridge and oven' }]);

  it('keeps what was changed here until the sheet has it too', () => {
    const { book: b, clashes } = again(mine);
    expect(clashes).toEqual([]);
    expect(b.changed).toEqual(mine.changed);
    expect([b.entered['2027-01'].loan, b.entered['2027'].groceries, b.words['2027-02']['# comment']]).toEqual([900, 7300, 'New fridge and oven']);
    expect(b.forecast).toEqual(mine.forecast);
  });

  it('is done with a change that the sheet has by now, and keeps the sheet’s version of one that it has otherwise', () => {
    const copy = sheetCopy();
    copy.planning.entered['2027-01'].loan = 900;
    copy.planning.entered['2027'].groceries = 7500;
    const { book: b, clashes } = again(mine, copy);
    expect(Object.keys(b.changed)).toEqual(['2027-02']);
    expect(clashes).toEqual([{ when: '2027', key: 'groceries', name: 'Groceries', mine: 7300, google: 7500 }]);
    expect(b.entered['2027'].groceries).toBe(7500);
  });

  it('lets go of a forecast for a month that is over by now', () => {
    const december = enter(book, [{ when: '2026-12', key: 'fuel', entry: 111 }]);
    const { book: b, clashes } = again(december, sheetCopy({ to: '2026-12' }));
    expect([b.changed, clashes]).toEqual([{}, []]);
    expect(figuresOf(b).at('2026-12', 'fuel')).not.toBe(111);
  });
});
