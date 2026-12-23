import { describe, expect, it } from 'vitest';
import { fakeRows } from '../sample/world';
import { makeTxn, type Txn } from './book';
import { COLUMNS } from './statements';
import { fillIn, Matcher } from './suggest';

let n = 0;
const card = (text: string, category?: string, date = '2026/11/05') => makeTxn('card', [date, '', String(++n), 'DEBIT', '', text, '10.00'], category === undefined ? {} : { category });
const account = (payee: string, memo: string, amount: string, category?: string) => makeTxn('account', ['2026/11/05', String(++n), 'D/C', '', payee, memo, amount], category === undefined ? {} : { category });
const wise = (merchant: string, category?: string) => makeTxn('wise', COLUMNS.wise.map((c) => ({ 'TransferWise ID': `CARD-${++n}`, Date: '05-11-2026', Amount: '-5', Currency: 'USD', Merchant: merchant })[c] ?? ''), category === undefined ? {} : { category });

describe('what it fills in by itself', () => {
  it('a payee that has always been the same thing', () => {
    const m = new Matcher([card('CORNER CAFE   RIVERTON', 'Lunches'), card('CORNER CAFE   RIVERTON', 'Lunches')]);
    // Extra spaces and capitals don't matter.
    expect(m.suggest(card('Corner Cafe RIVERTON'))).toEqual({ guesses: ['Lunches'], sure: true, why: 'Same as 2 times before' });
  });

  it('a memo in your own table, before anything else', () => {
    const m = new Matcher([account('', 'LOAN - INTEREST 0091', '-10', 'Fees')], [{ memo: 'Loan - Interest 0091', category: 'Loan interest' }]);
    expect(m.suggest(account('', 'LOAN - INTEREST 0091', '-12'))).toMatchObject({ guesses: ['Loan interest'], sure: true });
  });

  it('a new branch of a shop that has always been the same thing', () => {
    const m = new Matcher([card('FRESHMART LAKESIDE 0412', 'Groceries'), card('FRESHMART LAKESIDE 0277', 'Groceries')]);
    expect(m.suggest(card('FRESHMART LAKESIDE 0999 NORTH'))).toMatchObject({ guesses: ['Groceries'], sure: true, why: 'Like 2 others that start with FRESHMART LAKESIDE' });
    // One time is not enough to go on.
    const once = new Matcher([card('FRESHMART LAKESIDE 0412', 'Groceries')]);
    expect(once.suggest(card('FRESHMART LAKESIDE 0999 NORTH')).sure).toBe(false);
  });

  it('a payee that was the same thing at least nine times out of ten', () => {
    const rows = [...Array(9)].map(() => card('BIG STORE', 'House'));
    expect(new Matcher([...rows, card('BIG STORE', 'Gifts')]).suggest(card('BIG STORE'))).toMatchObject({ guesses: ['House', 'Gifts'], sure: true });
    expect(new Matcher([...rows.slice(1), card('BIG STORE', 'Gifts')]).suggest(card('BIG STORE'))).toMatchObject({ guesses: ['House', 'Gifts'], sure: false, why: '8 of 9 times before' });
  });

  it('the memo or the amount, when a payee is several things', () => {
    const m = new Matcher([account('A FRIEND', 'Dinner', '-40', 'Lunches'), account('A FRIEND', 'Tickets', '-95', 'Outings')]);
    expect(m.suggest(account('A FRIEND', 'Tickets', '-20'))).toMatchObject({ guesses: ['Outings', 'Lunches'], sure: true });
    expect(m.suggest(account('A FRIEND', 'Something', '-41'))).toMatchObject({ guesses: ['Lunches', 'Outings'], sure: true });
    expect(m.suggest(account('A FRIEND', 'Something', '-300'))).toMatchObject({ sure: false });
  });
});

describe('what it only guesses', () => {
  const known = [card('CORNER CAFE', 'Lunches'), card('NOODLE BAR', 'Lunches'), card('HARBOUR DENTAL', 'Health'), card('RIDGE HARDWARE', 'House'), card('CITY PARKING', 'Parking')];

  it('a new place, from the kind of place it is', () => {
    const s = new Matcher(known).suggest(card('PAPER LANTERN RESTAURANT'));
    expect(s.sure).toBe(false);
    expect(s.guesses[0]).toBe('Lunches');
    expect(s.guesses.length).toBeLessThanOrEqual(3);
  });

  it('nothing at all, when no word was seen before', () => {
    expect(new Matcher(known).suggest(card('ZXQV'))).toEqual({ guesses: [], sure: false, why: 'New payee' });
  });

  it('never from blanks on the bank tables, where blank only means it was never filled in', () => {
    expect(new Matcher([card('ODD SHOP', '')]).suggest(card('ODD SHOP')).sure).toBe(false);
    // On Wise, blank means the row isn't counted.
    expect(new Matcher([wise('Topped up', ''), wise('Topped up', '')]).suggest(wise('Topped up'))).toMatchObject({ guesses: [''], sure: true });
  });
});

describe('filling in a month', () => {
  const all = fakeRows('2025-10', '2026-12').map((r) => ({ row: makeTxn(r.kind, r.raw), want: r.category }));
  const past = all.filter((r) => r.row.date < '2026-12-01').map((r): Txn => ({ ...r.row, category: r.want }));
  const month = all.filter((r) => r.row.date >= '2026-12-01');

  it('gets what it fills in right, and leaves the rest', () => {
    const done = fillIn(month.map((r) => r.row), new Matcher(past));
    const filled = done.map((r, i) => ({ r, want: month[i].want })).filter((x) => x.r.category !== undefined);
    expect(filled.length).toBeGreaterThan(month.length * 0.7);
    expect(filled.filter((x) => x.r.category !== x.want)).toEqual([]);
    expect(filled.every((x) => x.r.by === 'tool')).toBe(true);
  });

  it('leaves your own choices alone, and learns from them', () => {
    const mine: Txn = { ...card('NEW PLACE'), category: 'Gifts', by: 'you' };
    const m = new Matcher(past);
    expect(fillIn([mine], m)[0]).toBe(mine);
    m.learn(mine);
    expect(m.suggest(card('NEW PLACE'))).toMatchObject({ guesses: ['Gifts'], sure: true });
  });
});
