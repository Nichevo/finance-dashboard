import { describe, expect, it } from 'vitest';
import { thingsAtHome } from '../sample/atHome';
import { THINGS_AT_HOME } from '../sample/whatIfs';
import type { Book } from './book';
import { copyForApp } from './forApp';
import { Fault } from './sheetFormula';
import { enterCells, placeOf, tabsForGoogle } from './tabEdit';
import { insertColumns, removeRows } from './tabRows';
import { addThing, isWhole, moreFields, replacing, roomsIn, rowsFor, thingsIn, usualLife, WHOLE, type Narrow } from './things';

const now = new Date('2026-12-01T00:00:00Z');
const { book, part, tabOf, calc, listOf, at, type } = await thingsAtHome(now);
const value = (b: Book, cell: string) => {
  const v = calc(b).value(THINGS_AT_HOME, placeOf(cell).row, placeOf(cell).col);
  return v instanceof Fault ? v.name : v;
};

describe('the list of what is at home', () => {
  it('has what there is, what is gone and what you mean to buy, by their rows in the tab', () => {
    const its = listOf(book);
    expect(its).toMatchObject({ head: 3, last: 20, columns: { room: 1, item: 2, bought: 3, paid: 4, life: 5, age: 6, ended: 8, status: 9 } });
    expect(its.columns.brand).toBeUndefined();
    expect(its.all).toHaveLength(17);
    expect(its.inUse).toHaveLength(11);
    expect(its.inUse.at(-1)).toMatchObject({ item: 'Ladder', row: 14, age: NaN });
    expect(its.planned.map((p) => [p.row, p.item, p.paid])).toEqual([[25, 'Toaster', 79], [26, 'Bookcase', 420], [27, 'Workbench', 350]]);
    expect(roomsIn(its)).toEqual(['Garage', 'Kitchen', 'Laundry', 'Lounge']);
  });

  it('isn’t there in a tab without those headings', () => {
    expect(thingsIn(book.tabs.find((t) => t.name === 'Loan faster')!, calc(book), part, now)).toBeNull();
  });
});

it('goes by the day itself, also when a cell shows its month first', () => {
  const look = { format: 'mm/dd/yyyy' };
  const other = enterCells(book, THINGS_AT_HOME, [{ row: 5, col: 3, to: { v: 44105 }, look }]);
  // 1 October 2020, which shows as 10/01/2020.
  expect(listOf(other).all[1].bought).toBe(Date.UTC(2020, 9, 1));
});

describe('what to replace', () => {
  it('says what is over, the dearest first, and what is due after that', () => {
    const its = replacing(listOf(book), now);
    expect(its.due.slice(0, 3).map((d) => [d.thing.item, d.years < 0, d.cost])).toEqual([['Lawn mower', true, 549], ['Kettle', true, 89], ['Washing machine', false, expect.closeTo(1099 * 1.025 ** (12 - its.due[2].thing.age), 1)]]);
    expect(its.over).toBe(2);
    expect(its.overCost).toBe(638);
    expect(its.due.slice(2).map((d) => d.years)).toEqual(its.due.slice(2).map((d) => d.years).sort((a, b) => a - b));
    expect(its.due.some((d) => d.thing.item === 'Ladder' || d.thing.item === 'Old dryer')).toBe(false);
  });

  it('adds up the years, the kinds and the rooms', () => {
    const its = replacing(listOf(book), now);
    expect(its.years.map((y) => y.year)).toEqual(Array.from({ length: 11 }, (_, i) => 2026 + i));
    const all = [1899 / 14, 1249 / 10, 89 / 5, 1099 / 12, 1350 / 12, 2400 / 15, 1595 / 9, 2650 / 15, 549 / 12, 219 / 10, 129 / 20];
    expect(its.aside).toBeCloseTo(all.reduce((a, b) => a + b), 6);
    for (const by of [its.kinds, its.rooms]) {
      expect(by.reduce((n, s) => n + s.aside, 0)).toBeCloseTo(its.aside, 6);
      expect(by.map((s) => s.aside)).toEqual(by.map((s) => s.aside).sort((a, b) => b - a));
    }
    expect(its.rooms.find((r) => r.name === 'Kitchen')).toMatchObject({ count: 3 });
    const mower = its.years.find((y) => y.names.includes('Lawn mower'))!;
    // What is past its life counts in this year.
    expect([mower.year, mower.cost]).toEqual([2026, 549 + 89]);
    expect(its.years.find((y) => y.names.includes('Fridge'))!.cost).toBeGreaterThan(1899);
  });
});

describe('a part of the list', () => {
  const rows = (n: Partial<Narrow>, b = book) => [...rowsFor(listOf(b), tabOf(b), calc(b), { ...WHOLE, ...n })];

  it('has the rows of a room, of some kind, or with some words in them', () => {
    expect(rows({ room: 'Laundry' })).toEqual([7, 8, 15]);
    expect(rows({ room: 'Laundry', which: 'use' })).toEqual([7, 8]);
    expect(rows({ which: 'gone' })).toEqual([15, 16, 17, 18, 19, 20]);
    expect(rows({ which: 'undated' })).toEqual([14]);
    expect(rows({ which: 'unpriced' }, type(book, { D9: null }))).toEqual([9]);
    expect(rows({ which: 'due' })).toEqual([6, 12]);
    expect(rows({ which: 'due' }, type(book, { E5: 6 }))).toEqual([5, 6, 12]);
    expect(rows({ which: 'due' }, type(book, { E5: 7 }))).toEqual([6, 12]);
    // The heat pump, the sofa and the others for which nothing says what a new one costs.
    expect(rows({ which: 'oldPrice' })).toEqual([4, 5, 6, 7, 9, 11, 12]);
    expect([rows({ which: 'maybeGone' }), rows({ which: 'maybeGone' }, type(book, { H17: null, I17: null }))]).toEqual([[], [17]]);
    expect(rows({ find: 'DRYER' })).toEqual([8, 15]);
    expect(rows({ find: 'laundry  2022' })).toEqual([8, 15]);
    expect(rows({ find: 'nothing like it' })).toEqual([]);
    expect(rows({})).toHaveLength(17);
    expect([isWhole(WHOLE), isWhole({ ...WHOLE, find: ' ' }), isWhole({ ...WHOLE, room: 'Lounge' })]).toEqual([true, true, false]);
  });
});

describe('a new thing in the list', () => {
  const kettle = { 1: 'Kitchen', 2: 'Air cooler', 3: '20/11/2026', 4: '180', 5: '6' };

  it('goes above the last one when the totals end there, so that they have it', () => {
    const { book: next, row } = addThing(book, tabOf(book), listOf(book), kettle);
    expect(row).toBe(20);
    expect([at(next, 'B20')!.v, at(next, 'B21')!.v]).toEqual(['Air cooler', 'Television']);
    expect(at(next, 'G20')!.f).toBe('D20/E20');
    expect(at(next, 'F20')!.f).toBe('(IF(H20<>"",H20,$F$1)-C20)/365.25');
    expect(at(next, 'G1')!.f).toBe('SUM(G4:G21)');
    expect(value(next, 'G1')).toBeCloseTo(Number(value(book, 'G1')) + 30, 6);
    expect(at(next, 'H20')?.v).toBeUndefined();
    expect(tabsForGoogle(next)!.lines).toEqual([{ tab: THINGS_AT_HOME, steps: [{ at: 20, n: 1 }] }]);
    expect(copyForApp(next, part, now.toISOString()).sheet.datasets.assets.some((line) => line[1] === 'Air cooler')).toBe(true);
  });

  /** The same list, with totals that go on to an empty row below it. */
  const further = (b: Book, to: number): Book => ({
    ...b,
    tabs: b.tabs.map((t) => (t.name === 'AppConfig' ? { ...t, cells: t.cells.map((line) => line.map((c) => (c?.v === 'A3:I21' ? { ...c, v: `A3:I${to}` } : c))) }
      : t.name === THINGS_AT_HOME ? { ...t, cells: t.cells.map((line) => line.map((c) => (c?.f?.startsWith('SUM') ? { ...c, f: c.f.replace(/20\b/g, String(to)) } : c))) } : t)),
  });

  it('goes into the first empty row as long as there is another one after it that the totals have', () => {
    const wide = further(book, 22);
    const { book: next, row } = addThing(wide, tabOf(wide), listOf(wide), kettle);
    expect(row).toBe(21);
    expect(at(next, 'G21')!.f).toBe('D21/E21');
    expect(tabOf(next).steps).toBeUndefined();
    expect(tabOf(next).cells).toHaveLength(tabOf(book).cells.length);
    expect(at(next, 'G1')!.f).toBe('SUM(G4:G22)');
    // The next one would take the last empty row, so another one is put in.
    const { book: two, row: then } = addThing(next, tabOf(next), listOf(next), { ...kettle, 2: 'Umbrella' });
    expect(then).toBe(22);
    expect(at(two, 'G1')!.f).toBe('SUM(G4:G23)');
    expect(tabOf(two).steps).toEqual([{ at: 22, n: 1 }]);
    expect(value(two, 'G1')).toBeCloseTo(Number(value(book, 'G1')) + 60, 6);
  });

  it('comes out of what you meant to buy', () => {
    const its = listOf(book);
    const { book: next } = addThing(book, tabOf(book), its, { 1: 'Lounge', 2: 'Bookcase', 3: '1/12/2026', 4: '399', 5: '20' }, its.planned[1]);
    const after = listOf(next);
    expect(after.planned.map((p) => p.item)).toEqual(['Toaster', 'Workbench']);
    expect(after.inUse.find((a) => a.item === 'Bookcase')).toMatchObject({ paid: 399, life: 20, row: 20 });
    // One row more and one less, and the room has it.
    expect([value(next, 'D30'), value(next, 'D32')]).toEqual([value(book, 'D30'), Number(value(book, 'D32')) + 399]);
  });

  it('works for a list at the very end of its tab too', () => {
    const { book: short } = removeRows(book, THINGS_AT_HOME, 21, 20);
    expect(tabOf(short).cells).toHaveLength(20);
    const { book: next, row } = addThing(short, tabOf(short), listOf(short), kettle);
    expect([row, at(next, 'B21')!.v, value(next, 'G1')]).toEqual([20, 'Television', expect.closeTo(Number(value(book, 'G1')) + 30, 6)]);
  });

  it('knows how long such a thing lasts, and which other columns most things have', () => {
    const its = listOf(book);
    expect(usualLife(its, ' fridge', 'Kitchen')).toBe(14);
    // One that is still there says more than the ones that are gone.
    expect(usualLife(listOf(type(book, { E6: 7 })), 'Kettle', 'Kitchen')).toBe(7);
    expect(usualLife(its, 'Microwave', 'Kitchen')).toBe(8);
    expect(moreFields(tabOf(book), its)).toEqual([]);
    // Right up against the upkeep, which isn't a part of the list.
    const shops = type(insertColumns(book, THINGS_AT_HOME, 10, 1, 9), { J3: 'Shop', ...Object.fromEntries([4, 5, 6, 7, 8, 9].map((r) => [`J${r}`, 'Some shop'])), K3: 'Rarely', K4: 'x' });
    expect(moreFields(tabOf(shops), listOf(shops))).toEqual([{ col: 10, name: 'Shop' }]);
  });
});
