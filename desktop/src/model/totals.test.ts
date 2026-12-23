import { describe, expect, it } from 'vitest';
import { emptyBook, makeTxn, type Txn } from './book';
import { COLUMNS } from './statements';
import { addUp, bankTotal, rowCount, total, unplanned } from './totals';

const card = (id: number, category: string | undefined, amount: string, more: Partial<Txn> = {}) => makeTxn('card', ['2026/12/05', '', String(id), 'DEBIT', '', 'X', amount], { category, ...more });
const account = (id: number, category: string, amount: string) => makeTxn('account', ['2026/12/06', String(id), 'D/C', '', 'X', '', amount], { category });
const wise = (id: number, category: string, nzd: number) => makeTxn('wise', COLUMNS.wise.map((c) => ({ 'TransferWise ID': `CARD-${id}`, Date: '07-12-2026', Amount: '-5', Currency: 'USD' })[c] ?? ''), { category, nzd });

const rows = [
  card(1, 'Groceries', '40.10'),
  card(2, 'groceries', '9.90'),
  card(3, 'Groceries', '-10'),
  account(1, 'Groceries', '-25'),
  wise(1, 'Groceries', -8),
  card(4, 'Groceries', '100', { month: '2026-11' }),
  card(5, undefined, '7'),
  account(2, 'Salary', '5000'),
  card(6, '', '3'),
  card(7, 'Hobbies', '12'),
];
const totals = addUp(rows);

describe('adding up', () => {
  it('counts money out as positive from every bank, and takes refunds off', () => {
    expect(total(totals, { key: 'groceries', name: 'Groceries', income: false }, '2026-12')).toBeCloseTo(40.1 + 9.9 - 10 + 25 + 8, 9);
    expect(rowCount(totals, { key: 'groceries' }, '2026-12')).toBe(5);
    expect(bankTotal(totals, 'Groceries', '2026-12', 'account')).toBe(-25);
  });

  it('shows income as money in, from every bank', () => {
    const salary = { key: 'salary', name: 'Salary', income: true };
    expect(total(totals, salary, '2026-12')).toBe(5000);
    expect(total(addUp([...rows, card(8, 'Salary', '20'), wise(2, 'Salary', 30)]), salary, '2026-12')).toBe(5000 - 20 + 30);
    expect(total(addUp([card(8, 'Salary', '0')]), salary, '2026-12')).toBe(0);
  });

  it('puts a row that was moved in the month it was moved to', () => {
    expect(total(totals, { key: 'groceries', name: 'Groceries', income: false }, '2026-11')).toBe(100);
  });

  it('gives 0 where nothing was spent', () => {
    expect(total(totals, { key: 'travel', name: 'Travel', income: false }, '2026-12')).toBe(0);
    expect(rowCount(totals, { key: 'travel' }, '2026-12')).toBe(0);
  });

  it('lists categories without a planning column', () => {
    const book = { ...emptyBook(), rows, plan: [{ key: 'groceries', name: 'Groceries', income: false }, { key: 'salary', name: 'Salary', income: true }] };
    expect(unplanned(book, ['2026-12'])).toEqual([{ name: 'Hobbies', spent: 12, rows: 1 }]);
    expect(unplanned(book, ['2026-11'])).toEqual([]);
  });
});
