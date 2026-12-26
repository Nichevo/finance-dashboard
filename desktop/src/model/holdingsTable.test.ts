import { describe, expect, it } from 'vitest';
import { FAKE_HOLDINGS } from '../sample/holdings';
import { loadedBook } from '../sample/loaded';
import type { Book } from './book';
import { addMonths } from './dates';
import { hiddenHoldings } from './holdingEdit';
import { worthsOf } from './holdings';
import { columnId, holdingAt, holdingBlocks, holdingColour, keyIn, SHOWS, summaryAt, WEALTH, type HoldingOptions, type Show } from './holdingsTable';
import { KEPT, rowsFrom, type TableRow } from './planTable';

const book = loadedBook();
const w = worthsOf(book);
const hidden = hiddenHoldings(book, w);
const blocks = (more: Partial<HoldingOptions> = {}, b: Book = book) => holdingBlocks(b, w, { shows: ['worth'], folded: new Set(), months: w.months, hidden, ...more });
const names = (more?: Partial<HoldingOptions>) => blocks(more).map((b) => [b.name, ...b.columns.map((c) => c.heading)].join(' | '));
const column = (key: string, show: Show = 'worth') => blocks({ shows: [show], all: true }).flatMap((b) => b.columns).find((c) => c.key === key)!;
const month = (when: string): TableRow => ({ is: 'month', when, ahead: when > w.last });
const year = (when: string): TableRow => ({ is: 'year', when });

describe('the columns', () => {
  it('stand in blocks: your wealth, what it is made of, and what doesn’t count in it', () => {
    expect(names()).toEqual([
      'Totals | Wealth',
      'Investments | Total | Added | Growth | Return, 12 months | Retirement fund | Index fund | Bonus saver | US shares',
      'Loans and cards | Total | Credit card | House loan',
      'Accounts | Total | Everyday - 21st | Wise',
      'End of the month | Everyday',
      'For later | Put in | Worth',
      'Exchange rates | USD | AUD',
    ]);
  });

  it('are the ones that can have gained or returned something, when that is what they show', () => {
    const investments = 'All of them | Retirement fund | Index fund | Bonus saver | US shares';
    for (const show of ['paid', 'gain'] as const) expect(names({ shows: [show] })).toEqual(['Totals | Wealth', `Investments | ${investments}`]);
    // Nobody knows what the card costs.
    expect(names({ shows: ['rate'] })).toEqual(['Totals | Wealth', `Investments | ${investments}`, 'What loans cost | House loan']);
  });

  it('fold away behind the total, and leave out what is hidden, which still counts', () => {
    expect(names({ folded: new Set(['investment', 'account', WEALTH]) }).slice(0, 4)).toEqual(['Totals | Wealth', 'Investments | Total', 'Loans and cards | Total | Credit card | House loan', 'Accounts | Total']);
    expect(blocks()[1].columns[0].also).toEqual(['Old fund']);
    expect(blocks({ months: w.months.filter((m) => m >= '2026-01') })[1].columns[0].also).toBeUndefined();
    const all = blocks({ all: true })[1].columns;
    expect(all.find((c) => c.name === 'Old fund')).toMatchObject({ hidden: 'old' });
    expect(all[0].also).toBeUndefined();
    expect(blocks()[1].columns[0].sums.worth('2025-10')).toBe(all[0].sums.worth('2025-10'));
  });

  it('can stay in view: then they come first, with their own colour, and are nowhere else', () => {
    const [fund, card] = ['Index fund', 'Credit card'].map((n) => book.holdings.find((h) => h.name === n)!.key);
    const all = blocks({ kept: [card, WEALTH, fund] });
    expect([all[0].key, all[0].columns.map((c) => c.name)]).toEqual([KEPT, ['Credit card', 'Wealth', 'Index fund']]);
    const ids = (some: typeof all) => some.flatMap((b) => b.columns.map((c) => c.id)).sort();
    expect(ids(all)).toEqual(ids(blocks()));
    const colours = (some: typeof all) => Object.fromEntries(some.flatMap((b) => b.columns.map((c) => [c.id, c.colour ?? holdingColour(b)])));
    expect(colours(all)).toEqual(colours(blocks()));
    const putIn = blocks().find((b) => b.name === 'End of the month')!.columns[0];
    const apart = blocks({ kept: [putIn.key] });
    expect([apart[0].columns[0].heading, colours(apart)]).toEqual(['Everyday (End of the month)', colours(blocks())]);
    expect(names({ kept: ['gone'] })).toEqual(names());
  });

  it('stay in view when their block folds, and a total there still opens it', () => {
    const [total, ...others] = blocks({ kept: ['investment total'], folded: new Set(['investment']) });
    expect(total.columns[0]).toMatchObject({ heading: 'Investments', folds: { key: 'investment', open: false } });
    expect(others.some((b) => b.key === 'investment')).toBe(false);
    expect(blocks({ kept: ['investment total'] })[0].columns[0].folds).toEqual({ key: 'investment', open: true });
    const both = blocks({ shows: ['worth', 'rate'], kept: ['investment total'] })[0].columns;
    expect(both.map((c) => [c.show, !!c.folds])).toEqual([['worth', true], ['rate', false]]);
  });

  it('stand side by side when more than one figure is asked for, in their own order', () => {
    const all = (more: Partial<HoldingOptions>) => blocks(more).map((b) => [b.name, ...b.columns.map((c) => `${c.heading} ${c.show}`)].join(' | '));
    expect(all({ shows: ['rate', 'gain'] })).toEqual([
      'Totals | Wealth worth',
      `Investments | ${['All of them', 'Retirement fund', 'Index fund', 'Bonus saver', 'US shares'].map((n) => `${n} gain | ${n} rate`).join(' | ')}`,
      'What loans cost | House loan rate',
    ]);
    const both = all({ shows: ['worth', 'paid'] });
    expect(both[1]).toMatch(/^Investments \| Total worth \| Total paid \| Added worth \| Growth worth \| Return, 12 months worth \| Retirement fund worth \| Retirement fund paid \|/);
    // Only investments have money paid in to compare. The rest is there with what it is worth.
    expect(both.slice(2)).toEqual(all({ shows: ['worth'] }).slice(2));
    const loans = blocks({ shows: ['worth', 'rate'] }).find((b) => b.key === 'loan')!;
    expect(loans.columns.map((c) => [c.heading, c.show, c.leads, c.earns])).toEqual([
      ['Total', 'worth', true, undefined],
      ['Credit card', 'worth', true, undefined],
      ['House loan', 'worth', true, 'costs'],
      ['House loan', 'rate', false, 'costs'],
    ]);
    // The return of all of them is in the total then, and not a second time.
    expect(blocks({ shows: ['worth', 'rate'] })[1].columns.map((c) => c.is)).not.toContain('return');
  });

  it('have an id of their own, and fold to every figure of the total', () => {
    const wide = blocks({ shows: [...SHOWS] });
    const ids = wide.flatMap((b) => b.columns.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(wide[1].columns.filter((c) => c.key === '$ index fund').map((c) => [keyIn(c.id), c.show, c.leads])).toEqual(SHOWS.map((s, i) => ['$ index fund', s, !i]));
    expect(blocks({ shows: [...SHOWS], folded: new Set(['investment']) })[1].columns.map((c) => c.id)).toEqual(SHOWS.map((s) => columnId('investment total', s)));
    expect(wide[1].columns.filter((c) => c.also).map((c) => c.id)).toEqual(['worth investment total']);
  });

  it('aren’t there without anything to show', () => {
    expect(holdingBlocks({ ...book, holdings: [] }, w, { shows: ['worth'], folded: new Set(), months: [] })).toEqual([]);
    const one = { ...book, holdings: book.holdings.filter((h) => h.name === 'Wise') };
    expect(holdingBlocks(one, worthsOf(one), { shows: ['worth'], folded: new Set(), months: [] }).map((b) => [b.name, b.folds, b.columns.length])).toEqual([['Totals', false, 1], ['Accounts', false, 1]]);
  });
});

describe('the figures', () => {
  it('leave a return out when hardly anything was in it for most of the time', () => {
    const sold: Book = {
      ...book,
      holdings: [{ key: '$ sold', name: 'Sold', is: 'investment', paid: ['# sold'] }],
      plan: [...book.plan, { key: '# sold', name: 'Sold', income: false, holds: 'typed' }],
      typed: { '2026-01': { '# sold': -12000 } },
      worth: { '2025-12': { '$ sold': 10000 }, '2026-01': { '$ sold': 100 }, '2026-12': { '$ sold': 120 } },
    };
    const now = worthsOf(sold);
    const [c] = holdingBlocks(sold, now, { shows: ['rate'], folded: new Set(), months: now.months }).at(-1)!.columns.slice(-1);
    expect(holdingAt(now, { is: 'year', when: '2026' }, c)).toEqual({ n: undefined, as: 'percent', isThin: true });
  });

  const at = (show: Show, row: TableRow, key: string) => holdingAt(w, row, column(key, show)).n;
  const own = (key: string) => w.of(book.holdings.filter((h) => h.key === key));

  it('are what it was worth in a month, and at the end of a year', () => {
    expect(at('worth', month('2026-05'), '$ index fund')).toBe(w.at('2026-05', '$ index fund'));
    expect(at('worth', year('2027'), '$ index fund')).toBe(w.at('2027-12', '$ index fund'));
    expect(holdingAt(w, month('2026-05'), column('$ usd'))).toEqual({ n: book.worth['2026-05']['$ usd'], as: 'rate' });
    // Your wealth is always what it is worth.
    expect(at('rate', year('2026'), WEALTH)).toBe(at('worth', month('2026-12'), WEALTH));
  });

  it('are what went in and what it grew in a month or in a year', () => {
    for (const row of [month('2026-05'), year('2026')]) {
      const [added, growth] = [at('worth', row, 'investment added')!, at('worth', row, 'investment growth')!];
      const before = row.is === 'year' ? '2025-12' : '2026-04';
      const after = row.is === 'year' ? '2026-12' : '2026-05';
      const total = column('investment total').sums;
      expect(added + growth).toBeCloseTo(total.worth(after)! - total.worth(before)!, 6);
    }
    expect(at('worth', month('2026-05'), 'investment added')).toBeCloseTo(own('$ index fund').added('2026-04', '2026-05') + 150 + 95, 6);
    // Nothing is known about the time before the first values.
    expect([at('worth', month('2025-10'), 'investment added'), at('worth', month('2025-10'), 'investment growth')]).toEqual([0, 0]);
  });

  it('are everything that was paid in up to then, and what that gained', () => {
    for (const m of ['2025-10', '2026-08', '2027-06']) expect(at('paid', month(m), '$ us shares')! + at('gain', month(m), '$ us shares')!).toBeCloseTo(w.at(m, '$ us shares')!, 6);
    expect(at('paid', year('2026'), '$ bonus saver')).toBe(4100 + 14 * 150);
  });

  it('are the return over the twelve months up to a month, or over the year', () => {
    const twelve = own('$ index fund').earned('2025-12', '2026-12')!.rate;
    expect([at('rate', month('2026-12'), '$ index fund'), at('rate', year('2026'), '$ index fund')]).toEqual([twelve, twelve]);
    expect(at('worth', month('2026-12'), 'investment return')).toBe(at('rate', month('2026-12'), 'investment total'));
    // There is less than a year to go by here.
    expect(holdingAt(w, month('2026-02'), column('$ index fund', 'rate'))).toEqual({ n: expect.any(Number), as: 'percent', since: '2025-10-21' });
    expect(at('rate', month('2025-10'), '$ index fund')).toBeUndefined();
    expect(at('rate', year('2026'), '$ house loan')).toBeGreaterThan(0.03);
  });

  it('have nothing in the line where the forecasts begin', () => {
    const rows = rowsFrom(book, { months: w.months, over: w.last }, { from: '2026-01', folded: new Set(['2028']), totals: true, budgets: false });
    expect(rows.map((r) => r.when).slice(11, 16)).toEqual(['2026-12', '2026', '2027-01', '2027-01', '2027-02']);
    expect(holdingAt(w, rows.find((r) => r.is === 'now')!, column(WEALTH))).toEqual({ as: 'money' });
  });
});

describe('the rows at the bottom', () => {
  const at = (what: Parameters<typeof summaryAt>[1], key: string) => summaryAt(w, what, column(key)).n;

  it('sum up everything so far', () => {
    const some = column('investment total').sums;
    expect([at('paid', 'investment total'), at('gain', 'investment total')]).toEqual([some.added(null, w.last), some.growth(null, w.last)]);
    expect([at('twelve', 'investment total'), at('all', 'investment total')]).toEqual([some.earned(addMonths(w.last, -12), w.last)!.rate, some.earned(null, w.last)!.rate]);
    expect(at('paid', 'investment total')! + at('gain', 'investment total')!).toBeCloseTo(some.worth(w.last)!, 6);
  });

  it('say what a loan costs, and nothing about what earns nothing', () => {
    expect([at('paid', '$ house loan'), at('twelve', '$ house loan')]).toEqual([undefined, expect.closeTo(0.036, 2)]);
    for (const key of [WEALTH, '$ credit card', '$ wise', 'investment added', 'loan total', '$ usd']) for (const what of ['paid', 'gain', 'twelve', 'all'] as const) expect([key, at(what, key)]).toEqual([key, undefined]);
  });

  it('have the growth that is expected, and for all of them together what that comes to', () => {
    expect(at('expected', '$ index fund')).toBe(0.072);
    const investments = book.holdings.filter((h) => h.is === 'investment');
    const all = investments.map((h) => [w.at(w.last, h.key)!, FAKE_HOLDINGS.find((x) => x.name === h.name)!.expected!.a]);
    expect(at('expected', 'investment total')).toBeCloseTo(all.reduce((n, [worth, a]) => n + worth * a, 0) / all.reduce((n, [worth]) => n + worth, 0), 10);
    expect([at('expected', WEALTH), at('expected', '$ house loan'), at('expected', 'loan total')]).toEqual([undefined, undefined, undefined]);
  });
});
