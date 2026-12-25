import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { makeTxn, type Book } from './book';
import { addMonths } from './dates';
import { historyOf, returnedOver, type Split } from './holdingGraphs';
import { worthsOf, type Holding } from './holdings';

const book = loadedBook();
const w = worthsOf(book);
const history = (split: Split, b: Book = book) => historyOf(b, b === book ? w : worthsOf(b), split)!;
const at = (values: number[], month: string, months = history('all').months) => values[months.indexOf(month)];
const holding = (key: string) => book.holdings.find((h) => h.key === key)!;

describe('what you own and owe over the years', () => {
  it('goes from the first value to the last ones, and comes to your wealth', () => {
    const { months, parts, total } = history('all');
    expect([months[0], months.at(-1)]).toEqual([w.months[0], w.last]);
    expect(parts.map((p) => p.name)).toEqual(['Investments', 'Accounts', 'Owed']);
    const counted = w.of(book.holdings.filter((h) => ['investment', 'loan', 'account'].includes(h.is)));
    for (const m of months) expect(at(total, m)).toBeCloseTo(counted.worth(m)!, 6);
    expect(at(parts[2].values, '2026-05')).toBeCloseTo(w.at('2026-05', '$ house loan')! + w.at('2026-05', '$ credit card')!, 6);
  });

  it('stacks what you own upwards and what you owe downwards, in the order of the names', () => {
    const [investments, accounts, owed] = history('all').parts;
    expect(accounts.from.every((n) => n === 0)).toBe(true);
    expect(investments.from).toEqual(accounts.to);
    expect(owed.from.every((n) => n === 0)).toBe(true);
    const { parts, total } = history('own');
    expect(parts[0].to.map((n) => Math.round(n))).toEqual(total.map((n) => Math.round(n)));
    parts.slice(1).forEach((p, i) => expect(parts[i].from.map((n) => Math.round(n))).toEqual(p.to.map((n) => Math.round(n))));
  });

  it('has each thing by itself, also one that isn’t there any more', () => {
    expect(history('own').parts.map((p) => p.name)).toEqual(expect.arrayContaining(['Old fund', 'Retirement fund', 'Index fund', 'Wise']));
    const { parts, total } = history('owe');
    expect(parts.map((p) => p.name)).toEqual(['Credit card', 'House loan']);
    // The first one hangs from zero, and the next one from that.
    expect(parts[0].from.every((n) => n === 0)).toBe(true);
    expect(parts[1].from).toEqual(parts[0].to);
    expect(parts[1].to.map(Math.round)).toEqual(total.map(Math.round));
  });

  it('starts with the first values of the investments when money had gone into them before', () => {
    const loan: Holding = { key: '$ loan', name: 'Loan', is: 'loan' };
    const fund: Holding = { key: '$ fund', name: 'Fund', is: 'investment', paid: ['fund'] };
    const worth = { '2026-01': { '$ loan': -900 }, '2026-02': { '$ loan': -800 }, '2026-03': { '$ loan': -700, '$ fund': 400 }, '2026-04': { '$ loan': -600, '$ fund': 410 } };
    const paidOn = (date: string): Book => ({
      ...book, holdings: [fund, loan], worth,
      plan: [{ key: 'fund', name: 'Fund', income: false }],
      rows: [{ ...makeTxn('account', [date.replace(/-/g, '/'), '1', 'PAYMENT', '', 'Somebody', 'Fund', '-400.00']), category: 'Fund', by: 'you' }],
    });
    expect(history('all', paidOn('2025-11-03')).months[0]).toBe('2026-03');
    expect(history('own', paidOn('2025-11-03')).months[0]).toBe('2026-03');
    expect(history('owe', paidOn('2025-11-03')).months[0]).toBe('2026-01');
    // Nothing was paid in before March, so there was nothing before it either.
    expect(history('all', paidOn('2026-03-03')).months[0]).toBe('2026-01');
  });

  it('counts what is below zero as owed, whatever it is', () => {
    const holdings: Holding[] = [{ key: '$ a', name: 'Everyday', is: 'account' }, { key: '$ b', name: 'Card', is: 'loan' }];
    const b: Book = { ...book, holdings, worth: { '2026-01': { '$ a': 500, '$ b': -300 }, '2026-02': { '$ a': -200, '$ b': 40 } } };
    const { parts } = history('all', b);
    expect(parts.map((p) => [p.name, ...p.values.slice(0, 2)])).toEqual([['Accounts', 500, 40], ['Owed', -300, -200]]);
    expect(history('owe', b).parts.map((p) => p.name)).toEqual(['Everyday', 'Card']);
  });

  it('puts the smallest ones together when there are too many to tell apart', () => {
    const holdings = Array.from({ length: 11 }, (_, i): Holding => ({ key: `$ ${i}`, name: `Fund ${i}`, is: 'investment' }));
    const value = (i: number) => (i === 10 ? 5000 : 100 + i * 10);
    const month = Object.fromEntries(holdings.map((h, i) => [h.key, value(i)]));
    const { parts, total } = history('own', { ...book, holdings, worth: { '2026-01': month, '2026-02': month } });
    expect(parts.map((p) => p.name)).toEqual(['Fund 4', 'Fund 5', 'Fund 6', 'Fund 7', 'Fund 8', 'Fund 9', 'Fund 10', '4 others']);
    expect(parts[7].values[0]).toBe(100 + 110 + 120 + 130);
    expect(total[0]).toBe(parts.reduce((n, p) => n + p.values[0], 0));
  });

  it('isn’t there with nothing to show', () => {
    const none = { ...book, holdings: [] };
    expect(historyOf(none, worthsOf(none), 'all')).toBeNull();
    const noDebt = { ...book, holdings: book.holdings.filter((h) => h.is === 'investment') };
    expect(historyOf(noDebt, worthsOf(noDebt), 'owe')).toBeNull();
  });
});

describe('the return over the years', () => {
  const investments = book.holdings.filter((h) => h.is === 'investment');

  it('starts once there is a year to go by, with the figures of the table', () => {
    const its = returnedOver(book, w)!;
    expect(its.months[0]).toBe(addMonths(w.months[0], 12));
    expect(its.months.at(-1)).toBe(w.last);
    expect(its.all.at(-1)).toBe(w.of(investments).earned(addMonths(w.last, -12), w.last)!.rate);
    expect(its.soFar!.rate).toBe(w.of(investments).earned(null, w.last)!.rate);
    expect(its.one).toBeUndefined();
  });

  it('has the investment that someone is in beside it, and nothing else', () => {
    const its = returnedOver(book, w, holding('$ index fund'))!;
    expect(its.one!.name).toBe('Index fund');
    expect(its.one!.values.at(-1)).toBe(w.of([holding('$ index fund')]).earned(addMonths(w.last, -12), w.last)!.rate);
    expect(its.one!.values).toHaveLength(its.months.length);
    expect(returnedOver(book, w, holding('$ house loan'))!.one).toBeUndefined();
  });

  it('isn’t there without a year of values', () => {
    const young: Book = { ...book, worth: Object.fromEntries(Object.entries(book.worth).filter(([m]) => m >= '2026-06')) };
    expect(returnedOver(young, worthsOf(young))).toBeNull();
  });
});
