import { describe, expect, it } from 'vitest';
import { emptyBook, makeTxn, type Book, type PlanColumn } from '../model/book';
import { monthRange } from '../model/dates';
import type { Entry } from '../model/entry';
import { figuresOf } from '../model/figures';
import { worthsOf, type Holding } from '../model/holdings';
import { holdingBlocks, WEALTH, type Show } from '../model/holdingsTable';
import { holdingSays, timeText, type Row } from './holdingWords';

const row = (date: string, category: string, amount: number) => ({ ...makeTxn('account', [date.replace(/-/g, '/'), date + category, 'PAYMENT', '', 'Somebody', category, amount.toFixed(2)]), category, by: 'you' as const });
const plan: PlanColumn[] = [
  { key: 'fund', name: 'Fund', income: false },
  { key: 'loan', name: 'Loan', income: false },
  { key: 'interest', name: 'Interest', income: false },
];
const holdings: Holding[] = [
  { key: '$ fund', name: 'Index fund', is: 'investment', paid: ['fund'], rate: 0.12 },
  { key: '$ gold', name: 'Gold', is: 'investment' },
  { key: '$ loan', name: 'House loan', is: 'loan', paid: ['loan'], interest: 'interest' },
  { key: '$ card', name: 'Card', is: 'loan' },
  { key: '$ everyday', name: 'Everyday', is: 'account' },
  { key: '$ usd', name: 'USD', is: 'rate' },
];
/** In that order. Nothing was typed in for April. */
const values: Record<string, (Entry | null)[]> = {
  '2025-12': [1000, 500, -9000, -100, 700, 0.6],
  '2026-01': [1150, 500, -8900, -150, 400, null],
  '2026-02': [1200, 480, -8900, -150, 400, 0.58],
  '2026-03': [1150, 480, -9100, -50, 650, null],
  '2026-05': [1300, 480, -9000, -50, 600, null],
};
/** What went to the fund, the loan and its interest. */
const paid = { '2026-01': [-100, -100, -40], '2026-02': [-100, 0, -40], '2026-03': [50, 0, -40], '2026-04': [-50, -100, -40], '2026-05': [-100, -100, -40] };
const book: Book = {
  ...emptyBook(),
  plan,
  holdings,
  worth: Object.fromEntries(Object.entries(values).map(([m, all]) => [m, Object.fromEntries(all.flatMap((v, i) => (v === null ? [] : [[holdings[i].key, v]])))])),
  rows: Object.entries(paid).flatMap(([m, all]) => all.flatMap((n, i) => (n ? [row(`${m}-10`, plan[i].name, n)] : []))),
  google: { file: '', loaded: '', tab: '', blocks: {}, doubles: [], rates: { bought: {}, rate: {} }, plan: { tab: '', over: '2026-05', columns: {}, rows: {} } },
  forecast: Object.fromEntries(monthRange('2026-06', '2027-12').map((m): [string, Record<string, number>] => [m, m < '2026-08' ? { fund: 100, loan: 200, interest: 40 } : {}])),
  expect: { '2026-07': { '$ fund': 2000 } },
};
const f = figuresOf(book);
const w = worthsOf(book, f);

const month = (when: string): Row => ({ is: 'month', when, ahead: when > w.last });
const year = (when: string): Row => ({ is: 'year', when });
/** What the cell of a column says, by its key or its heading. */
function says(r: Row, of: string, show: Show = 'worth', b: Book = book): string {
  const [figures, worths] = b === book ? [f, w] : [figuresOf(b), worthsOf(b)];
  const column = holdingBlocks(b, worths, { shows: [show], folded: new Set(), months: worths.months, all: true }).flatMap((x) => x.columns).find((c) => c.key === of || c.heading === of)!;
  const { figure, says: text, more } = holdingSays(b, worths, figures, r, column);
  return [figure, text, more].filter(Boolean).join(' | ');
}

describe('what a value says', () => {
  it('tells what was paid in from growth', () => {
    expect(says(month('2026-01'), '$ fund')).toBe('$1,150.00 | Up $150 in a month: $100 paid in and $50 growth | Fund in Planning goes into it');
    expect(says(month('2026-02'), '$ fund')).toMatch(/^\$1,200.00 \| Up \$50 in a month: \$100 paid in and \$50 lost \|/);
    expect(says(month('2026-03'), '$ fund')).toMatch(/^\$1,150.00 \| Down \$50 in a month, all taken out \|/);
    expect(says(month('2026-02'), '$ gold')).toBe('$480.00 | Down $20 in a month, all lost | Nothing in Planning goes into it, so every change counts as growth');
    expect(says(month('2026-03'), '$ gold')).toMatch(/^\$480.00 \| No change in a month \|/);
  });

  it('has the return of a whole year', () => {
    // 1% a month comes to 12.7% in a year.
    expect(says(year('2027'), '$ fund')).toMatch(/^\$2,368.61 \| Up \$267 in 2027, all growth \| 12\.7% return in 2027\. Fund in Planning goes into it$/);
    expect(says(year('2025'), '$ fund')).not.toMatch(/return/);
  });

  it('says where the first value and a missing one come from', () => {
    expect(says(month('2025-12'), '$ fund')).toBe('$1,000.00 | Its first value, which counts as paid in | Fund in Planning goes into it');
    expect(says(month('2026-04'), '$ fund')).toBe('$1,211.50 | No value typed in for April, so it goes on from the month before | Fund in Planning goes into it');
    expect(says(month('2025-11'), '$ fund')).toBe('No value for this month');
  });

  it('explains a value that nobody types in like a forecast', () => {
    const put: Holding = { key: '$ put', name: 'Put in', is: 'apart', plus: 20 };
    const b = { ...book, holdings: [...holdings, put], worth: { ...book.worth, '2025-12': { ...book.worth['2025-12'], '$ put': 100 } } };
    expect([says(month('2026-01'), '$ put', 'worth', b), says(month('2026-05'), '$ put', 'worth', b)]).toEqual([
      '$120.00 | No value typed in for January, so it goes on from the month before | $20 goes into it every month',
      '$200.00 | $180 the month before and $20 paid in | $20 goes into it every month',
    ]);
  });

  it('says why money counts in another month than the one it moved in', () => {
    const worth = (february: number, march: number) => ({ ...book.worth, '2026-02': { ...book.worth['2026-02'], '$ fund': february }, '2026-03': { ...book.worth['2026-03'], '$ fund': march } });
    const out = { ...book, worth: worth(600, 550), rows: [...book.rows, row('2026-02-24', 'Fund', 600)] };
    expect(says(month('2026-02'), '$ fund', 'worth', out)).toBe('$600.00 | Down $550 in a month: $500 taken out and $50 lost | The $600 of 24 February counts here, because this value is already without it');
    const into = { ...book, worth: worth(1200, 2150), rows: [...book.rows, row('2026-02-18', 'Fund', -1000)] };
    expect(says(month('2026-03'), '$ fund', 'worth', into)).toBe('$2,150.00 | Up $950 in a month, all paid in | The $1,000 of 18 February counts here, because the value before it didn’t have it yet');
    const typed: Book = { ...book, plan: [...plan, { key: '# work', name: 'Work', income: false, holds: 'typed' }], holdings: holdings.map((h) => (h.key === '$ fund' ? { ...h, paid: ['fund', '# work'] } : h)), worth: worth(1200, 2150), typed: { '2026-02': { '# work': 1000 } } };
    expect(says(month('2026-03'), '$ fund', 'worth', typed)).toMatch(/\| The \$1,000 of February counts here, because the value before it didn’t have it yet$/);
  });

  it('says that payments are still the forecast until the bank rows are here', () => {
    const june: Book = { ...book, worth: { ...book.worth, '2026-06': { '$ fund': 1420 } } };
    expect(says({ is: 'month', when: '2026-06', ahead: false }, '$ fund', 'worth', june)).toBe('$1,420.00 | Up $120 in a month: $100 paid in and $20 growth | June’s payments are still the forecast. Fund in Planning goes into it');
  });

  it('says what a loan was paid off, or that more is owed', () => {
    expect(says(month('2026-01'), '$ loan')).toBe('−$8,900.00 | $100 paid off in a month, besides $40 interest | Loan in Planning pays it off');
    expect(says(month('2026-02'), '$ loan')).toMatch(/\| The same as the month before \|/);
    expect(says(month('2026-03'), '$ loan')).toMatch(/\| \$200 more owed than the month before \|/);
    expect(says(month('2026-01'), '$ card')).toBe('−$150.00 | $50 more owed than the month before');
    expect(says(month('2026-01'), 'loan total')).toBe('−$9,050.00 | $50 less owed than the month before');
  });

  it('counts an account and an exchange rate for what they are', () => {
    expect(says(month('2026-01'), '$ everyday')).toBe('$400.00 | Down $300 in a month');
    expect(says(month('2026-02'), '$ usd')).toBe('0.5800 | What one New Zealand dollar buys in USD');
    expect(says(month('2026-03'), '$ usd')).toBe('No rate for this month, so the last one before it counts');
  });
});

describe('what a value from prices says', () => {
  it('says so, until something else is typed', () => {
    const priced = { '2026-05': { '$ gold': { n: 480 }, '$ usd': { n: 0.57 } } };
    const b: Book = { ...book, priced, worth: { ...book.worth, '2026-05': { ...book.worth['2026-05'], '$ usd': 0.57 } } };
    expect(says(month('2026-05'), '$ gold', 'worth', b)).toMatch(/\| Filled in from the prices of that day\. Nothing in Planning/);
    expect(says(month('2026-05'), '$ usd', 'worth', b)).toBe('0.5700 | What one New Zealand dollar buys in USD | Filled in from the prices of that day');
    expect(says(month('2026-05'), '$ gold')).not.toContain('prices');
    const typed: Book = { ...b, priced: { '2026-05': { '$ gold': { n: 500 } } } };
    expect(says(month('2026-05'), '$ gold', 'worth', typed)).not.toContain('prices');
  });
});

describe('what a forecast says', () => {
  it('is how it comes about', () => {
    expect(says(month('2026-06'), '$ fund')).toBe('$1,413.00 | $1,300 the month before, $13 growth at 12.0% a year and $100 paid in | Fund in Planning goes into it');
    expect(says(month('2026-06'), '$ loan')).toBe('−$8,800.00 | −$9,000 the month before and $200 paid off | Loan in Planning pays it off');
    expect(says(month('2026-06'), '$ gold')).toMatch(/^\$480.00 \| The same as the month before \|/);
  });

  it('is what it would be, beside what was typed in', () => {
    expect(says(month('2026-07'), '$ fund')).toBe('$2,000.00 | Typed in | Its forecast is $1,527');
  });
});

describe('what the totals say', () => {
  it('is what they are made of', () => {
    expect(says(month('2026-01'), WEALTH)).toBe('−$7,000.00 | Down $100 in a month: $150 from investments, $50 from loans and cards and −$300 from accounts');
    expect(says(month('2026-02'), 'investment total')).toBe('$1,680.00 | Up $30 in a month: $100 paid in and $70 lost');
    expect(says(month('2026-02'), 'Added')).toBe('$100.00 | Paid into your investments since the month before | Index fund $100');
    expect(says(month('2026-02'), 'Growth')).toBe('−$70.00 | How much more they are worth than the month before, besides what was paid in | Index fund −$50 and Gold −$20');
  });
});

describe('what was paid in, the gain and the return', () => {
  it('counts what was there at the start as paid in', () => {
    expect(says(month('2026-02'), '$ fund', 'paid')).toBe('$1,200.00 | Paid in up to 21 February 2026 | $1,000 of it is what it was worth on 21 December 2025, when it came into the table');
    expect(says(month('2026-02'), '$ fund', 'gain')).toBe('$0.00 | Worth $1,200, with $1,200 paid in');
    expect(says({ is: 'paid', when: '' }, '$ fund')).toMatch(/^\$1,300.00 \| Paid in up to 21 May 2026 \|/);
    expect(says({ is: 'gain', when: '' }, '$ fund')).toBe('$0.00 | Worth $1,300, with $1,300 paid in');
  });

  it('is what it grew, as long as there is less than a year', () => {
    expect(says({ is: 'all', when: '' }, '$ gold')).toBe('−4.0% | in all since 21 December 2025, which is less than a year | $500 paid in and $480 at the end');
  });

  it('is left out when it would say little', () => {
    // It made 160 before all of it was sold but for that.
    const sold = { ...book, worth: Object.fromEntries(Object.keys(values).map((m, i) => [m, { '$ fund': [1000, 150, 150, 150, 160][i] }])), rows: [row('2026-01-10', 'Fund', 1000)] };
    expect(says({ is: 'all', when: '' }, '$ fund', 'worth', sold)).toBe('No percentage, because hardly anything was in it for most of that time | $160 at the end');
    expect(says(month('2026-05'), '$ fund', 'rate', sold)).toMatch(/^No percentage/);
  });

  it('is what a loan costs', () => {
    // 200 in five months, in which 8,980 was owed on average.
    expect(says({ is: 'all', when: '' }, '$ loan')).toBe('5.3% | a year: the interest since 21 December 2025, as a part of what you owed | $200 interest');
  });

  it('asks for the growth that isn’t there, and only of what can grow', () => {
    const expected: Row = { is: 'expected', when: '' };
    expect(says(expected, '$ fund')).toBe('12.0% | What you expect it to grow in a year | Its forecasts go by this');
    expect(says(expected, '$ gold')).toMatch(/^Type how much you expect it to grow in a year/);
    expect(says(expected, '$ loan')).toBe('');
  });
});

describe('the time of a row', () => {
  it('is the day of its values', () => {
    expect([month('2026-05'), month('2026-06'), year('2025'), year('2026'), { is: 'all', when: '' } as Row].map((r) => timeText(book, w, r))).toEqual(['21 May 2026', '21 June 2026, forecast', 'End of 2025', 'End of 2026, forecast', 'Return a year, so far']);
    expect(timeText({ ...book, days: { '2026-05': 19 } }, w, month('2026-05'))).toBe('19 May 2026');
  });
});
