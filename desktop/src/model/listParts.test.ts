import { describe, expect, it } from 'vitest';
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { thingsAtHome } from '../sample/atHome';
import { THINGS_AT_HOME } from '../sample/whatIfs';
import { listTotals, roomTotals } from './atHome';
import { partNow } from './appSettings';
import type { Book } from './book';
import { listParts, removeThings, renameColumn, type PartName } from './listParts';
import { arrange, listsIn, type TabList } from './lists';
import { sheetTime } from './tabCalc';
import { insertColumns } from './tabRows';
import { lookIn } from './tabs';
import { thingsIn } from './things';
import { jobsFor, upkeepIn } from './upkeep';
import { colLetters } from './xlsx';

const now = new Date('2026-12-01T00:00:00Z');
const { book, part, tabOf, calc, listOf, at, type } = await thingsAtHome(now);
const upkeepOf = (b: Book) => upkeepIn(tabOf(b), calc(b), listOf(b));
const partsOf = (b: Book) => listParts(tabOf(b), listOf(b), upkeepOf(b));
const said = (b: Book, is: PartName) => {
  const part = partsOf(b)[is];
  return part && [part.head, Math.min(...part.rows), Math.max(...part.rows), [...part.cols].map(colLetters).join(''), colLetters(part.stays)];
};

describe('the lists of a tab, each by itself', () => {
  it('are the things, what there is to buy, and the upkeep, with free rows below as far as nothing stands there', () => {
    expect(said(book, 'things')).toEqual([3, 4, 22, 'ABCDEFGHI', 'B']);
    expect(said(book, 'buy')).toEqual([24, 25, 28, 'ABCDE', 'B']);
    expect(said(book, 'upkeep')).toEqual([3, 4, 12, 'KLMNOP', 'K']);
  });

  it('leave out the totals, and nothing else of the list', () => {
    const { things, buy } = partsOf(book);
    const { first, last } = roomTotals(tabOf(book), listOf(book))!;
    expect([first, last]).toEqual([29, 33]);
    expect([...things.rows, ...buy!.rows].some((row) => row >= first)).toBe(false);
    expect(listOf(book).all.every((r) => things.rows.has(r.row))).toBe(true);
    expect(listOf(book).planned.every((r) => buy!.rows.has(r.row))).toBe(true);
  });

  it('show what stands beside a list too, and a column that is new', () => {
    // The gap between the two tables.
    const noted = type(book, { J7: 'A note', J9: 'Another', J12: 'One more' });
    expect([said(noted, 'things')![3], said(noted, 'buy')![3]]).toEqual(['ABCDEFGHIJ', 'ABCDE']);
    // Words alone in a row are about the rows below them.
    expect(said(type(book, { J28: 'For later', B29: null, A30: 'Kitchen', B30: 'Bowl' }), 'buy')![3]).toBe('ABCDEJ');
    expect(said(insertColumns(book, THINGS_AT_HOME, 10, 1, 9), 'things')![3]).toBe('ABCDEFGHIJ');
    expect(said(insertColumns(book, THINGS_AT_HOME, 16, 1, 15), 'upkeep')![3]).toBe('KLMNOPQ');
  });

  it('say where the odd cell is that has no name above it', () => {
    const odd = partsOf(type(book, { J7: 'x', J9: 'y' })).things;
    expect([odd.cols.has(10), odd.aside]).toEqual([false, [{ row: 7, col: 10 }, { row: 9, col: 10 }]]);
    expect(Object.values(partsOf(book)).every((p) => !p.aside.length)).toBe(true);
  });

  it('are only the things when there is nothing else', () => {
    const bare = type(book, { K3: null, ...Object.fromEntries([25, 26, 27].flatMap((row) => ['A', 'B', 'D', 'E'].map((c) => [`${c}${row}`, null]))) });
    expect(Object.keys(partsOf(bare))).toEqual(['things']);
  });

  it('can be sorted without the tab saying where they are', () => {
    const { things, upkeep } = partsOf(book);
    const [tab, its] = [tabOf(book), calc(book)];
    const dearest = (list: TabList, col: number) => arrange(tab, its, { list: listsIn(tab, its, list)[0], heads: [], rules: [], sorts: [{ col, isDown: true }] }).rows.slice(0, 2);
    expect(dearest(things.list!, 4)).toEqual([11, 9]);
    expect(dearest(upkeep!.list!, 14)).toEqual([8, 6]);
  });
});

describe('the totals of a list', () => {
  it('are the formulas around it that add up a column, by the name of that column', () => {
    expect(listTotals(tabOf(book), calc(book), listOf(book))).toMatchObject([{ row: 1, col: 7, name: 'A year', format: '"$"#,##0', misses: 0 }]);
  });

  it('say so when the list went on below them', () => {
    // They go down to row 20.
    const longer = type(book, { A21: 'Garage', B21: 'Saw', A22: 'Garage', B22: 'Rake' });
    expect(listTotals(tabOf(longer), calc(longer), listOf(longer))).toMatchObject([{ name: 'A year', misses: 2 }]);
    expect(roomTotals(tabOf(longer), listOf(longer))).toEqual({ first: 29, last: 33 });
    expect(said(longer, 'buy')![2]).toBe(28);
  });
});

describe('taking things out', () => {
  it('keeps what stands beside them in the upkeep', () => {
    // The dishwasher goes, and the fridge’s new seal stands in its row.
    const before = upkeepOf(book)!;
    const { book: next, moved } = removeThings(book, tabOf(book), before, [[5, 5]]);
    expect(moved).toBe(1);
    expect(listOf(next).all.map((r) => r.item)).not.toContain('Dishwasher');
    const after = upkeepOf(next)!;
    expect(after.jobs.map((j) => j.what).sort()).toEqual(before.jobs.map((j) => j.what).sort());
    expect(jobsFor(after, 4)).toMatchObject([{ what: 'New door seal', cost: 140, by: 'Fix-It Fred', row: 9 }]);
    expect(at(next, 'M9')!.v).toBe(at(book, 'M5')!.v);
  });

  it('only takes the rows out when nothing is beside them', () => {
    const { book: next, moved } = removeThings(book, tabOf(book), upkeepOf(book), [[13, 14], [16, 16]]);
    expect(moved).toBe(0);
    expect(listOf(next).all).toHaveLength(listOf(book).all.length - 3);
    expect(upkeepOf(next)!.jobs).toHaveLength(6);
    expect(removeThings(book, tabOf(book), null, [[13, 14]]).moved).toBe(0);
  });
});

describe('another name for a column', () => {
  const rename = (b: Book, is: PartName, cell: string, name: string) => renameColumn(b, tabOf(b), listOf(b), partsOf(b), is, cell.charCodeAt(0) - 64, name);
  const setting = (b: Book) => b.tabs.find((t) => t.name === CONFIG_TAB)!.cells.flat().map((c) => c?.v).find((v) => typeof v === 'string' && v.includes('ended='));

  it('goes in both lists, and in the settings of the app when it finds the column by it', () => {
    const next = rename(book, 'things', 'C', ' Purchased  on ') as Book;
    expect([at(next, 'C3')!.v, at(next, 'C24')!.v]).toEqual(['Purchased on', 'Purchased on']);
    expect(setting(next)).toBe('ended=Gone; status=Why; life=Lasts; paid=Paid; bought=Purchased on');
    // The tool still finds it, with the settings that it has now.
    const its = thingsIn(tabOf(next), calc(next), partNow(next, part, sheetTime(now)), now)!;
    expect(its.all.map((r) => r.bought)).toEqual(listOf(book).all.map((r) => r.bought));
    expect(its.planned).toHaveLength(3);
  });

  it('leaves the settings alone for a column of your own', () => {
    const next = rename(book, 'things', 'G', 'Each year') as Book;
    expect(at(next, 'G3')!.v).toBe('Each year');
    expect(setting(next)).toBe(setting(book));
    expect(rename(book, 'things', 'G', 'A year')).toBe(book);
    expect(at(rename(book, 'things', 'G', '') as Book, 'G3')?.v).toBeUndefined();
  });

  it('says why when the tool would lose the column', () => {
    expect(rename(book, 'things', 'C', '')).toMatch(/needs one/);
    expect(rename(book, 'things', 'C', 'room')).toMatch(/called room already/);
    expect(rename(book, 'things', 'C', 'Bought; or not')).toMatch(/can’t have/);
    expect(rename(book, 'upkeep', 'N', 'Something')).toMatch(/“Cost”/);
  });

  it('is free in the upkeep, as long as the tool still knows what it is', () => {
    const next = rename(book, 'upkeep', 'M', 'Date done') as Book;
    expect(at(next, 'M3')!.v).toBe('Date done');
    expect(upkeepOf(next)).toMatchObject({ columns: { day: 13 }, jobs: { length: 6 } });
    // Another one behind the last, with the colours of the headings.
    const more = rename(book, 'upkeep', 'Q', 'Phone number') as Book;
    expect(upkeepOf(more)).toMatchObject({ last: 17, columns: upkeepOf(book)!.columns });
    expect(lookIn(tabOf(more), 3, 17).fill).toBe(lookIn(tabOf(book), 3, 16).fill);
  });
});
