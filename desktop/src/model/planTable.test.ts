import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import type { Book } from './book';
import { figuresOf, type Figures } from './figures';
import { canDrag, dropAt } from './planDrop';
import { enter } from './planEdit';
import { hiddenColumns } from './planHide';
import { blocksOf, cellAt, colourOf, KEPT, lastTwelve, MEASURES, nextTwelve, OTHER, rowsFrom, sumAt, timeOf, TOTALS, UNPLANNED, yearsOf, type Block } from './planTable';
import { shape } from './shape';

const book = loadedBook();
const f = figuresOf(book);
const NONE: ReadonlySet<string> = new Set();
const blocks = (b: Book = book, folded = NONE, g: Figures = figuresOf(b)) => blocksOf(b, g, { folded, months: g.months });
const names = (all: Block[]) => all.map((b) => [b.name, ...b.columns.map((c) => c.name)].join(' | '));

describe('the columns', () => {
  it('stand in blocks: what is about the whole plan first, then income, every group and the rest', () => {
    expect(names(blocks())).toEqual([
      'Totals | Left over | All income | All spending',
      'Percentages and averages | All spending, % of income, that month | All spending, % of income, 6 months | Savings, % of income, that month | Savings, % of income, 6 months | All spending, 12-month average',
      'Expense types | Must-haves | Nice-to-haves | Nice-to-haves, going out',
      'Income | Salary',
      'Home | Home | Loan costs | Loan | Loan interest | Power | Rates | Flatmate share',
      'Food | Food | Groceries | Lunches',
      'Car | Car | Fuel | Parking | Car service',
      'Fun | Fun | Streaming | Software | Hobbies | Outings | Holidays',
      'Life | Life | House | Health | Clothes | Gifts | Gift notes | Pets | Gym',
      'Savings | Savings | Index fund | Bonus saver | Old fund | Fund from work',
      'Other | One-off costs | Comment',
      'Not in totals | Transfers',
    ]);
  });

  it('fold away to their total, a group in a group as well', () => {
    const some = blocks(book, new Set([TOTALS, MEASURES, '= nice-to-haves', '= loan costs', '= food']));
    expect(names(some).slice(0, 6)).toEqual([
      'Totals | Left over', 'Percentages and averages | All spending, % of income, that month', 'Expense types | Must-haves | Nice-to-haves',
      'Income | Salary', 'Home | Home | Loan costs | Power | Rates | Flatmate share', 'Food | Food',
    ]);
    expect(some[4].columns[1]).toMatchObject({ total: true, open: false, depth: 1 });
    expect([some[4].columns[0].heading, some[5].columns[0].heading]).toEqual(['Total', 'Food']);
  });

  it('have a colour for each group', () => {
    const all = blocks();
    expect(all.map((_, i) => colourOf(all, i))).toEqual(['grey', 'grey', 'grey', 'income', 'c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'grey', 'grey']);
  });

  it('are out of sight when they are hidden, and their total says that it counts them', () => {
    const some = (all: boolean, months = f.months) => blocksOf(book, f, { folded: NONE, months, hidden: hiddenColumns(book, f), all })[4].columns;
    expect(some(false).map((c) => c.name)).toEqual(['Home', 'Loan costs', 'Loan', 'Loan interest', 'Power', 'Rates']);
    expect(some(false)[0].also).toEqual(['Flatmate share']);
    // Not when it has nothing in the months that are shown.
    expect(some(false, ['2026-11'])[0].also).toBeUndefined();
    expect(some(true).at(-1)).toMatchObject({ name: 'Flatmate share', hidden: 'old' });
    expect(some(true)[0].also).toBeUndefined();
  });

  it('put an expense type inside another one when its name starts with that, and leave out what they all start with', () => {
    const b = shape(book, [
      { do: 'rename', key: '= must-haves', name: 'Expenses - Needs' },
      { do: 'rename', key: '= nice-to-haves', name: 'Expenses - Wants' },
      { do: 'rename', key: '= nice-to-haves, going out', name: 'Expenses - Wants - Going out' },
      { do: 'add', key: '= needless', name: 'Needless', is: 'type', income: false, under: '= all spending' },
    ]);
    const types = blocks(b)[2].columns;
    expect(types.map((c) => [c.heading, c.depth, c.open])).toEqual([['Needs', 0, undefined], ['Wants', 0, true], ['Wants - Going out', 1, undefined], ['Needless', 0, undefined]]);
  });

  it('say which of them no total counts', () => {
    expect(blocks().flatMap((b) => b.columns).filter((c) => c.uncounted).map((c) => c.name)).toEqual(['Fund from work', 'Transfers']);
  });
});

describe('columns that stay in view', () => {
  const having = (kept: string[], folded: string[] = [], more = {}) => blocksOf(book, f, { folded: new Set(folded), months: f.months, kept, ...more });
  const names = (all: Block[]) => all.flatMap((b) => b.columns.map((c) => c.name));
  const colours = (all: Block[]) => new Map(all.flatMap((b, i) => b.columns.map((c) => [c.name, c.colour ?? colourOf(all, i)] as const)));

  it('come first in the order that was chosen, and are nowhere else', () => {
    const all = having(['hobbies', '= left over']);
    expect([all[0].key, names(all).slice(0, 2)]).toEqual([KEPT, ['Hobbies', 'Left over']]);
    expect([...names(all)].sort()).toEqual([...names(blocks())].sort());
    expect(all.every((b, i) => b.columns.length && b.columns.every((c) => c.block === i))).toBe(true);
  });

  it('keep their colour, and so do all the others', () => {
    for (const folded of [[], ['= home']]) expect(colours(having(['= home', 'fuel', '= left over'], folded))).toEqual(colours(blocks(book, new Set(folded))).set('Fuel', 'c2'));
  });

  it('stay when their group folds away, and a kept total can still open it', () => {
    expect(names(having(['fuel'], ['= car'])).slice(0, 1)).toEqual(['Fuel']);
    const folded = having(['= car'], ['= car']);
    expect([folded[0].columns[0].heading, folded[0].columns[0].open, folded.some((b) => b.key === '= car')]).toEqual(['Car', false, false]);
    expect(having(['= car'])[0].columns[0].open).toBe(true);
    expect(having(['= left over'], [TOTALS])[1].columns.map((c) => c.name)).toEqual([blocks()[0].columns[1].name]);
  });

  it('can be a percentage, and what isn’t there leaves no block behind', () => {
    const share = blocks()[1].columns[0];
    expect(having([share.key])[0].columns[0]).toMatchObject({ key: share.key, measure: share.measure });
    expect(having(['nothing like it'])).toEqual(blocks());
    expect(having(['fuel'], [], { hidden: new Map([['fuel', 'chosen']]) })[0].key).toBe(TOTALS);
  });

  it('don’t get in the way of dragging the others', () => {
    const all = having(['= food', 'hobbies']);
    const col = (name: string) => names(all).indexOf(name);
    expect([canDrag(book.plan, all, col('Food'), false), dropAt(book.plan, all, { col: col('Fuel'), band: false }, col('Food'), false)]).toEqual([false, null]);
    expect(dropAt(book.plan, all, { col: col('Fuel'), band: false }, col('Groceries'), true)).toMatchObject({ change: { under: '= food', after: 'groceries' }, line: col('Groceries') + 1 });
  });
});

describe('the rows', () => {
  const rows = (from: string, more: { folded?: string[]; totals?: boolean; budgets?: boolean } = {}, b = book) =>
    rowsFrom(b, f, { from, folded: new Set(more.folded), totals: more.totals ?? true, budgets: more.budgets ?? true }).map((r) => (r.is === 'month' ? `${r.when}${r.ahead ? ' ahead' : ''}` : `${r.is} ${r.when}`));

  it('go on past the end of the year, with a total and a budget for each', () => {
    const all = rows('2026-10');
    expect(all.slice(0, 8)).toEqual(['2026-10', '2026-11', 'now 2026-12', '2026-12 ahead', 'year 2026', 'budget 2026', 'left 2026', '2027-01 ahead']);
    expect(all.slice(-3)).toEqual(['2028-11 ahead', '2028-12 ahead', 'year 2028']);
  });

  it('can be without year totals and without budgets', () => {
    expect(rows('2026-10', { totals: false }).slice(3, 7)).toEqual(['2026-12 ahead', 'budget 2026', 'left 2026', '2027-01 ahead']);
    expect(rows('2026-10', { budgets: false }).slice(3, 6)).toEqual(['2026-12 ahead', 'year 2026', '2027-01 ahead']);
    expect(rows('2026-01', { totals: false, budgets: false })).toHaveLength(37);
  });

  it('fold away to one line for a year, which is always there', () => {
    expect(rows('2026-01', { folded: ['2026', '2027', '2028'], totals: false, budgets: false })).toEqual(['year 2026', 'now 2027-01', 'year 2027', 'year 2028']);
  });

  it('have one line between what happened and the forecasts, and none without a past', () => {
    expect(rows('2025-01').filter((r) => r.startsWith('now'))).toEqual(['now 2026-12']);
    expect(rows('2027-01').filter((r) => r.startsWith('now'))).toEqual([]);
    expect((['2025', '2026', '2027'] as const).map((when) => timeOf(f, { is: 'year', when }))).toEqual(['past', 'both', 'ahead']);
    expect(cellAt(book, f, { is: 'now', when: '2026-12' }, { key: 'fuel', income: false })).toBeUndefined();
  });

  it('have a budget to type into for this year and the next one, before there is any', () => {
    const none = { ...book, entered: Object.fromEntries(Object.entries(book.entered).filter(([when]) => when.length > 4)) };
    const folded = ['2025', '2026', '2027', '2028'];
    expect(rows('2025-01', { folded }, none)).toEqual(['year 2025', 'year 2026', 'budget 2026', 'now 2027-01', 'year 2027', 'budget 2027', 'year 2028']);
    expect(rows('2025-01', { folded }, enter(none, [{ when: '2028', key: 'fuel', entry: 1500 }])).slice(-3)).toEqual(['year 2028', 'budget 2028', 'left 2028']);
  });

  it('know the years, and the twelve months on either side', () => {
    expect(yearsOf(f)).toEqual(['2025', '2026', '2027', '2028']);
    expect([lastTwelve(f)[0], lastTwelve(f)[11], nextTwelve(f)[0], nextTwelve(f)[11]]).toEqual(['2025-12', '2026-11', '2026-12', '2027-11']);
  });

  it('have what is left of a budget: less spent than planned is good, and more earned is too', () => {
    const at = (is: 'year' | 'budget' | 'left', key: string, income = false) => cellAt(book, f, { is, when: '2027' }, { key, income })!;
    expect(at('left', 'groceries')).toBeCloseTo(7200 - at('year', 'groceries'), 6);
    expect(at('left', 'salary', true)).toBeCloseTo(at('year', 'salary') - 151500, 6);
    expect(at('budget', '= food')).toBe(9800);
    expect(cellAt(book, f, { is: 'left', when: '2028' }, { key: 'fuel', income: false })).toBeUndefined();
    expect(cellAt(book, f, { is: 'month', when: '2027-01', ahead: true }, { key: 'hobbies', income: false })).toBe(45);
  });

  it('have percentages and averages of their own', () => {
    const [share, , , , average] = blocks()[1].columns;
    const spent = f.sum(lastTwelve(f), '= all spending');
    expect(sumAt(f, lastTwelve(f), share)).toBeCloseTo(spent / f.sum(lastTwelve(f), '= all income'), 6);
    expect([sumAt(f, lastTwelve(f), average), cellAt(book, f, { is: 'month', when: '2026-11', ahead: false }, average)]).toEqual([expect.closeTo(spent / 12, 6), expect.closeTo(spent / 12, 6)]);
  });
});

describe('dragging a heading', () => {
  const all = blocks();
  const columns = all.flatMap((b) => b.columns);
  const col = (name: string) => columns.findIndex((c) => c.name === name);
  const drop = (name: string, over: string, right = false, band = false) => dropAt(book.plan, all, { col: col(name), band }, col(over), right);

  it('puts it in front of the one it is dropped on, or behind it', () => {
    expect(drop('Hobbies', 'Health')).toEqual({ change: { do: 'move', key: 'hobbies', under: '= life', after: 'house' }, line: col('Health'), label: 'Move to Life' });
    expect(drop('Hobbies', 'Health', true)).toEqual({ change: { do: 'move', key: 'hobbies', under: '= life', after: 'health' }, line: col('Health') + 1, label: 'Move to Life' });
    expect(drop('Hobbies', 'Streaming')).toMatchObject({ change: { under: '= fun' }, label: 'Move within Fun' });
    expect(drop('Hobbies', 'Hobbies')).toMatchObject({ change: null, label: 'Stays here' });
    expect(drop('Hobbies', 'Software', true)).toMatchObject({ change: null, label: 'Stays here' });
  });

  it('puts it in the group when it is dropped on the group’s total', () => {
    expect(drop('Hobbies', 'Food')).toEqual({ change: { do: 'move', key: 'hobbies', under: '= food' }, line: col('Food') + 1, label: 'Move to Food' });
    const folded = blocks(book, new Set(['= food']));
    const at = folded.flatMap((b) => b.columns).findIndex((c) => c.name === 'Food');
    expect(dropAt(book.plan, folded, { col: folded.flatMap((b) => b.columns).findIndex((c) => c.name === 'Hobbies'), band: false }, at, false)!.change).toEqual({ do: 'move', key: 'hobbies', under: '= food', after: 'lunches' });
  });

  it('takes it out of its group, and adds one that had none', () => {
    expect(drop('Hobbies', 'One-off costs')).toMatchObject({ change: { do: 'move', key: 'hobbies' }, label: 'Move to Other' });
    expect(drop('Transfers', 'Streaming')).toMatchObject({ change: { do: 'add', key: 'transfers', name: 'Transfers', is: 'category', income: false, under: '= fun' }, label: 'Add to Fun' });
    expect(all[all.length - 1].key).toBe(UNPLANNED);
    expect(all[all.length - 2].key).toBe(OTHER);
  });

  it('keeps income and spending apart, and nothing goes to the totals', () => {
    expect([drop('Hobbies', 'Salary'), drop('Salary', 'Fuel')]).toEqual([null, null]);
    expect(['Left over', 'Savings, % of income, 6 months', 'Must-haves', 'Nice-to-haves, going out'].map((over) => drop('Hobbies', over))).toEqual([null, null, null, null]);
  });

  it('moves whole groups, by their name', () => {
    expect(drop('Fun', 'Groceries', false, true)).toMatchObject({ change: { do: 'move', key: '= fun', after: '= home' }, label: 'Behind Home' });
    expect(drop('Fun', 'Home', false, true)).toMatchObject({ change: { do: 'move', key: '= fun' }, label: 'In front of Home' });
    expect(drop('Fun', 'Outings', false, true)).toMatchObject({ change: null, label: 'Stays here' });
    const moved = shape(book, [drop('Fun', 'Groceries', false, true)!.change!]);
    expect(blocks(moved).slice(4).map((b) => b.name)).toEqual(['Home', 'Fun', 'Food', 'Car', 'Life', 'Savings', 'Other', 'Not in totals']);
  });

  it('isn’t for totals over several groups, and notes stay with their column', () => {
    expect(['Left over', 'Must-haves', 'Nice-to-haves, going out', 'Savings, % of income, 6 months', 'Gift notes'].map((n) => canDrag(book.plan, all, col(n), false))).toEqual([false, false, false, false, false]);
    expect(['Hobbies', 'Loan costs', 'Fun', 'Transfers', 'Salary'].map((n) => canDrag(book.plan, all, col(n), false))).toEqual([true, true, true, true, true]);
    expect([canDrag(book.plan, all, col('Salary'), true), canDrag(book.plan, all, col('Must-haves'), true), canDrag(book.plan, all, col('Groceries'), true)]).toEqual([false, false, true]);
  });
});
