import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { emptyBook, type Book, type StatementRecord, type Txn } from './book';
import { budgetAt, figuresOf, lastOver, monthsOf, withForecasts } from './figures';

const row = (kind: Txn['kind'], date: string, amount: number, category?: string) => ({ id: `${kind}|${date}|${amount}`, kind, date, who: 'Shop', amount, category }) as Txn;
const statement = (kind: Txn['kind'], to: string) => ({ kind, to }) as StatementRecord;

describe('which months are over', () => {
  const book: Book = { ...emptyBook(), rows: [row('card', '2026-11-20', 5, 'Fuel'), row('account', '2026-11-28', -5, 'Fuel')] };

  it('goes by the bank that is furthest behind', () => {
    expect(lastOver(book)).toBe('2026-10');
    expect(lastOver({ ...book, statements: [statement('card', '2026-12-05')] })).toBe('2026-10');
    expect(lastOver({ ...book, statements: [statement('card', '2026-12-05'), statement('account', '2026-11-30')] })).toBe('2026-11');
  });

  it('or by Google’s own totals', () => {
    expect(lastOver({ ...book, google: { plan: { over: '2026-12' } } as Book['google'] })).toBe('2026-12');
    expect(lastOver({ ...book, forecast: { '2027-01': { fuel: 80 } } })).toBe('2026-12');
    expect(lastOver(emptyBook())).toBe('');
  });
});

describe('every figure', () => {
  const book = loadedBook();
  const f = figuresOf(book);

  it('has the past and the months ahead in one list', () => {
    expect([f.over, f.months[0], f.months[f.months.length - 1], f.months.length]).toEqual(['2026-11', '2025-10', '2028-12', 39]);
    expect(monthsOf(emptyBook())).toEqual([]);
  });

  it('adds up the totals from their parts', () => {
    for (const m of ['2026-05', '2027-02']) {
      expect(f.at(m, '= food')).toBeCloseTo(f.at(m, 'groceries')! + f.at(m, 'lunches')!, 6);
      expect(f.at(m, '= left over')).toBeCloseTo(f.at(m, 'salary')! - ['= home', '= food', '= car', '= fun', '= life', '= savings', '# one-off costs'].reduce((n, k) => n + (f.at(m, k) ?? 0), 0), 6);
    }
    expect(f.sum(['2026-05', '2026-06'], '= food')).toBeCloseTo(f.at('2026-05', '= food')! + f.at('2026-06', '= food')!, 6);
  });

  it('knows nothing at all from 0', () => {
    expect([f.at('2026-05', '# one-off costs'), f.at('2030-01', 'groceries'), f.at('2026-05', '# comment')]).toEqual([undefined, undefined, undefined]);
  });

  it('works out rules from the figures before them, and from other rules', () => {
    const b = withForecasts({ ...book, entered: { ...book.entered, '2027-01': { ...book.entered['2027-01'], power: 100 }, '2027-02': { ...book.entered['2027-02'], power: 'last month*1.1' }, '2027-03': { ...book.entered['2027-03'], power: 'average 2' } } });
    const g = figuresOf(b);
    expect(['2027-01', '2027-02', '2027-03'].map((m) => g.at(m, 'power'))).toEqual([100, expect.closeTo(110, 6), expect.closeTo(105, 6)]);
    // The next January is the same as this one.
    expect(g.at('2028-01', 'power')).toBe(100);
  });

  it('uses the forecast for a month that is over only until its rows are here', () => {
    const later = withForecasts({ ...book, google: { ...book.google!, plan: { ...book.google!.plan!, over: '2026-12' } } });
    expect(figuresOf(later).at('2026-12', 'groceries')).toBe(0);
    expect(later.forecast['2026-12'].groceries).toBe(book.forecast['2026-12'].groceries);
  });

  it('adds up budgets for a group, unless it has one of its own', () => {
    expect(budgetAt(book, '2027', 'groceries')).toBe(7200);
    expect(budgetAt(book, '2027', '= food')).toBe(9800);
    expect(budgetAt({ ...book, entered: { ...book.entered, '2027': { ...book.entered['2027'], '= food': 9000 } } }, '2027', '= food')).toBe(9000);
    expect(budgetAt(book, '2029', '= food')).toBeUndefined();
  });
});
