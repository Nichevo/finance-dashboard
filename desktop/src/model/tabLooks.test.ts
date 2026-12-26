import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { THINGS_AT_HOME as THINGS } from '../sample/whatIfs';
import { fakeRows } from '../sample/world';
import { asShown } from './asShown';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { colourName, FILLS, INKS } from './colours';
import { copyForApp, readForApp, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { spreadsheetOf } from './spreadsheet';
import type { LineStep } from './rowSteps';
import { calcOf } from './tabCalc';
import { copyArea, pasteInto, pasteLooks } from './tabClip';
import { enterCells, placeOf, readTyped, tabsForGoogle } from './tabEdit';
import { coloursIn, dressCells, keepInView, ownLooks, withDigits, type Dress } from './tabLooks';
import { addTab, copyTab, renameTab } from './tabList';
import { insertColumns, insertRows, removeRows, setWidths, tabsAfter } from './tabRows';
import { cellIn, inView, lookIn, type Tab } from './tabs';
import { thingsIn } from './things';
import { openWorkbook, type Look } from './xlsx';

const LOADED = '2026-12-01T00:00:00Z';
const wb = openWorkbook(appSheet(fakeRows()).bytes);
const copy = readGoogleCopy(wb, TODAY);
const load = (b: Book, google = copy) => mergeGoogle(b, google, 'copy.xlsx', TODAY).book;
const book = load(emptyBook());
const part = (await readForApp(null, wb, { file: 'copy.xlsx', at: LOADED } as never)) as AppPart;

const tabOf = (b: Pick<Book, 'tabs'>, name = THINGS) => b.tabs.find((t) => t.name === name)!;
const look = (b: Pick<Book, 'tabs'>, cell: string, name = THINGS) => lookIn(tabOf(b, name), placeOf(cell).row, placeOf(cell).col);
const at = (b: Pick<Book, 'tabs'>, cell: string, name = THINGS) => cellIn(tabOf(b, name), placeOf(cell).row, placeOf(cell).col);
const area = (range: string) => {
  const [a, z = a] = range.split(':').map(placeOf);
  const count = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return { rows: count(a.row, z.row), cols: count(a.col, z.col) };
};
const dress = (b: Book, range: string, how: Dress, name = THINGS) => dressCells(b, name, area(range), how);
function type(b: Book, cells: Record<string, string>, tab = THINGS): Book {
  return enterCells(b, tab, Object.entries(cells).map(([cell, text]) => {
    const { look: said, ...to } = readTyped(text, look(b, cell, tab));
    return { ...placeOf(cell), to: Object.keys(to).length ? to : null, look: said };
  }));
}
/** A fresh copy, once this was done in the sheet itself. */
const there = (how: (b: Book) => Book) => {
  const { tabs } = how({ ...emptyBook(), tabs: copy.tabs });
  return { ...copy, tabs: tabs.map(({ changed: _c, dressed: _d, steps: _s, made: _m, was: _w, ...t }): Tab => t) };
};
/** What the pasted cells of a tab look like in Google. */
const bare = (t: Tab): Tab => ({ ...t, looks: [{}], cells: t.cells.map((line) => line.map((c) => c && { ...(c.f === undefined ? {} : { f: c.f }), ...(c.v === undefined ? {} : { v: c.v }) })) });
const YELLOW = 'FFF2CC';

describe('what a cell looks like', () => {
  const mine = dress(book, 'A4:B5', { bold: true, fill: YELLOW });

  it('changes, and what is in it doesn’t', () => {
    expect(look(mine, 'B5')).toEqual({ bold: true, fill: YELLOW });
    expect(at(mine, 'B5')!.v).toBe(at(book, 'B5')!.v);
    // Nothing of that has to go to Google.
    expect(tabsForGoogle(mine)).toBeNull();
    expect(look(mine, 'B6')).toEqual(look(book, 'B6'));
    expect(book.tabs).not.toBe(mine.tabs);
    expect(tabOf(mine).cells[8]).toBe(tabOf(book).cells[8]);
  });

  it('keeps what isn’t about the change, and is as in Google again when that is taken off', () => {
    const paid = dress(book, 'D4', { ink: '990000', side: 'center' });
    expect(look(paid, 'D4')).toEqual({ format: '"$"#,##0', ink: '990000', side: 'center' });
    expect(tabOf(paid).dressed).toEqual({ D4: at(book, 'D4')!.s });
    const back = dress(paid, 'D4', { ink: null, side: null });
    expect([look(back, 'D4'), tabOf(back).dressed]).toEqual([look(book, 'D4'), undefined]);
    // White and black are what every cell is.
    expect(look(dress(paid, 'D4', { fill: 'FFFFFF', ink: '000000' }), 'D4')).toEqual({ format: '"$"#,##0', side: 'center' });
    // The heading has a look in the sheet, which can be taken off too.
    const plain = dress(book, 'A3:H3', { bold: null, fill: null, ink: null });
    expect([look(book, 'B3').bold, look(plain, 'B3')]).toEqual([true, {}]);
  });

  it('can be that of an empty cell, and goes away with it', () => {
    const empty = dress(book, 'J40', { fill: YELLOW });
    expect(at(empty, 'J40')).toEqual({ s: expect.any(Number) });
    expect(at(dress(empty, 'J40', { fill: null }), 'J40')).toBeUndefined();
  });

  it('stays when something else is typed there', () => {
    expect(look(type(mine, { B5: 'Oven' }), 'B5')).toEqual({ bold: true, fill: YELLOW });
    expect(tabOf(type(mine, { B5: 'Oven' })).changed).toEqual({ B5: { v: 'Dishwasher' } });
  });

  it('moves along with rows and columns that are put in and taken out', () => {
    const moved = insertColumns(insertRows(mine, THINGS, 5, 2, 6), THINGS, 1, 1, 3);
    expect([look(moved, 'C4'), look(moved, 'C7'), look(moved, 'C5')]).toEqual([look(mine, 'B4'), look(mine, 'B5'), {}]);
    expect(Object.keys(tabOf(moved).dressed!)).toEqual(expect.arrayContaining(['B4', 'C4', 'B7', 'C7']));
    expect(Object.keys(tabOf(removeRows(mine, THINGS, 4, 1).book).dressed!)).toEqual(['A4', 'B4']);
  });

  it('comes back from the master file, and is in the spreadsheet copy', () => {
    const both = keepInView(mine, THINGS, { rows: 4 });
    expect(readBook(writeBook(both)).tabs).toEqual(both.tabs);
    const sheet = openWorkbook(spreadsheetOf(both, 'v7', TODAY)).sheet(THINGS)!;
    expect(sheet.looks[sheet.get(5, 2)!.s!]).toEqual({ bold: true, fill: YELLOW });
    expect(sheet.frozen).toEqual({ rows: 4, cols: 2 });
  });

  it('can be copied without what is in the cell', () => {
    const clip = copyArea(tabOf(mine), area('B5:C5'), () => '');
    const some = (from: string, rows: number, cols: number) => pasteInto(mine, THINGS, { entries: pasteLooks(mine.tabs.find((t) => t.name === THINGS)!, area(`${from}:H30`), { rows, cols }, clip) });
    const next = some('B8', 2, 1);
    expect([look(next, 'B8'), look(next, 'B9'), look(next, 'C9')]).toEqual([look(mine, 'B5'), look(mine, 'B5'), look(mine, 'C5')]);
    expect(at(next, 'B9')!.v).toBe(at(mine, 'B9')!.v);
    expect(tabOf(next).changed).toBeUndefined();
    // It repeats in what it fits in a whole number of times, and otherwise goes in once.
    expect([look(some('A8', 1, 4), 'C8'), look(some('A8', 1, 3), 'C8')]).toEqual([look(mine, 'B5'), look(mine, 'C8')]);
  });
});

describe('a fresh copy of the sheet', () => {
  const mine = dress(book, 'A4:D5', { bold: true, fill: YELLOW });

  it('leaves the looks from here alone', () => {
    const again = load(mine);
    expect(tabOf(again)).toEqual(tabOf(mine));
    expect(tabOf(load(again)).dressed).toEqual(tabOf(mine).dressed);
  });

  it('has what Google changed about them since, and only that', () => {
    const again = load(mine, there((b) => dress(dress(b, 'A4', { fill: 'D9EAD3' }), 'D5', { italic: true })));
    expect([look(again, 'A4'), look(again, 'B4'), look(again, 'D5')]).toEqual([{ bold: true, fill: 'D9EAD3' }, { bold: true, fill: YELLOW }, { bold: true, italic: true, fill: YELLOW, format: '"$"#,##0' }]);
    // Those are the ones that Google has now, so the next copy changes nothing.
    expect(tabOf(load(again, there((b) => dress(dress(b, 'A4', { fill: 'D9EAD3' }), 'D5', { italic: true }))))).toEqual(tabOf(again));
  });

  it('knows when the sheet looks the same', () => {
    expect(tabOf(load(mine, there((b) => dress(b, 'A4:D5', { bold: true, fill: YELLOW })))).dressed).toBeUndefined();
  });

  it('has them with the same things when rows and columns came and went in the sheet itself', () => {
    const wide = setWidths(dress(mine, 'B10', { ink: '990000' }), THINGS, { 2: 300 });
    const step = (steps: LineStep[]) => there((b) => ({ ...b, tabs: steps.reduce((tabs, s) => tabsAfter(tabs, THINGS, s), b.tabs) }));
    const down = load(wide, step([{ at: 5, n: 2 }, { at: 1, n: 1, cols: true }]));
    expect([look(down, 'C4').bold, look(down, 'C5').bold, look(down, 'C7').bold, look(down, 'C12').ink]).toEqual([true, undefined, true, '990000']);
    expect(at(down, 'C12')!.v).toBe('Television');
    expect(tabOf(down).wide).toEqual({ 3: 300 });
    // The dishwasher is gone, and the kettle is in its row now.
    const up = load(wide, step([{ at: 5, n: 1, isOut: true }]));
    expect([at(up, 'B5')!.v, look(up, 'B5'), look(up, 'B9').ink]).toEqual(['Kettle', {}, '990000']);
    // Other words at the same place are still the same row.
    expect(look(load(wide, there((b) => type(b, { A5: 'Cellar', B5: 'Oven' }))), 'B5').bold).toBe(true);
  });

  it('keeps the kind of number that was typed here, until Google has one', () => {
    const typed = type(book, { J4: '$950', J5: '3/12/2026' });
    const pasted = (how: Look) => there((b) => enterCells(b, THINGS, [{ row: 4, col: 10, to: { v: 950 }, look: how }]));
    expect(look(load(typed), 'J5').format).toBe('d/mm/yyyy');
    expect(look(load(typed, pasted({})), 'J4').format).toBe('"$"#,##0.00');
    expect(look(load(typed, pasted({ format: '#,##0' })), 'J4').format).toBe('#,##0');
  });

  it('keeps the looks of new rows and of new tabs, also after they were pasted without any', () => {
    const row = type(dress(insertRows(book, THINGS, 5, 1, 4), 'B5', { fill: YELLOW }), { B5: 'Oven' });
    expect(look(load(row), 'B5')).toEqual({ fill: YELLOW });
    const has = load(row, there((b) => type({ ...b, tabs: tabsAfter(b.tabs, THINGS, { at: 5, n: 1 }) }, { B5: 'Oven' })));
    expect([look(has, 'B5'), look(has, 'D5'), tabOf(has).steps]).toEqual([{ fill: YELLOW }, look(book, 'D4'), undefined]);
    const tab = keepInView(dress(type(addTab(book, 'Picnic'), { A1: 'Ferry', B1: '$900' }, 'Picnic'), 'A1', { bold: true }, 'Picnic'), 'Picnic', { rows: 1 });
    const pasted = load(tab, there((b) => ({ ...b, tabs: [...b.tabs, { ...bare(tabOf(tab, 'Picnic')), stays: undefined }] })));
    expect([look(pasted, 'A1', 'Picnic'), look(pasted, 'B1', 'Picnic'), inView(tabOf(pasted, 'Picnic'))]).toEqual([{ bold: true }, { format: '"$"#,##0.00' }, { rows: 1, cols: 0 }]);
  });

  it('keeps them in a tab with another name, and in a copy of a tab', () => {
    const named = load(renameTab(mine, THINGS, 'At home'));
    expect(look(named, 'B5', 'At home')).toEqual({ bold: true, fill: YELLOW });
    const two = load(copyTab(mine, THINGS, 'At the bach'));
    expect([look(two, 'B5', 'At the bach'), look(two, 'B5')]).toEqual([look(mine, 'B5'), look(mine, 'B5')]);
  });
});

it('reads a master file of before looks could change here', () => {
  const tab = type(addTab(type(insertRows(book, THINGS, 5, 1, 4), { B5: 'Oven', J9: '$12' }), 'Picnic'), { B1: '$900' }, 'Picnic');
  const before = { ...tab, tabs: tab.tabs.map(({ dressed: _, ...t }) => t) };
  const read = readBook(writeBook(before).replace('"version": 6', '"version": 5'));
  expect(Object.keys(tabOf(read).dressed!).sort()).toEqual(['C5', 'D5', 'F5', 'G5', 'J9', 'M5', 'N5']);
  expect(tabOf(read, 'Picnic').dressed).toEqual({ B1: 0 });
  expect(read.tabs.filter((t) => t.dressed)).toHaveLength(2);
  expect([look(load(read), 'D5'), look(load(read), 'J9')]).toEqual([look(book, 'D4'), { format: '"$"#,##0.00' }]);
});

describe('what stays in view', () => {
  it('is up to you here, and a fresh copy leaves it alone', () => {
    const mine = keepInView(book, THINGS, { rows: 4 });
    expect([tabOf(mine).frozen, inView(tabOf(mine))]).toEqual([{ rows: 3, cols: 2 }, { rows: 4, cols: 2 }]);
    expect(inView(tabOf(load(mine)))).toEqual({ rows: 4, cols: 2 });
    expect(inView(tabOf(keepInView(mine, THINGS, { cols: 0 })))).toEqual({ rows: 4, cols: 0 });
    expect(tabOf(keepInView(mine, THINGS, { rows: 3 }))).toEqual(tabOf(book));
    expect(inView(tabOf(insertRows(mine, THINGS, 2, 1, 2)))).toEqual({ rows: 5, cols: 2 });
    expect(inView(tabOf(insertRows(mine, THINGS, 5, 1, 5)))).toEqual({ rows: 4, cols: 2 });
    expect(tabsForGoogle(mine)).toBeNull();
  });
});

describe('what goes by the text of a cell', () => {
  it('has it the way that Google writes it, whatever it looks like here', () => {
    const cents = type(book, { D4: '1899.45' });
    const round = dress(dress(cents, 'D4:G15', { format: '0' }), 'C4:C15', { format: 'mmm yyyy' });
    const assets = (b: Book) => copyForApp(b, part, LOADED).sheet.datasets.assets;
    expect(assets(round)).toEqual(assets(cents));
    const listed = (b: Book) => thingsIn(tabOf(b), calcOf(b, 46357.4), part, new Date(2026, 11, 1))!.all;
    expect(listed(round)).toEqual(listed(cents));
    // A day that was typed in an empty cell is one there as well.
    expect(assets(type(book, { C14: '3/12/2026' }))[14 - 3]).toContain('3/12/2026');
  });
});

describe('digits behind the point', () => {
  it('come and go one by one, in every part of a format', () => {
    const steps: [string | undefined, 1 | -1, unknown, string][] = [
      ['"$"#,##0.00', 1, 0, '"$"#,##0.000'], ['"$"#,##0.00', -1, 0, '"$"#,##0.0'], ['0.0', -1, 0, '0'], ['0', -1, 0, '0'], ['0%', 1, 0, '0.0%'],
      ['#,##0.00;[Red]-#,##0.00', -1, 0, '#,##0.0;[Red]-#,##0.0'], ['"0.00 is" 0.00', 1, 0, '"0.00 is" 0.000'], ['d/mm/yyyy', 1, 0, 'd/mm/yyyy'], ['0.00E+00', 1, 0, '0.00E+00'],
      [undefined, 1, 12.5, '0.00'], [undefined, -1, 12.5, '0'], [undefined, 1, 'words', '0.0'], ['General', -1, 1 / 3, '0.000000000'],
    ];
    for (const [format, by, value, next] of steps) expect(withDigits(format, by, value)).toBe(next);
    expect(asShown(1234.5, withDigits('"$"#,##0.00', 1))).toBe('$1,234.500');
  });
});

describe('what only looks another way here', () => {
  it('is listed by what it is, with the cells that have it', () => {
    const mine = keepInView(dress(dress(book, 'A4:B6', { bold: true, fill: YELLOW }), 'D3', { fill: null }), THINGS, { rows: 0 });
    expect(ownLooks(mine)).toEqual([{ tab: THINGS, cells: [{ spans: ['A4 to B6'], is: { bold: true, fill: YELLOW } }, { spans: ['D3'], is: { fill: null } }], stays: { rows: 0 } }]);
    expect(ownLooks(book)).toEqual([]);
    // Nobody sees whether an empty cell is bold.
    expect(ownLooks(dress(book, 'Z6', { bold: true }))).toEqual([]);
    expect(ownLooks(dress(book, 'Z6', { bold: true, fill: YELLOW }))[0].cells).toEqual([{ spans: ['Z6'], is: { fill: YELLOW } }]);
    // Google sees for itself what is pasted, and a new row looks like the one above it there too.
    expect(ownLooks(type(insertRows(book, THINGS, 5, 1, 4), { J9: '$12' }))).toEqual([]);
  });

  it('has the colours of Google’s own lists, by their names', () => {
    const all = [...FILLS, ...INKS].flat();
    expect(new Set(all.map((c) => c.hex)).size).toBe(all.length);
    expect(all.every((c) => /^[0-9A-F]{6}$/.test(c.hex) && !c.name.includes('undefined'))).toBe(true);
    expect([colourName(YELLOW), colourName('990000'), colourName('123456')]).toEqual(['light yellow 3', 'dark red 2', '#123456']);
    expect(coloursIn(tabOf(dress(book, 'A20:B29', { fill: YELLOW })), 'fill')[0]).toBe(YELLOW);
  });
});
