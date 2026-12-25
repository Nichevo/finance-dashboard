import { beforeAll, describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { THINGS_AT_HOME } from '../sample/whatIfs';
import { fakeRows } from '../sample/world';
import { emptyBook, type Book } from './book';
import { copyForApp, readForApp, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { Fault } from './sheetFormula';
import { calcOf, sheetTime } from './tabCalc';
import { enterCells, placeOf, tabsForGoogle } from './tabEdit';
import { removeRows } from './tabRows';
import { cellIn } from './tabs';
import { addThing, isWhole, moreFields, replacing, roomsIn, rowsFor, thingsIn, usualLife, WHOLE, type Narrow } from './things';
import { openWorkbook } from './xlsx';

const now = new Date('2026-12-01T00:00:00Z');
const wb = openWorkbook(appSheet(fakeRows()).bytes);
const book = mergeGoogle(emptyBook(), readGoogleCopy(wb, TODAY), 'copy.xlsx', TODAY).book;
let part: AppPart;
beforeAll(async () => {
  part = (await readForApp(null, wb, { file: 'copy.xlsx', at: now.toISOString() } as never))!;
});

const tabOf = (b: Book) => b.tabs.find((t) => t.name === THINGS_AT_HOME)!;
const calc = (b: Book) => calcOf(b, sheetTime(now));
const listOf = (b: Book) => thingsIn(tabOf(b), calc(b), part, now)!;
const at = (b: Book, cell: string) => cellIn(tabOf(b), placeOf(cell).row, placeOf(cell).col);
const value = (b: Book, cell: string) => {
  const v = calc(b).value(THINGS_AT_HOME, placeOf(cell).row, placeOf(cell).col);
  return v instanceof Fault ? v.name : v;
};
const type = (b: Book, cells: Record<string, string | number | null>) => enterCells(b, THINGS_AT_HOME, Object.entries(cells).map(([cell, v]) => ({ ...placeOf(cell), to: v === null ? null : { v } })));

describe('the list of what is at home', () => {
  it('has what there is, what is gone and what you mean to buy, by their rows in the tab', () => {
    const its = listOf(book);
    expect(its).toMatchObject({ head: 3, last: 15, columns: { room: 1, item: 2, bought: 3, paid: 4, life: 5, age: 6, ended: 8 } });
    expect(its.columns.brand).toBeUndefined();
    expect(its.all).toHaveLength(12);
    expect(its.inUse).toHaveLength(11);
    expect(its.inUse.at(-1)).toMatchObject({ item: 'Ladder', row: 14, age: NaN });
    expect(its.planned.map((p) => [p.row, p.item, p.paid])).toEqual([[20, 'Toaster', 79], [21, 'Bookcase', 420], [22, 'Workbench', 350]]);
    expect(roomsIn(its)).toEqual(['Garage', 'Kitchen', 'Laundry', 'Lounge']);
  });

  it('isn’t there in a tab without those headings', () => {
    expect(thingsIn(book.tabs.find((t) => t.name === 'Loan faster')!, calc(book), part, now)).toBeNull();
  });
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
    expect(rows({ which: 'gone' })).toEqual([15]);
    expect(rows({ which: 'undated' })).toEqual([14]);
    expect(rows({ which: 'unpriced' }, type(book, { D9: null }))).toEqual([9]);
    expect(rows({ which: 'due' })).toEqual([6, 12]);
    expect(rows({ which: 'due' }, type(book, { E5: 6 }))).toEqual([5, 6, 12]);
    expect(rows({ which: 'due' }, type(book, { E5: 7 }))).toEqual([6, 12]);
    expect(rows({ find: 'DRYER' })).toEqual([8, 15]);
    expect(rows({ find: 'laundry  2022' })).toEqual([8, 15]);
    expect(rows({ find: 'nothing like it' })).toEqual([]);
    expect(rows({})).toHaveLength(12);
    expect([isWhole(WHOLE), isWhole({ ...WHOLE, find: ' ' }), isWhole({ ...WHOLE, room: 'Lounge' })]).toEqual([true, true, false]);
  });
});

describe('a new thing in the list', () => {
  const kettle = { 1: 'Kitchen', 2: 'Air cooler', 3: '20/11/2026', 4: '180', 5: '6' };

  it('goes above the last one when the totals end there, so that they have it', () => {
    const { book: next, row } = addThing(book, tabOf(book), listOf(book), kettle);
    expect(row).toBe(15);
    expect([at(next, 'B15')!.v, at(next, 'B16')!.v]).toEqual(['Air cooler', 'Old dryer']);
    expect(at(next, 'G15')!.f).toBe('D15/E15');
    expect(at(next, 'F15')!.f).toBe('(IF(H15<>"",H15,$F$1)-C15)/365.25');
    expect(at(next, 'G1')!.f).toBe('SUM(G4:G16)');
    expect(value(next, 'G1')).toBeCloseTo(Number(value(book, 'G1')) + 30, 6);
    expect(at(next, 'H15')?.v).toBeUndefined();
    expect(tabsForGoogle(next)!.lines).toEqual([{ tab: THINGS_AT_HOME, steps: [{ at: 15, n: 1 }] }]);
    expect(copyForApp(next, part, now.toISOString()).sheet.datasets.assets.some((line) => line[1] === 'Air cooler')).toBe(true);
  });

  /** The same list, with totals that go on to an empty row below it. */
  const further = (b: Book, to: number): Book => ({
    ...b,
    tabs: b.tabs.map((t) => (t.name === 'AppConfig' ? { ...t, cells: t.cells.map((line) => line.map((c) => (c?.v === 'A3:H16' ? { ...c, v: `A3:H${to}` } : c))) }
      : t.name === THINGS_AT_HOME ? { ...t, cells: t.cells.map((line) => line.map((c) => (c?.f?.startsWith('SUM') ? { ...c, f: c.f.replace(/15\b/g, String(to)) } : c))) } : t)),
  });

  it('goes into the first empty row as long as there is another one after it that the totals have', () => {
    const wide = further(book, 17);
    const { book: next, row } = addThing(wide, tabOf(wide), listOf(wide), kettle);
    expect(row).toBe(16);
    expect(at(next, 'G16')!.f).toBe('D16/E16');
    expect(tabOf(next).steps).toBeUndefined();
    expect(tabOf(next).cells).toHaveLength(tabOf(book).cells.length);
    expect(at(next, 'G1')!.f).toBe('SUM(G4:G17)');
    // The next one would take the last empty row, so another one is put in.
    const { book: two, row: then } = addThing(next, tabOf(next), listOf(next), { ...kettle, 2: 'Umbrella' });
    expect(then).toBe(17);
    expect(at(two, 'G1')!.f).toBe('SUM(G4:G18)');
    expect(tabOf(two).steps).toEqual([{ at: 17, n: 1 }]);
    expect(value(two, 'G1')).toBeCloseTo(Number(value(book, 'G1')) + 60, 6);
  });

  it('comes out of what you meant to buy', () => {
    const its = listOf(book);
    const { book: next } = addThing(book, tabOf(book), its, { 1: 'Lounge', 2: 'Bookcase', 3: '1/12/2026', 4: '399', 5: '20' }, its.planned[1]);
    const after = listOf(next);
    expect(after.planned.map((p) => p.item)).toEqual(['Toaster', 'Workbench']);
    expect(after.inUse.find((a) => a.item === 'Bookcase')).toMatchObject({ paid: 399, life: 20, row: 15 });
    // One row more and one less, and the room has it.
    expect([value(next, 'D25'), value(next, 'D27')]).toEqual([value(book, 'D25'), Number(value(book, 'D27')) + 399]);
  });

  it('works for a list at the very end of its tab too', () => {
    const { book: short } = removeRows(book, THINGS_AT_HOME, 16, 20);
    expect(tabOf(short).cells).toHaveLength(15);
    const { book: next, row } = addThing(short, tabOf(short), listOf(short), kettle);
    expect([row, at(next, 'B16')!.v, value(next, 'G1')]).toEqual([15, 'Old dryer', expect.closeTo(Number(value(book, 'G1')) + 30, 6)]);
  });

  it('knows how long such a thing lasts, and which other columns most things have', () => {
    const its = listOf(book);
    expect(usualLife(its, ' fridge', 'Kitchen')).toBe(14);
    expect(usualLife(its, 'Microwave', 'Kitchen')).toBe(8);
    expect(moreFields(tabOf(book), its)).toEqual([]);
    const shops = type(book, { I3: 'Shop', ...Object.fromEntries([4, 5, 6, 7, 8].map((r) => [`I${r}`, 'Some shop'])), J3: 'Rarely', J4: 'x' });
    expect(moreFields(tabOf(shops), listOf(shops))).toEqual([{ col: 9, name: 'Shop' }]);
  });
});
