import { describe, expect, it } from 'vitest';
import { thingsAtHome } from '../sample/atHome';
import { THINGS_AT_HOME } from '../sample/whatIfs';
import { insurersList, isInsurersList, maybeGone, NO_ROOM, roomsOf, roomTable } from './atHome';
import { widthOfList } from './besideList';
import type { Book } from './book';
import { insertColumns, removeRows } from './tabRows';
import { openWorkbook, type Grid } from './xlsx';

const now = new Date('2026-12-01T00:00:00Z');
const { book, tabOf, calc, listOf, type } = await thingsAtHome(now);

describe('what there is, by room', () => {
  it('leaves out what is gone, and has the dearest room first', () => {
    expect(roomsOf(listOf(book)).map((r) => [r.name, r.count, r.paid, r.anew])).toEqual([
      ['Lounge', 3, 6645, 6645],
      ['Kitchen', 3, 3237, 3237],
      ['Laundry', 2, 2449, 2449],
      ['Garage', 3, 897, 897],
    ]);
  });

  it('keeps cars apart, which have an insurance of their own, and things without a room together', () => {
    const its = listOf(type(book, { A12: 'Driveway', B12: 'Car', A13: null }));
    const rooms = roomsOf(its);
    expect(rooms.filter((r) => r.isApart).map((r) => r.name)).toEqual(['Driveway']);
    expect(rooms.find((r) => r.name === NO_ROOM)).toMatchObject({ count: 1, isApart: false });
  });
});

describe('what may be gone', () => {
  it('is past its life while there is a newer one, unless its status says something', () => {
    expect(maybeGone(listOf(book))).toEqual([]);
    // The kettle of 2014 without the day that it went.
    const still = type(book, { H17: null, I17: null });
    expect(maybeGone(listOf(still)).map((a) => a.row)).toEqual([17]);
    expect(maybeGone(listOf(type(still, { I17: 'In the caravan' })))).toEqual([]);
  });
});

describe('the list for the insurer', () => {
  const make = (b: Book, rooms = ['Lounge', 'Kitchen']) => {
    const { bytes, count } = insurersList(listOf(b), tabOf(b), calc(b), rooms, '2026-12-01', 'stamp');
    const wb = openWorkbook(bytes);
    return { count, names: wb.names, rows: wb.sheet('What there is')!, by: wb.sheet('By room')! };
  };
  const line = (grid: Grid, row: number) => Array.from({ length: grid.lastCol }, (_, i) => grid.get(row, i + 1)?.v);

  it('has the rooms that were asked for, the dearest things first, and what they add up to', () => {
    const { count, names, rows, by } = make(book);
    expect([count, names]).toEqual([6, ['What there is', 'By room']]);
    expect(line(rows, 1)[0]).toBe('What there is at home on 1 December 2026');
    expect(line(rows, 4)).toEqual(['Room', 'What it is', 'Brand', 'Bought', 'Paid', 'To buy again', 'That price is']);
    expect([5, 6, 7, 8, 9, 10].map((row) => rows.get(row, 2)?.v)).toEqual(['Heat pump', 'Sofa', 'Television', 'Fridge', 'Dishwasher', 'Kettle']);
    expect([5, 6].map((col) => [rows.get(11, col)?.f, rows.get(11, col)?.v])).toEqual([['SUM(E5:E10)', 9882], ['SUM(F5:F10)', 9882]]);
    expect([line(by, 2), line(by, 3), line(by, 4)]).toEqual([['Lounge', 3, 6645, 6645], ['Kitchen', 3, 3237, 3237], ['All of it', 6, 9882, 9882]]);
  });

  it('takes along what you write down yourself, and nothing of the upkeep beside the list', () => {
    const own = type(insertColumns(book, THINGS_AT_HOME, 10, 1, 9), { J3: 'Serial number', J4: 1234567, J11: 'HP-1' });
    const { rows } = make(own);
    expect(line(rows, 4)).toEqual(['Room', 'What it is', 'Brand', 'Serial number', 'Bought', 'Paid', 'To buy again', 'That price is']);
    expect([line(rows, 5)[3], line(rows, 8)[3]]).toEqual(['HP-1', '1234567']);
    expect(widthOfList(tabOf(own), listOf(own))).toEqual([1, 10]);
    expect(widthOfList(tabOf(book), listOf(book))).toEqual([1, 9]);
  });

  it('says so when there is no price', () => {
    const { rows } = make(type(book, { D6: null }));
    expect(line(rows, 10).slice(4)).toEqual([undefined, undefined, 'Not known']);
  });

  it('is known by its name', () => {
    expect(['For the insurer 2026-12-01.xlsx', 'For the insurer 2026-12-01 2.xlsx', 'For the insurer.xlsx', 'Finance master.json'].map(isInsurersList)).toEqual([true, true, false, false]);
  });
});

describe('totals by room in the sheet', () => {
  const tableIn = (b: Book) => roomTable(b, tabOf(b), listOf(b));

  it('are found with the words above them, and can go', () => {
    expect(tableIn(book)).toEqual({ first: 29, last: 33 });
    const { book: without, lost } = removeRows(book, THINGS_AT_HOME, 29, 5);
    expect([lost, tableIn(without)]).toEqual([[], null]);
    expect(roomsOf(listOf(without))).toEqual(roomsOf(listOf(book)));
  });

  it('stay when another cell looks at them, or when one has something else in it', () => {
    const uses = { ...book, tabs: book.tabs.map((t) => (t.name === THINGS_AT_HOME ? t : { ...t, cells: [...t.cells, [{ f: `'${THINGS_AT_HOME}'!D30`, v: 1 }]] })) };
    expect(tableIn(uses)).toBeNull();
    expect(tableIn(type(book, { K31: 'A note', K32: 'Another', K33: 'And one more', K30: 'Here too' }))).toBeNull();
  });
});
