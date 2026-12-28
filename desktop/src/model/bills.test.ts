import { describe, expect, it } from 'vitest';
import { statementFolder } from '../sample/files';
import { loadedBook } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { billsOf, choicesOf, comingUp, datesOf, dropBill, keepBill, paidIn, takeBack, typeBalance, weeksOf, type Bill } from './bills';
import { emptyBook, makeTxn, readBook, writeBook, type Book } from './book';
import { addDays } from './dates';
import { readFile } from './statements';
import { takeIn } from './work';

/** An account with these rows, and what the bank says is in it on a day. */
function bookWith(rows: [date: string, who: string, note: string, amount: number][], asOf: string, amount = 1000): Book {
  const all = rows.map(([date, who, note, n], i) => makeTxn('account', [date.replace(/-/g, '/'), `9${i}`, 'X', '', who, note, n.toFixed(2)], { category: 'x' }));
  return { ...emptyBook(), rows: all, statements: [{ file: 'a.csv', kind: 'account', account: '1', from: rows[0]?.[0] ?? asOf, to: asOf, balance: { amount, asOf }, count: all.length, fresh: all.length, sum: 0, added: asOf }] };
}
const on = (who: string, amount: number, ...dates: string[]) => dates.map((d): [string, string, string, number] => [d, who, '', amount]);
const shown = (b: Book) => billsOf(b).map((x) => [x.name, x.every, x.date, x.amount]);

describe('finding bills in the bank rows', () => {
  it('finds everything that comes back in the made-up year', () => {
    const book = takeIn(loadedBook(), statementFolder(fakeRows()).flatMap((f) => readFile(f.name, f.bytes)), '2027-01-02T09:00:00Z');
    const all = billsOf(book).filter((b) => b.kind === 'account');
    expect(all.filter((b) => b.name === 'Sample Employer').map((b) => [b.every, b.date.slice(8), b.amount])).toEqual([['month', '01', 6200], ['month', '15', 6200]]);
    expect(all.find((b) => b.name === 'Town Council')).toMatchObject({ every: 'month', date: '2026-12-12', amount: -310, isRough: false });
    expect(all.find((b) => b.name === 'City Power')).toMatchObject({ every: 'month', isRough: true });
    // What came to an end isn't there any more.
    expect(all.some((b) => /Gym|Flatmate/.test(b.name))).toBe(false);
  });

  it('tells how often, also when a weekend put it off', () => {
    expect(shown(bookWith(on('Loan', -200, '2026-09-04', '2026-09-18', '2026-10-02', '2026-10-16'), '2026-10-20'))).toEqual([['Loan', 'twoWeeks', '2026-10-16', -200]]);
    expect(shown(bookWith(on('Gym', -30, '2026-07-03', '2026-07-31', '2026-08-28', '2026-09-25'), '2026-10-01'))).toEqual([['Gym', 'fourWeeks', '2026-09-25', -30]]);
    expect(shown(bookWith(on('Rent', -900, '2026-07-05', '2026-08-05', '2026-09-07', '2026-10-05'), '2026-10-10'))).toEqual([['Rent', 'month', '2026-10-05', -900]]);
    expect(shown(bookWith(on('Rates', -800, '2026-02-27', '2026-05-29', '2026-08-31'), '2026-10-10'))[0].slice(0, 2)).toEqual(['Rates', 'quarter']);
    expect(shown(bookWith(on('Bonus', 2000, '2025-05-30', '2025-11-28', '2026-05-29'), '2026-10-10'))[0][1]).toBe('halfYear');
    expect(shown(bookWith(on('Insurance', -700, '2025-08-14', '2026-08-14'), '2026-10-10'))[0][1]).toBe('year');
  });

  it('leaves out what comes now and then, and what stopped', () => {
    expect(shown(bookWith(on('Wine shop', -45, '2026-07-05', '2026-07-19', '2026-09-22', '2026-10-01'), '2026-10-10'))).toEqual([]);
    expect(shown(bookWith([...on('Old rent', -900, '2026-04-05', '2026-05-05', '2026-06-05'), ...on('Other', -1, '2026-10-01')], '2026-10-10'))).toEqual([]);
  });

  it('takes the name from the memo when the bank only has a number', () => {
    const rows = ['2026-07-10', '2026-08-10', '2026-09-10'].flatMap((d): [string, string, string, number][] => [[d, 'PMT TO FC01-0001-0000001-00', 'BILL PAYMENT TO Window Cleaner', -45], [addDays(d, 3), 'PMT TO FC02-0002-0000002-00', 'BILL PAYMENT TO Piano', -60]]);
    expect(shown(bookWith([...rows, ...on('D/C FROM SAMPLE LTD', 100, '2026-07-01', '2026-08-01', '2026-09-01')], '2026-09-20')).map((x) => x[0])).toEqual(['Window Cleaner', 'Piano', 'Sample Ltd']);
  });
});

describe('the days that a bill is on', () => {
  const dates = (every: Bill['every'], date: string, after: string, until: string) => datesOf({ every, date }, after, until);
  it('counts on from any of them', () => {
    expect(dates('month', '2026-10-31', '2026-12-31', '2027-03-31')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(dates('twoWeeks', '2026-12-04', '2026-12-18', '2027-01-20')).toEqual(['2027-01-01', '2027-01-15']);
    expect(dates('quarter', '2027-05-10', '2026-11-01', '2027-06-01')).toEqual(['2026-11-10', '2027-02-10', '2027-05-10']);
    expect(dates('halfYear', '2026-05-29', '2026-11-01', '2027-06-01')).toEqual(['2026-11-29', '2027-05-29']);
    expect(dates('once', '2027-01-05', '2027-01-04', '2027-01-05')).toEqual(['2027-01-05']);
    expect(dates('once', '2027-01-05', '2027-01-05', '2027-02-05')).toEqual([]);
  });
});

describe('how low the balance gets', () => {
  const monthly = [...on('Pay', 3000, '2026-08-20', '2026-09-20', '2026-10-20', '2026-11-20'), ...on('Rent', -2500, '2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05')].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const book = bookWith(monthly, '2026-11-30');

  it('goes on from the bank’s balance, day by day', () => {
    const a = comingUp(book, '2027-01-10')!;
    expect(a.coming.map((c) => [c.date, c.bill.name, c.balance])).toEqual([['2026-12-05', 'Rent', -1500], ['2026-12-20', 'Pay', 1500], ['2027-01-05', 'Rent', -1000]]);
    expect(a.lowest).toEqual({ date: '2026-12-05', amount: -1500 });
    expect([a.start, a.others, a.days.length, a.balance.at(-1)]).toEqual([{ date: '2026-11-30', amount: 1000, from: 'statement' }, 0, 42, -1000]);
  });

  it('counts everything else as in a usual month, and not a single big one', () => {
    const more = bookWith([...monthly, ['2026-09-11', 'Shop', '', -100], ['2026-10-17', 'Bakery', '', -100], ['2026-11-13', 'Boat', '', -9000]].sort((a, b) => (a[0] < b[0] ? -1 : 1)) as never, '2026-11-30');
    const a = comingUp(more, '2027-01-10')!;
    expect(a.others).toBe(-100);
    expect(a.balance.at(-1)).toBeCloseTo(-1000 - (100 * 41) / 30.4, 6);
    expect(comingUp(more, '2027-01-10', false)!.balance.at(-1)).toBe(-1000);
  });

  it('expects what is a few days late right away, and forgets what is much later', () => {
    const late = bookWith(monthly.filter(([d]) => d < '2026-11-20'), '2026-11-22');
    expect(comingUp(late, '2026-12-02')!.coming).toMatchObject([{ date: '2026-11-23', isLate: true, bill: { name: 'Pay' } }]);
    const early = bookWith([...monthly.slice(0, -1), ['2026-11-18', 'Pay', '', 3000]], '2026-11-19');
    expect(comingUp(early, '2026-12-02')!.coming).toEqual([]);
  });

  it('goes by a balance that you typed in, until there is a newer statement', () => {
    const typed = typeBalance(book, { date: '2026-12-06', amount: 50 });
    const a = comingUp(typed, '2026-12-31')!;
    expect([a.start, a.coming.map((c) => c.balance)]).toEqual([{ date: '2026-12-06', amount: 50, from: 'you' }, [3050]]);
    expect(comingUp(typeBalance(book, { date: '2026-11-01', amount: 50 }), '2026-12-31')!.start.from).toBe('statement');
    expect(typeBalance(typed, null)).toEqual(book);
    expect(comingUp(emptyBook(), '2026-12-31')).toBeNull();
  });

  it('counts bills the way that you changed them', () => {
    const rent = billsOf(book).find((b) => b.name === 'Rent')!;
    const { amount: _, isRough: _r, kind: _k, last: _l, ...own } = rent;
    const dearer = keepBill(book, { ...own, name: 'Flat', amount: -2600 });
    expect(billsOf(dearer).map((b) => [b.name, b.amount]).sort()).toEqual([['Flat', -2600], ['Pay', 3000]]);
    expect(billsOf(keepBill(dearer, own)).find((b) => b.name === 'Rent')!.amount).toBe(-2500);
    const without = dropBill(dearer, rent);
    expect([billsOf(without).map((b) => b.name), choicesOf(without)]).toEqual([['Pay'], { own: [], not: [rent.match] }]);
    expect(comingUp(without, '2026-12-31')!.others).toBe(-2500);
    expect(takeBack(without, rent.match!)).toEqual(book);
    const roof = keepBill(book, { id: 'r', name: 'Roof', every: 'once', date: '2026-12-10', amount: -400 });
    expect(comingUp(roof, '2026-12-31')!.lowest).toEqual({ date: '2026-12-10', amount: -1900 });
    expect(readBook(writeBook(roof)).bills).toEqual(roof.bills);
    expect(dropBill(roof, { id: 'r' })).toEqual(book);
  });
});

describe('the month as a calendar', () => {
  it('has whole weeks from Monday, with the days of other months empty', () => {
    // January 2027 begins on a Friday, and February 2027 is four whole weeks.
    const january = weeksOf('2027-01');
    expect([january.length, january[0], january[4]]).toEqual([5, [null, null, null, null, '2027-01-01', '2027-01-02', '2027-01-03'], ['2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28', '2027-01-29', '2027-01-30', '2027-01-31']]);
    expect([weeksOf('2027-02').length, weeksOf('2027-02').flat().includes(null)]).toEqual([4, false]);
    expect([weeksOf('2026-11').length, weeksOf('2026-11').at(-1)]).toEqual([6, ['2026-11-30', null, null, null, null, null, null]]);
  });

  it('has the bills that were paid already on the day and for the amount that they were', () => {
    const book = bookWith([...on('Rent', -900, '2026-07-05', '2026-08-05', '2026-09-07', '2026-10-05'), ...on('Wine shop', -45, '2026-09-22')], '2026-10-10');
    expect(paidIn(book, '2026-09').map((p) => [p.date, p.bill.name, p.amount])).toEqual([['2026-09-07', 'Rent', -900]]);
    expect(paidIn(book, '2026-11')).toEqual([]);
    // What you say isn't a bill isn't there either.
    expect(paidIn(dropBill(book, billsOf(book)[0]), '2026-09')).toEqual([]);
  });
});
