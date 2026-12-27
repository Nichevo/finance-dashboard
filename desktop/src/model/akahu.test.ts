import { describe, expect, it } from 'vitest';
import { fakeAkahu } from '../sample/akahu';
import { statementFolder } from '../sample/files';
import { loadedBook } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { balanceIn, dayOf, looksLike, noAkahu, notInStatements, readAkahu, withGuesses, type Akahu, type AkahuRow } from './akahu';
import { comingUp, typeBalance } from './bills';
import { emptyBook, makeTxn, writeBook, type Book } from './book';
import { readFile, type Kind } from './statements';
import { matcherFor } from './suggest';
import { takeIn } from './work';

const rows = fakeRows();
const book = takeIn(loadedBook(), statementFolder(rows).flatMap((f) => readFile(f.name, f.bytes)), '2027-01-02T09:00:00Z');
const uses = (accounts: Record<string, Kind>): Akahu => ({ ...noAkahu(), key: true, ...fakeAkahu(rows), choices: { ...noAkahu().choices, accounts } });
const all = uses({ acc_account: 'account', acc_card: 'card', acc_wise: 'wise' });

/** Some rows of one account, and a book with some of a statement. */
const some = (kind: Kind, its: [date: string, amount: number][]): Akahu => ({ ...uses({ a: kind }), accounts: [], rows: its.map(([date, amount], i): AkahuRow => ({ id: `${i}`, account: 'a', date, amount, what: 'X', shop: '', note: '' })) });
const card = (its: [date: string, amount: number][]): Book => ({ ...emptyBook(), rows: its.map(([date, amount], i) => makeTxn('card', [date, date, `${i}`, 'DEBIT', '', 'X', amount.toFixed(2)])) });
const left = (b: Book, a: Akahu) => notInStatements(b, a).map((t) => [t.date, t.amount]);

describe('rows from Akahu', () => {
  it('leave only what no statement has', () => {
    const its = withGuesses(notInStatements(book, all), all, matcherFor(book));
    expect(its.map((t) => [t.date, t.kind, t.who, t.amount, t.category])).toEqual([
      ['2027-01-06', 'card', 'FUELSTOP 88', 81.2, 'Fuel'],
      ['2027-01-05', 'wise', 'Harbour Books', -12, expect.anything()],
      ['2027-01-04', 'card', 'SQ *LS4471', 46, 'Holidays'],
      ['2027-01-03', 'account', 'LOAN - PRINCIPAL 0091', -850, 'Loan'],
      ['2027-01-02', 'card', 'CORNER CAFE', 17.5, 'Lunches'],
      ['2027-01-02', 'card', 'CORNER CAFE', 17.5, 'Lunches'],
      ['2027-01-01', 'card', 'FRESHMART 0412', 88.4, 'Groceries'],
      ['2027-01-01', 'account', 'SAMPLE EMPLOYER', 6200, 'Salary'],
    ]);
  });

  it('are only there for the accounts that are used', () => {
    expect(notInStatements(book, uses({}))).toEqual([]);
    expect(new Set(notInStatements(book, uses({ acc_card: 'card' })).map((t) => t.kind))).toEqual(new Set(['card']));
  });

  it('match a statement one by one, a few days either way', () => {
    const statement = card([['2027/01/04', 5], ['2027/01/10', 8]]);
    // Two coffees, and the statement has one of them so far.
    expect(left(statement, some('card', [['2027-01-03', -5], ['2027-01-09', -5]]))).toEqual([['2027-01-09', 5]]);
    expect(left(statement, some('card', [['2027-01-08', -8], ['2027-01-08', 8]]))).toEqual([['2027-01-08', -8]]);
    // Further back than that, the statement is right.
    expect(left(statement, some('card', [['2027-01-05', -99], ['2027-01-06', -98]]))).toEqual([['2027-01-06', 98]]);
    expect(left(emptyBook(), some('card', [['2027-01-05', -99]]))).toEqual([['2027-01-05', 99]]);
  });

  it('are on the day that it was in New Zealand', () => {
    expect([dayOf('2027-01-04T11:00:00.000Z'), dayOf('2027-01-04T10:59:00.000Z'), dayOf('2026-07-04T12:00:00.000Z'), dayOf('2027-01-04'), dayOf('soon')]).toEqual(['2027-01-05', '2027-01-04', '2026-07-05', '2027-01-04', '']);
  });

  it('never change the master file', () => {
    const before = writeBook(book);
    withGuesses(notInStatements(book, all), all, matcherFor(book));
    expect(writeBook(book)).toBe(before);
  });
});

describe('accounts at Akahu', () => {
  it('look like the table with the same last digits', () => {
    expect(all.accounts.map((a) => looksLike(a, book))).toEqual(['account', 'card', null, 'wise']);
  });

  it('give Bills a balance, unless something newer was typed in', () => {
    const balance = balanceIn(all)!;
    expect(balance).toEqual({ date: '2027-01-07', amount: 7412.6 });
    expect(comingUp(book, '2027-02-01', true, balance)!.start).toEqual({ ...balance, from: 'akahu' });
    expect(comingUp(book, '2027-02-01')!.start.from).toBe('statement');
    expect(comingUp(typeBalance(book, { date: '2027-01-07', amount: 1 }), '2027-02-01', true, balance)!.start.from).toBe('you');
    expect(comingUp(book, '2027-02-01', true, { date: '2026-01-01', amount: 1 })!.start.from).toBe('statement');
    expect(balanceIn({ ...all, choices: { ...all.choices, balance: false } })).toBeNull();
    // Two accounts in one table can't both be the balance.
    expect(balanceIn(uses({ acc_account: 'account', acc_savings: 'account' }))).toBeNull();
  });

  it('are read from what the program says', () => {
    expect(readAkahu(null)).toEqual(noAkahu());
    expect(readAkahu(JSON.stringify(all))).toEqual(all);
    expect(() => readAkahu('{}')).toThrow('can’t be read');
  });
});
