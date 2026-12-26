import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import type { Book } from './book';
import { detailAt, detailBlocks, detailColour, detailOver, goingOn, isWorkedOut, LOOSE } from './detailTable';
import { figuresOf } from './figures';
import { dropDetail } from './planDrop';
import { enter } from './planEdit';
import { hiddenColumns, withShown } from './planHide';
import { KEPT } from './planTable';
import { shape } from './shape';

const book = loadedBook();
const f = figuresOf(book);
const NONE: ReadonlySet<string> = new Set();
const blocks = (b: Book, folded = NONE, all = false) => detailBlocks(b, { folded, hidden: hiddenColumns(b, figuresOf(b)), all });
const headings = (all: ReturnType<typeof blocks>) => all.map((x) => `${x.name}: ${x.columns.map((c) => c.heading).join(', ')}`);

describe('the blocks', () => {
  it('stand in the plan’s order, each with the plan’s own figure in front', () => {
    expect(headings(blocks(book))).toEqual([
      'Salary: In Planning, Raise',
      'Power: In Planning, Days, Price a unit, Price a day, Meter, Units, Bill, Read by',
      'Groceries: In Planning, Fruit and veg, Meat and fish, Bread',
      'Fuel: In Planning, Litres, Price a litre',
      'Pets: In Planning, Cat food',
    ]);
    const [, power] = blocks(book);
    expect(power.columns[0]).toMatchObject({ key: 'power', total: true });
    expect(power.columns[0].detail).toBeUndefined();
    expect(power.columns[2]).toMatchObject({ key: '# price a unit', name: 'Price a unit', detail: { sign: '$', digits: 4 }, block: 1, words: false });
    expect(power.columns.at(-1)).toMatchObject({ words: true });
  });

  it('fold away to that figure', () => {
    expect(headings(blocks(book, new Set(['power', 'fuel']))).slice(1, 4)).toEqual(['Power: In Planning', 'Groceries: In Planning, Fruit and veg, Meat and fish, Bread', 'Fuel: In Planning']);
  });

  it('have colours like the groups in the planning table', () => {
    const all = blocks(book);
    expect(all.map((_, i) => detailColour(all, i))).toEqual(['income', 'c0', 'c1', 'c2', 'c3']);
  });

  it('can have columns that stay in view, which come first and keep their colour', () => {
    const having = (kept: string[], folded = NONE) => detailBlocks(book, { folded, hidden: hiddenColumns(book, f), kept });
    const colours = (all: ReturnType<typeof having>) => Object.fromEntries(all.flatMap((b, i) => b.columns.map((c) => [c.key, c.colour ?? detailColour(all, i)])));
    const all = having(['# units', 'groceries']);
    expect([all[0].key, all[0].columns.map((c) => c.heading)]).toEqual([KEPT, ['Units (Power)', 'Groceries']]);
    expect(colours(all)).toEqual(colours(having([])));
    expect(all.every((b, i) => b.columns.every((c) => c.block === i))).toBe(true);
    const folded = having(['groceries'], new Set(['groceries']));
    expect([folded[0].columns[0].open, folded.some((b) => b.key === 'groceries'), colours(folded)['fuel']]).toEqual([false, false, 'c2']);
    expect(having(['gone'])).toEqual(having([]));
  });

  it('still take a heading in front when the plan’s own figure is kept in view', () => {
    const all = detailBlocks(book, { folded: NONE, hidden: hiddenColumns(book, f), kept: ['groceries'] });
    const keys = all.flatMap((b) => b.columns.map((c) => c.name));
    const [bread, fruit] = [keys.indexOf('Bread'), keys.indexOf('Fruit and veg')];
    expect(dropDetail(book.plan, all, bread, fruit, false)).toEqual({ change: { do: 'move', key: '# bread', under: 'groceries' }, line: fruit, label: 'Move within Groceries' });
  });

  it('go when everything in them is hidden, and can be looked at all the same', () => {
    const b = withShown(book, f, '# cat food', false);
    expect(blocks(b).map((x) => x.key)).toEqual(['salary', 'power', 'groceries', 'fuel']);
    expect(blocks(b, NONE, true).at(-1)!.columns[1]).toMatchObject({ key: '# cat food', hidden: 'you' });
  });

  it('follow the plan when it changes, and columns that lost theirs stand apart', () => {
    expect(blocks(shape(book, [{ do: 'move', key: 'fuel', under: '= home', after: '= loan costs' }])).map((x) => x.key)).toEqual(['salary', 'fuel', 'power', 'groceries', 'pets']);
    const lost = { ...book, plan: book.plan.map((c) => (c.key === '# cat food' ? { ...c, under: 'gone' } : c)) };
    const last = blocks(lost, new Set([LOOSE])).at(-1)!;
    expect([last.key, last.folds, last.columns.map((c) => c.key)]).toEqual([LOOSE, false, ['# cat food']]);
    expect(blocks({ ...book, plan: book.plan.filter((c) => !c.detail) })).toEqual([]);
  });
});

describe('a year', () => {
  const [, power] = blocks(book);
  const of = (heading: string) => power.columns.find((c) => c.heading === heading)!;
  const months = f.months.filter((m) => m.startsWith('2026'));

  it('has everything added up, an average or the last figure', () => {
    const units = months.map((m) => f.at(m, '# units')!);
    expect(detailAt(f, { is: 'year', when: '2026' }, of('Units'))).toBeCloseTo(units.reduce((a, b) => a + b, 0), 6);
    // Three months of the old price, and nine of the new one.
    expect(detailAt(f, { is: 'year', when: '2026' }, of('Price a unit'))).toBeCloseTo((3 * 0.2885 + 9 * 0.3012) / 12, 10);
    expect(detailAt(f, { is: 'year', when: '2026' }, of('Meter'))).toBe(f.at('2026-11', '# meter'));
    expect(detailAt(f, { is: 'year', when: '2026' }, of('In Planning'))).toBeCloseTo(f.sum(months, 'power'), 6);
  });

  it('has nothing when its months don’t, and months have their own', () => {
    expect(detailAt(f, { is: 'year', when: '2028' }, of('Meter'))).toBeUndefined();
    expect(detailAt(f, { is: 'month', when: '2026-05', ahead: false }, of('Price a unit'))).toBe(0.3012);
    expect(detailAt(f, { is: 'budget', when: '2026' }, of('Units'))).toBeUndefined();
    expect(detailOver(f, ['2026-10', '2026-11'], of('Days'))).toBe(61);
  });
});

describe('typing in what is new', () => {
  it('knows which ones are worked out, also in a month with only a forecast or nothing in it yet', () => {
    expect([isWorkedOut(book, '# bill', '2026-11'), isWorkedOut(book, '# days', '2026-11'), isWorkedOut(book, '# meter', '2027-01')]).toEqual([true, false, false]);
    expect([isWorkedOut(book, '# units', '2026-11'), isWorkedOut(book, '# units', '2027-01'), isWorkedOut(book, '# price a unit', '2027-01')]).toEqual([true, true, false]);
    const without = enter(book, [{ when: '2026-11', key: '# bill', entry: null }]);
    expect([without.entered['2026-11']['# bill'], isWorkedOut(without, '# bill', '2026-11')]).toEqual([undefined, true]);
    expect(isWorkedOut(book, '# bill', '2025-01')).toBe(false);
  });

  it('works out the ones beside it the way they were the month before', () => {
    const cells = [{ when: '2026-11', key: '# meter', entry: 55600 }];
    expect(goingOn(book, cells)).toEqual([]);
    const without = enter(book, ['# units', '# bill', '# price a litre'].map((key) => ({ when: '2026-11', key, entry: null })));
    const more = goingOn(without, cells);
    // The litres belong to something else, and nothing was typed there.
    expect(more).toEqual([
      { when: '2026-11', key: '# units', entry: '[# meter] - [# meter] last month' },
      { when: '2026-11', key: '# bill', entry: '[# units]*[# price a unit] + [# days]*[# price a day]' },
    ]);
    expect(goingOn(without, [{ when: '2026-11', key: '# meter', entry: null }])).toEqual([]);
    expect(goingOn(without, [...cells, { when: '2026-11', key: '# units', entry: 480 }]).map((c) => c.key)).toEqual(['# bill']);
  });

  it('works out what was only a forecast, once there is something to do that with', () => {
    const reading = { when: '2026-12', key: '# meter', entry: 55985 };
    const units = { when: '2026-12', key: '# units', entry: book.entered['2026-11']['# units'] };
    expect(book.entered['2026-12']['# units']).toBe('last year');
    expect(goingOn(book, [reading])).toEqual([units]);
    expect(figuresOf(enter(book, [reading, units])).at('2026-12', '# bill')).toBeCloseTo(481 * 0.3012 + 30 * 0.95, 6);
    // The units don't look at the days, and a number that was typed in stays.
    expect(goingOn(book, [{ when: '2026-12', key: '# days', entry: 31 }])).toEqual([]);
    expect(goingOn(enter(book, [{ when: '2026-12', key: '# units', entry: 480 }]), [reading])).toEqual([]);
    // In the next month there is no reading before it that it could be worked out from in the same way.
    expect(goingOn(book, [{ ...reading, when: '2027-01' }])).toEqual([]);
  });

  it('goes on with one that is worked out from another, wherever that stands', () => {
    const rules = enter(book, [{ when: '2026-12', key: '# bill', entry: 'last year' }]);
    const turned = { ...rules, plan: [...rules.plan.filter((c) => c.key !== '# units'), ...rules.plan.filter((c) => c.key === '# units')] };
    expect(goingOn(turned, [{ when: '2026-12', key: '# meter', entry: 55985 }]).map((c) => c.key)).toEqual(['# units', '# bill']);
  });

  it('goes on from one month to the next when some are typed in together', () => {
    const months = ['2026-10', '2026-11'];
    const without = enter(book, months.map((when) => ({ when, key: '# bill', entry: null })));
    expect(goingOn(without, months.map((when) => ({ when, key: '# days', entry: 30 }))).map((c) => [c.when, c.key])).toEqual([['2026-10', '# bill'], ['2026-11', '# bill']]);
  });
});

describe('dragging a heading', () => {
  const all = blocks(book);
  const columns = all.flatMap((b) => b.columns);
  const col = (name: string) => columns.findIndex((c) => c.name === name);
  const drop = (name: string, over: string, right = false) => dropDetail(book.plan, all, col(name), col(over), right);

  it('puts it in front of the one it is dropped on, or behind it', () => {
    expect(drop('Meter', 'Price a unit')).toEqual({ change: { do: 'move', key: '# meter', under: 'power', after: '# days' }, line: col('Price a unit'), label: 'Move within Power' });
    expect(drop('Meter', 'Bill', true)).toEqual({ change: { do: 'move', key: '# meter', under: 'power', after: '# bill' }, line: col('Bill') + 1, label: 'Move within Power' });
    expect(headings(blocks(shape(book, [drop('Meter', 'Bill', true)!.change!])))[1]).toBe('Power: In Planning, Days, Price a unit, Price a day, Units, Bill, Meter, Read by');
  });

  it('puts it with another figure of the plan, which stays in front', () => {
    expect(drop('Bread', 'Litres')).toEqual({ change: { do: 'move', key: '# bread', under: 'fuel' }, line: col('Fuel') + 1, label: 'Move to Fuel' });
    // Over the plan's own figure it goes first, on either half.
    expect([drop('Bread', 'Fuel'), drop('Bread', 'Fuel', true)]).toEqual([drop('Bread', 'Litres'), drop('Bread', 'Litres')]);
    expect(headings(blocks(shape(book, [drop('Bread', 'Litres')!.change!])))[3]).toBe('Fuel: In Planning, Bread, Litres, Price a litre');
  });

  it('changes nothing where it is already', () => {
    for (const [over, right] of [['Meter', false], ['Meter', true], ['Units', false], ['Price a day', true]] as const) expect(drop('Meter', over, right)).toEqual({ change: null, line: col('Meter'), label: 'Stays here' });
  });

  it('is never dropped with the ones that belong to nothing, but can leave them', () => {
    const lost = { ...book, plan: book.plan.map((c) => (c.key === '# cat food' ? { ...c, under: 'gone' } : c)) };
    const those = blocks(lost);
    const at = (name: string) => those.flatMap((b) => b.columns).findIndex((c) => c.name === name);
    expect(dropDetail(lost.plan, those, at('Bread'), at('Cat food'), false)).toBeNull();
    expect(dropDetail(lost.plan, those, at('Cat food'), at('Cat food'), true)).toMatchObject({ change: null });
    expect(dropDetail(lost.plan, those, at('Cat food'), at('Bread'), true)).toMatchObject({ change: { do: 'move', key: '# cat food', under: 'groceries', after: '# bread' }, label: 'Move to Groceries' });
  });
});
