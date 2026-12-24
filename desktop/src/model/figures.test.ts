import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { emptyBook, type Book, type StatementRecord, type Txn } from './book';
import { budgetAt, figuresOf, goesRound, lastOver, monthsOf, withForecasts } from './figures';
import { enter } from './planEdit';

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
    const b = withForecasts({ ...book, entered: { ...book.entered, '2027-01': { ...book.entered['2027-01'], rates: 100 }, '2027-02': { ...book.entered['2027-02'], rates: 'last month*1.1' }, '2027-03': { ...book.entered['2027-03'], rates: 'average 2' } } });
    const g = figuresOf(b);
    expect(['2027-01', '2027-02', '2027-03'].map((m) => g.at(m, 'rates'))).toEqual([100, expect.closeTo(110, 6), expect.closeTo(105, 6)]);
    // The next January is the same as this one.
    expect(g.at('2028-01', 'rates')).toBe(100);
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

describe('figures that are worked out from other columns', () => {
  const book = loadedBook();
  const at = (b: Book, month: string, key: string) => figuresOf(b).at(month, key);

  it('follow what is behind them, in months that are over as well', () => {
    const b = enter(book, [{ when: '2026-11', key: '# days', entry: 40 }, { when: '2027-02', key: '# price a unit', entry: 0.4 }]);
    expect(at(b, '2026-11', '# bill')! - at(book, '2026-11', '# bill')!).toBeCloseTo(10 * 0.95, 6);
    // The months after that have the new price, and from 2028 on the forecast for power is the bill.
    expect(at(b, '2027-12', '# price a unit')).toBe(0.4);
    expect(at(b, '2028-03', 'power')).toBeCloseTo(at(b, '2028-03', '# units')! * 0.4 + 30 * 0.95, 6);
    expect(at(b, '2028-03', '= home')! - at(book, '2028-03', '= home')!).toBeCloseTo(at(b, '2028-03', 'power')! - at(book, '2028-03', 'power')!, 6);
    // What the bank rows came to stays as it was.
    expect(at(b, '2026-11', 'power')).toBe(at(book, '2026-11', 'power'));
  });

  it('are blank where the formula says so, or divides by nothing', () => {
    expect([at(book, '2027-01', '# litres'), at(book, '2027-01', '# price a litre')]).toEqual([undefined, undefined]);
    const b = enter(book, [{ when: '2026-11', key: '# price a litre', entry: '[fuel]/[# litres]' }, { when: '2026-11', key: '# litres', entry: null }]);
    expect([at(b, '2026-11', '# price a litre'), b.forecast['2026-11']['# price a litre']]).toEqual([undefined, undefined]);
  });

  it('can look at totals, at bank rows, and at what a holding is worth', () => {
    const b = enter(book, [
      { when: '2026-11', key: '# litres', entry: '[fuel]*2 + [= food] last month' },
      { when: '2027-03', key: 'hobbies', entry: 'if([$ bonus saver] last month > 0, [= food]/100, 0)' },
    ]);
    expect(at(b, '2026-11', '# litres')).toBeCloseTo(at(book, '2026-11', 'fuel')! * 2 + at(book, '2026-10', '= food')!, 6);
    expect(at(b, '2027-03', 'hobbies')).toBeCloseTo(at(book, '2027-03', '= food')! / 100, 6);
  });

  it('tells when a formula would look at itself in the end', () => {
    const entered = (when: string, key: string, entry: string): Book => ({ ...book, entered: { ...book.entered, [when]: { ...book.entered[when], [key]: entry } } });
    expect(goesRound(book, [{ when: '2028-03', key: 'power' }])).toBe(false);
    expect(goesRound(entered('2028-03', '# days', '[power]/10'), [{ when: '2028-03', key: '# days' }])).toBe(true);
    expect(goesRound(entered('2028-03', '# days', '[= home]'), [{ when: '2028-03', key: '# days' }])).toBe(true);
    expect(goesRound(entered('2028-03', '# days', '[power]/10'), [{ when: '2028-02', key: '# days' }, { when: '2028-03', key: 'power' }])).toBe(true);
    // The month before is something else, and so is a month that is over, where power has its bank rows.
    expect(goesRound(entered('2028-03', '# days', '[power] last month'), [{ when: '2028-03', key: '# days' }])).toBe(false);
    expect(goesRound(entered('2026-11', '# days', '[power]/10'), [{ when: '2026-11', key: '# days' }])).toBe(false);
    // Should one come in with a copy of the sheet, it counts as nothing.
    const b = withForecasts(entered('2028-03', '# days', '[power]/10'));
    expect([at(b, '2028-03', '# days'), at(b, '2028-03', 'power')]).toEqual([undefined, expect.closeTo(at(book, '2028-03', '# units')! * 0.3012, 6)]);
  });
});
