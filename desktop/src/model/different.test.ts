import { describe, expect, it } from 'vitest';
import { emptyBook, makeTxn, type Book } from './book';
import { different } from './different';

type Row = [date: string, who: string, amount: number, category?: string];
const bookWith = (rows: Row[]): Book => ({ ...emptyBook(), rows: rows.map(([date, who, amount, category = 'x'], i) => makeTxn('account', [date.replace(/-/g, '/'), `9${i}`, 'X', '', who, '', amount.toFixed(2)], { category })) });
const every = (who: string, amount: number, day: string): Row[] => ['07', '08', '09', '10', '11', '12'].map((m) => [`2026-${m}-${day}`, who, amount]);
const names = (b: Book, all = false, most?: number) => different(b, '2026-12', all, most).rows.map((r) => r.who);

describe('what made a month different', () => {
  const book = bookWith([
    ...every('Rent', -900, '05'),
    // Comes back often, but on any day and for any amount, so it isn't a bill.
    ['2026-09-02', 'Corner Shop 12', -30], ['2026-10-09', 'Corner Shop 14', -80], ['2026-11-27', 'CORNER SHOP', -55], ['2026-12-13', 'Corner Shop 12', -70],
    ['2026-12-03', 'Garage', -640], ['2026-12-09', 'Flights', -1200], ['2026-12-10', 'Coffee', -6], ['2026-12-11', 'To my savings', -5000, ''], ['2026-12-12', 'Tax back', 800],
  ]);

  it('has the biggest payments, without the bills and the shops of every month', () => {
    expect(different(book, '2026-12')).toMatchObject({ rows: [{ who: 'Flights' }, { who: 'Garage' }], total: 1840 });
    expect(different(book, '2026-06')).toEqual({ rows: [], total: 0 });
  });

  it('has them as well when you ask, but never money between your own accounts, money that came in or small things', () => {
    expect(names(book, true)).toEqual(['Flights', 'Rent', 'Garage', 'Corner Shop 12']);
    expect(names(book, true, 2)).toEqual(['Flights', 'Rent']);
  });

  it('mentions a shop of every month when it was far more than usual', () => {
    expect(names(bookWith([['2026-09-02', 'Corner Shop', -30], ['2026-10-09', 'Corner Shop', -80], ['2026-11-27', 'Corner Shop', -55], ['2026-12-13', 'Corner Shop', -400]]))).toEqual(['Corner Shop']);
  });
});
