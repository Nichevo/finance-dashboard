import { describe, expect, it } from 'vitest';
import { googleCopy } from '../sample/files';
import { loadedBook } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, makeTxn, type Book, type PlanColumn } from './book';
import { monthRange } from './dates';
import type { Entry } from './entry';
import { valueDate, worthsOf, type Holding } from './holdings';
import { shape } from './shape';
import { openWorkbook } from './xlsx';

/** A payment out of the bank account, for a category. */
const row = (date: string, category: string, amount: number, n = 0) => ({ ...makeTxn('account', [date.replace(/-/g, '/'), `${date}-${category}-${n}`, 'PAYMENT', '', 'Somebody', category, amount.toFixed(2)]), category, by: 'you' as const });
const plan: PlanColumn[] = [
  { key: 'fund', name: 'Fund', income: false },
  { key: 'dividends', name: 'Dividends', income: true },
  { key: 'loan', name: 'Loan', income: false },
  { key: 'interest', name: 'Interest', income: false },
  { key: '# from work', name: 'From work', income: false, holds: 'typed' },
];
const each = <T,>(months: string[], of: (m: string, i: number) => T) => Object.fromEntries(months.map((m, i) => [m, of(m, i)]));
const ahead = monthRange('2026-12', '2027-12');

/** Values for these months, and forecasts from December 2026 on. */
function bookOf(holdings: Holding[], worth: Record<string, Record<string, Entry>>, more: Partial<Book> = {}): Book {
  return { ...emptyBook(), plan, holdings, worth, google: { file: '', loaded: '', tab: '', blocks: {}, doubles: [], rates: { bought: {}, rate: {} }, plan: { tab: '', over: '2026-11', columns: {}, rows: {} } }, forecast: each(ahead, () => ({})), ...more };
}
const fund: Holding = { key: '$ fund', name: 'Fund', is: 'investment', paid: ['fund'], rate: 0.06 };
const typed = (from: string, values: Entry[], key = '$ fund') => each(monthRange(from, '2027-12').slice(0, values.length), (_, i) => ({ [key]: values[i] }));

describe('what everything is worth', () => {
  it('comes to the same wealth as the sheet has, in every month', () => {
    const file = googleCopy(fakeRows());
    const grid = openWorkbook(file.bytes).sheet('Plan')!;
    const book = loadedBook();
    const w = worthsOf(book);
    // The sheet leaves the money on the Wise account out, and has no forecasts for the everyday account and the card.
    const counted = book.holdings.filter((h) => h.is !== 'apart' && h.is !== 'rate' && h.name !== 'Wise');
    expect(w.last).toBe('2026-12');
    for (const [i, m] of w.months.entries()) {
      const some = m > w.last ? counted.filter((h) => h.is !== 'account' && h.name !== 'Credit card') : counted;
      expect([m, w.of(some).worth(m)]).toEqual([m, expect.closeTo(grid.number(i + 4, file.places.wealth)!, 2)]);
    }
  });

  it('goes on from the last value: what it is expected to grow, and what the plan pays in', () => {
    const w = worthsOf(bookOf([fund], typed('2026-11', [1000]), { forecast: each(ahead, (m) => ({ fund: m === '2027-01' ? 300 : 100 })) }));
    expect(w.last).toBe('2026-11');
    expect(w.at('2026-12', '$ fund')).toBeCloseTo(1000 * 1.005 + 100, 8);
    expect(w.at('2027-01', '$ fund')).toBeCloseTo((1000 * 1.005 + 100) * 1.005 + 300, 8);
    expect(w.months.at(-1)).toBe('2027-12');
  });

  it('goes on from what is typed for a month ahead', () => {
    const w = worthsOf(bookOf([{ ...fund, plus: 20 }], typed('2026-11', [1000]), { expect: { '2027-02': { '$ fund': 5000 } } }));
    expect([w.at('2027-02', '$ fund'), w.at('2027-03', '$ fund')]).toEqual([5000, 5000 + 25 + 20]);
    expect(w.last).toBe('2026-11');
    // What it would have been stays known.
    expect(w.step('2027-02', '$ fund')).toEqual({ before: w.at('2027-01', '$ fund'), growth: expect.closeTo(w.at('2027-01', '$ fund')! * 0.005, 8), added: 20 });
  });

  it('goes on the same way when a month was forgotten', () => {
    const w = worthsOf(bookOf([fund], { ...typed('2026-09', [1000]), ...typed('2026-11', [1100]) }));
    expect(w.at('2026-10', '$ fund')).toBeCloseTo(1005, 8);
  });

  it('stays as it is without anything to go by, and what doesn’t count then has no forecast', () => {
    const [account, pot]: Holding[] = [{ key: '$ everyday', name: 'Everyday', is: 'account' }, { key: '$ pot', name: 'Pot', is: 'apart' }];
    const w = worthsOf(bookOf([account, pot], { '2026-12': { '$ everyday': 800, '$ pot': 50 } }));
    expect([w.at('2027-06', '$ everyday'), w.at('2027-06', '$ pot')]).toEqual([800, undefined]);
  });

  it('takes what is paid after the day of the values into the month after', () => {
    const loan: Holding = { key: '$ loan', name: 'Loan', is: 'loan', paid: ['loan'], later: true };
    const w = worthsOf(bookOf([loan], { '2026-12': { '$ loan': -5000 } }, { forecast: each(ahead, (_, i) => ({ loan: 100 + i })) }));
    expect([w.at('2027-01', '$ loan'), w.at('2027-02', '$ loan')]).toEqual([-4900, -4799]);
  });

  it('is worked out with the exchange rate of the month, or the last one there is', () => {
    const [shares, usd]: Holding[] = [{ key: '$ shares', name: 'Shares', is: 'investment' }, { key: '$ usd', name: 'USD', is: 'rate' }];
    const w = worthsOf(bookOf([shares, usd], { '2026-10': { '$ shares': '600/usd', '$ usd': 0.6 }, '2026-11': { '$ shares': '600/usd', '$ usd': 0.5 }, '2026-12': { '$ shares': '650/usd+10' } }));
    expect(['2026-10', '2026-11', '2026-12'].map((m) => w.at(m, '$ shares'))).toEqual([1000, 1200, 1310]);
    expect(w.of([usd]).added(null, '2026-12')).toBe(0);
  });

  it('never goes below nothing because of money that was still on its way', () => {
    const w = worthsOf(bookOf([fund], typed('2026-08', [1000, 0]), { rows: [row('2026-10-02', 'Fund', 1000)] }));
    expect(['2026-09', '2026-10', '2026-11'].map((m) => w.at(m, '$ fund'))).toEqual([0, 0, 0]);
    // It did come back, though.
    expect(w.of([fund]).added('2026-08', '2026-11')).toBe(-1000);
  });
});

describe('what was paid in', () => {
  it('counts from the day it was paid, so what comes after the day of the values is in the next one', () => {
    const rows = [row('2026-10-20', 'Fund', -100), row('2026-10-25', 'Fund', -50), row('2026-11-21', 'Fund', -10)];
    const b = bookOf([fund], typed('2026-09', [1000, 1100, 1160]), { rows });
    const w = worthsOf(b).of([fund]);
    expect([w.added('2026-09', '2026-10'), w.added('2026-10', '2026-11')]).toEqual([100, 60]);
    // The values of October were for a few days later.
    expect(valueDate({ days: { '2026-10': 26 } }, '2026-10')).toBe('2026-10-26');
    const later = worthsOf({ ...b, days: { '2026-10': 26 } }).of([fund]);
    expect([later.added('2026-09', '2026-10'), later.added('2026-10', '2026-11')]).toEqual([150, 10]);
  });

  it('is what was planned until the bank rows of the month are here', () => {
    const values = typed('2026-10', [1000, 1100, 1210]);
    const rows = [row('2026-10-05', 'Fund', -90), row('2026-11-05', 'Fund', -90)];
    const more = { forecast: each(ahead, () => ({ fund: 120 })) };
    const guessed = worthsOf(bookOf([fund], values, { ...more, rows }));
    expect([guessed.of([fund]).added('2026-11', '2026-12'), guessed.isGuessed('2026-12', '$ fund'), guessed.isGuessed('2026-11', '$ fund')]).toEqual([120, true, false]);
    const known = worthsOf(bookOf([fund], values, { ...more, rows: [...rows, row('2026-12-05', 'Fund', -95)] }));
    expect([known.of([fund]).added('2026-11', '2026-12'), known.isGuessed('2026-12', '$ fund')]).toEqual([95, false]);
    // For a month ahead there is only the plan.
    expect(known.isGuessed('2027-01', '$ fund')).toBe(false);
  });

  it('has what is typed in for a month halfway through it, and what it pays out comes off', () => {
    const h: Holding = { ...fund, paid: ['# from work', 'dividends'] };
    const b = bookOf([h], typed('2026-09', [1000, 1100, 1160]), { typed: { '2026-10': { '# from work': 80 } }, rows: [row('2026-11-03', 'Dividends', 25)] });
    const w = worthsOf(b).of([h]);
    expect([w.added('2026-09', '2026-10'), w.added('2026-10', '2026-11')]).toEqual([80, -25]);
    expect(w.growth('2026-10', '2026-11')).toBe(85);
  });

  it('counts with the values that have it, when it was on its way on their day', () => {
    // It left the fund before the 21st, and was in the bank after it.
    const out = worthsOf(bookOf([fund], typed('2026-07', [9000, 9100, 4150, 4200]), { rows: [row('2026-09-23', 'Fund', 5000)] }));
    const of = out.of([fund]);
    expect([of.added('2026-08', '2026-09'), of.growth('2026-08', '2026-09'), of.growth('2026-09', '2026-10')]).toEqual([-5000, 50, 50]);
    expect([out.underway('2026-09', '$ fund'), out.underway('2026-10', '$ fund')]).toEqual([[{ date: '2026-09-21', amount: -5000, was: '2026-09-23' }], []]);
    // What is only known by its month can have moved at the end of it.
    const h: Holding = { ...fund, paid: ['# from work'] };
    const into = worthsOf(bookOf([h], typed('2026-07', [9000, 9100, 9200, 14300]), { typed: { '2026-09': { '# from work': 5000 } } }));
    expect([into.of([h]).growth('2026-08', '2026-09'), into.of([h]).growth('2026-09', '2026-10')]).toEqual([100, 100]);
    expect(into.underway('2026-10', '$ fund')).toEqual([{ date: '2026-09-22', amount: 5000, isRough: true, was: '2026-09-15' }]);
    // A value that already has the first payment doesn't count twice.
    const begun = worthsOf(bookOf([fund], typed('2026-08', [1000, 1250, 1260]), { rows: [row('2026-08-24', 'Fund', -1000), row('2026-09-14', 'Fund', -200)] })).of([fund]);
    expect([begun.added(null, '2026-10'), begun.growth(null, '2026-10')]).toEqual([1200, 60]);
  });

  it('stays on its own day when it is too small to tell, or when the values say nothing about it', () => {
    const small = worthsOf(bookOf([fund], typed('2026-07', [9000, 9100, 8700, 9900]), { rows: [row('2026-09-23', 'Fund', -500)] }));
    const late = worthsOf(bookOf([fund], typed('2026-07', [9000, 9100, 4150, 4200]), { rows: [row('2026-10-05', 'Fund', 5000)] }));
    const plain = worthsOf(bookOf([fund], typed('2026-07', [9000, 9100, 9150, 11300]), { rows: [row('2026-09-23', 'Fund', -2000)] }));
    for (const w of [small, late, plain]) expect(w.months.flatMap((m) => w.underway(m, '$ fund'))).toEqual([]);
  });

  it('explains the first value when that is about what came of it, and otherwise that was there before', () => {
    const months = monthRange('2026-01', '2026-06');
    const rows = months.map((m) => row(`${m}-05`, 'Fund', -200));
    const [from, before] = [1230, 9000].map((first) => worthsOf(bookOf([fund], typed('2026-06', [first]), { rows })));
    expect([from.startOf('$ fund'), from.of([fund]).added(null, '2026-06'), from.of([fund]).growth(null, '2026-06')]).toEqual([undefined, 1200, 30]);
    expect([before.startOf('$ fund'), before.of([fund]).added(null, '2026-06'), before.of([fund]).growth(null, '2026-06')]).toEqual([{ date: '2026-06-21', amount: 9000 }, 9000, 0]);
  });

  it('still counts when its category was taken out of the plan, or has another name there', () => {
    const b = bookOf([fund], typed('2026-09', [1000, 1100]), { rows: [row('2026-10-05', 'Fund', -90)] });
    const added = (x: Book) => worthsOf(x).of([x.holdings[0]]).added('2026-09', '2026-10');
    expect(added(shape(b, [{ do: 'rename', key: 'fund', name: 'World fund' }]))).toBe(90);
    expect(added(shape(b, [{ do: 'remove', key: 'fund' }]))).toBe(90);
  });
});

describe('returns', () => {
  const months = monthRange('2024-12', '2026-11');
  /** 200 on the 21st of every month, at 1% a month. */
  const steady = months.reduce<number[]>((all, _, i) => [...all, i ? all[i - 1] * 1.01 + 200 : 10000], []);
  const rows = months.slice(1).map((m) => row(`${m}-21`, 'Fund', -200));
  const b = bookOf([fund], typed('2024-12', steady), { rows });
  const w = worthsOf(b).of([fund]);
  const yearly = 1.01 ** 12 - 1;

  it('are what the money earned, whatever was paid in', () => {
    expect(w.earned('2025-11', '2026-11')).toEqual({ rate: expect.closeTo(yearly, 3), isYearly: true, since: '2025-11-21' });
    expect(w.earned(null, '2026-11')!.rate).toBeCloseTo(yearly, 3);
    expect(w.earned('2026-10', '2026-11')).toEqual({ rate: expect.closeTo(0.01, 3), isYearly: false, since: '2026-10-21' });
    expect([w.added(null, '2026-11'), w.added('2025-11', '2026-11')]).toEqual([10000 + 23 * 200, 2400]);
    expect(w.growth('2025-11', '2026-11')).toBeCloseTo(steady[23] - steady[11] - 2400, 6);
  });

  it('go on as expected in the months ahead', () => {
    const ahead = worthsOf({ ...b, forecast: each(monthRange('2026-12', '2027-12'), () => ({ fund: 200 })) }).of([fund]);
    expect(ahead.earned('2026-11', '2027-11')!.rate).toBeCloseTo(1.005 ** 12 - 1, 3);
    expect(ahead.added('2026-11', '2027-11')).toBeCloseTo(2400, 6);
  });

  it('of several together count each from when it was there, and nothing before the table begins', () => {
    const other: Holding = { key: '$ other', name: 'Other', is: 'investment' };
    const both = bookOf([fund, other], each(months, (m, i) => ({ '$ fund': steady[i], ...(m >= '2026-05' ? { '$ other': 4000 } : {}) })), { rows });
    const sums = worthsOf(both).of([fund, other]);
    expect([sums.worth('2026-04'), sums.worth('2026-05')]).toEqual([steady[16], steady[17] + 4000]);
    // It came in from outside with what it was worth.
    expect(sums.added('2025-11', '2026-11')).toBe(2400 + 4000);
    expect(sums.growth('2025-11', '2026-11')).toBeCloseTo(w.growth('2025-11', '2026-11'), 6);
    expect(sums.added('2020-01', '2024-12')).toBe(0);
    expect(sums.added(null, '2030-01')).toBe(0);
  });

  it('of nothing are unknown', () => {
    expect(worthsOf(emptyBook()).months).toEqual([]);
    const none = worthsOf(bookOf([fund], {})).of([fund]);
    expect([none.worth('2026-11'), none.earned(null, '2026-11')]).toEqual([undefined, undefined]);
  });
});

describe('a loan', () => {
  const loan: Holding = { key: '$ loan', name: 'Loan', is: 'loan', paid: ['loan'], later: true, interest: 'interest' };
  const months = monthRange('2025-10', '2026-12');
  const paid = months.slice(0, -1).flatMap((m) => [row(`${m}-28`, 'Loan', -1000), row(`${m}-28`, 'Interest', -500, 1)]);
  const b = bookOf([loan], each(months, (_, i) => ({ '$ loan': -120000 + 1000 * i })), { rows: paid, forecast: each(ahead, () => ({ loan: 1000, interest: 480 })) });
  const w = worthsOf(b).of([loan]);

  it('costs its interest, over what was owed', () => {
    expect(w.earned('2025-10', '2026-10')).toEqual({ rate: expect.closeTo((500 * 12) / 114500, 10), isYearly: true, since: '2025-10-21' });
    // A value that was typed in wrong doesn't make it cost more.
    const slip = worthsOf({ ...b, worth: { ...b.worth, '2026-10': { '$ loan': -109000 } } }).of([loan]);
    expect(slip.earned('2025-10', '2026-10')!.rate).toBeCloseTo((500 * 12) / 114500, 10);
    expect(w.earned('2026-10', '2026-10')).toBeUndefined();
    expect([w.added('2025-10', '2026-10'), w.growth('2025-10', '2026-10')]).toEqual([12000, 0]);
  });

  it('says itself what was paid while the bank rows of a month aren’t here', () => {
    expect([w.added('2026-10', '2026-11'), w.added('2026-11', '2026-12')]).toEqual([1000, 1000]);
    const more = worthsOf({ ...b, worth: { ...b.worth, '2026-12': { '$ loan': -104000 } } }).of([loan]);
    expect([more.added('2026-11', '2026-12'), more.growth('2026-11', '2026-12')]).toEqual([3000, 0]);
  });

  it('goes on costing the interest in the plan', () => {
    // 480 a month, over what is owed at the start of each month: 106,000 at first and 95,000 at last.
    expect(w.earned('2026-12', '2027-12')!.rate).toBeCloseTo((480 * 12) / 100500, 10);
    expect(w.worth('2027-02')).toBe(-104000);
  });
});
