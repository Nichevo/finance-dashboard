import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { behind } from './behind';
import { emptyBook, spent, type Book, type Txn } from './book';
import { figuresOf } from './figures';

const row = (date: string, amount: number, category?: string, more: Partial<Txn> = {}) => ({ id: `${date}|${amount}`, kind: 'card', date, who: 'Shop', amount, category, ...more }) as Txn;
const book: Book = {
  ...emptyBook(),
  plan: [
    { key: 'salary', name: 'Salary', income: true },
    { key: '= food', name: 'Food', income: false, holds: 'total', adds: ['groceries', 'lunches'] },
    { key: 'groceries', name: 'Groceries', income: false },
    { key: 'lunches', name: 'Lunches', income: false },
    { key: '# one-off', name: 'One-off', income: false, holds: 'typed' },
    { key: '= left', name: 'Left', income: false, holds: 'total', adds: ['salary'], takes: ['= food', '# one-off'] },
  ],
  rows: [
    row('2026-10-03', 20, 'Groceries'),
    row('2026-10-09', 50, 'groceries'),
    row('2026-11-01', 7, 'Groceries', { month: '2026-10' }),
    row('2026-10-05', 9, 'Lunches'),
    row('2026-10-06', 4),
    row('2026-10-01', 900, 'Salary', { kind: 'account' }),
    row('2026-11-04', 30, 'Groceries'),
    row('2026-12-02', 11, 'Groceries'),
  ],
  typed: { '2026-10': { lunches: 12, '# one-off': 100 }, '2026-11': { '= food': 45 } },
  extra: { '2026-11': { groceries: -5 } },
  forecast: { '2026-12': { groceries: 80 } },
};
const f = figuresOf(book);

describe('what is behind a figure', () => {
  it('has the rows of a category, biggest first, in the month that they count in', () => {
    const b = behind(book, f, 'groceries', ['2026-10']);
    expect(b.parts.map((p) => p.rows.map((r) => r.amount))).toEqual([[50, 20, 7]]);
    expect([b.counts, b.rows, b.own, b.parts[0].typed, b.parts[0].added]).toEqual([77, 3, [], undefined, undefined]);
  });

  it('says what is typed in, and what the sheet adds', () => {
    expect(behind(book, f, 'lunches', ['2026-10']).parts[0]).toMatchObject({ counts: 12, typed: { months: ['2026-10'], counts: 12, bank: 9 } });
    expect(behind(book, f, 'groceries', ['2026-10', '2026-11']).parts[0]).toMatchObject({ counts: 102, added: { months: ['2026-11'], counts: 25, bank: 30 } });
  });

  it('goes down into the totals of a total, and takes off what that takes off', () => {
    const b = behind(book, f, '= left', ['2026-10']);
    expect(b.parts.map((p) => [p.name, p.times, p.counts])).toEqual([['Salary', 1, 900], ['Groceries', -1, 77], ['Lunches', -1, 12], ['One-off', -1, 100]]);
    expect(b.counts).toBe(f.at('2026-10', '= left'));
  });

  it('knows a total that the sheet has a figure of its own for', () => {
    expect(behind(book, f, '= food', ['2026-11'])).toMatchObject({ counts: 45, own: [{ name: 'Food', months: ['2026-11'], more: 20 }] });
    expect(behind(book, f, '= left', ['2026-11'])).toMatchObject({ counts: -45, own: [{ more: -20 }] });
  });

  it('has the rows so far of a month that isn’t over', () => {
    expect(behind(book, f, 'groceries', ['2026-12'])).toMatchObject({ counts: 11, rows: 1 });
  });

  it('finds a category without a column, and nothing where there is nothing', () => {
    const other = { ...book, rows: [...book.rows, row('2026-10-07', 5, 'Hobbies')] };
    expect(behind(other, figuresOf(other), 'hobbies', ['2026-10'])).toMatchObject({ counts: 5, parts: [{ name: 'Hobbies' }] });
    expect(behind(book, f, 'lunches', ['2026-11'])).toEqual({ parts: [], own: [], counts: 0, rows: 0 });
  });

  it('comes to what the table has, in every month that is over and every year', () => {
    const made = loadedBook();
    const g = figuresOf(made);
    const over = g.months.filter((m) => m <= g.over);
    for (const c of made.plan.filter((c) => !c.detail && c.holds !== 'words')) {
      for (const m of over) expect(behind(made, g, c.key, [m]).counts, `${c.name} ${m}`).toBeCloseTo(g.at(m, c.key) ?? 0, 6);
      expect(behind(made, g, c.key, over).counts, c.name).toBeCloseTo(g.sum(over, c.key), 6);
    }
    const [groceries] = behind(made, g, 'groceries', ['2026-05']).parts;
    expect(groceries.rows.length).toBeGreaterThan(0);
    expect(groceries.rows.reduce((n, r) => n + spent(r), 0)).toBeCloseTo(groceries.typed?.bank ?? groceries.added?.bank ?? groceries.counts, 6);
  });
});
