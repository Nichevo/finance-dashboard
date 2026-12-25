import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, type Book } from './book';
import { figuresOf } from './figures';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { worthsOf } from './holdings';
import { spreadsheetOf } from './spreadsheet';
import { enterCells, placeOf, readTyped } from './tabEdit';
import { tabsCopy } from './tabsCopy';
import { readTab, type Tab } from './tabs';
import { openWorkbook, type Cell } from './xlsx';

const load = () => mergeGoogle(emptyBook(), readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY), 'copy.xlsx', TODAY).book;
const book = load();
const type = (b: Book, tab: string, cells: Record<string, string>) => enterCells(b, tab, Object.entries(cells).map(([cell, text]) => ({ ...placeOf(cell), to: readTyped(text) })));
const wb = openWorkbook(spreadsheetOf(book, 'v7', TODAY));
const cell = (tab: string, at: string, from = wb): Cell | undefined => from.sheet(tab)!.get(placeOf(at).row, placeOf(at).col);
/** The tabs of the copy, without the rest of it. */
const made = (b: Book, taken: string[] = []) => tabsCopy(b, 46357.4, taken, { figures: figuresOf(b), worths: worthsOf(b, figuresOf(b)), at: (key, month) => `Planning!${key.length}${month}` });

describe('the other tabs in the spreadsheet copy', () => {
  it('are all there, behind the tool’s own', () => {
    expect(wb.names.slice(wb.names.indexOf('Bank rows'))).toEqual(['Bank rows', 'Notes', 'AppConfig', 'Later', 'Stop early', 'Loan faster', 'Rates now', 'Things at home', 'Plan in Google', 'About this copy']);
  });

  it('look the way that they do in the sheet', () => {
    for (const was of book.tabs) {
      const again = readTab(was.name, wb.sheet(was.name)!, 'Bank');
      // Two looks can be the same one there, and a number of the one is another number of the other.
      const look = (t: Tab) => t.cells.map((line) => Array.from(line, (c) => (c?.s === undefined ? null : t.looks[c.s])));
      expect([again.name, look(again)]).toEqual([was.name, look(was)]);
      expect([again.frozen, again.hidden, again.widths]).toEqual([was.frozen, was.hidden, was.widths]);
    }
  });

  it('keep their formulas, which look at the plan where they always did', () => {
    const f = cell('Stop early', 'B5')!.f!;
    expect(f).toMatch(/^'Plan in Google'!K\d+$|^'Plan in Google'!\w+$/);
    expect(cell('Stop early', 'G11')).toMatchObject({ f: 'C11+D11-E11+F11' });
    // The total of a year is worked out there, and its months come from the copy's own table. So a change in that comes through.
    const year = cell('Plan in Google', f.split('!')[1])!;
    expect(year.v).toBeCloseTo(cell('Stop early', 'B5')!.v as number, 6);
    const [, letters, first] = year.f!.match(/\*([A-Z]+)\$(\d+):[A-Z]+\$\d+\)$/)!;
    const month = cell('Plan in Google', `${letters}${first}`)!;
    expect(month.f).toMatch(/^Planning!([A-Z]+)\d+$/);
    expect(cell('Planning', month.f!.split('!')[1])!.v).toBeCloseTo(month.v as number, 6);
    // Everything together is added up there too, from what each holding is worth in the copy.
    const all = cell('Plan in Google', cell('Stop early', 'B6')!.f!.match(/^'Plan in Google'!(\w+)\+'Loan faster'!B1$/)![1])!;
    const one = cell('Plan in Google', all.f!.split('+')[0])!;
    expect(one.f).toMatch(/^Holdings![A-Z]+\d+$/);
    expect(cell('Holdings', one.f!.split('!')[1])!.v).toBeCloseTo(one.v as number, 6);
  });

  it('only have the figures of the plan that are looked at', () => {
    // The names of the months, one total with its months, the years below them, and what everything is worth.
    expect([...wb.sheet('Plan in Google')!.cells()].length).toBeLessThan(100);
    expect(made({ ...book, tabs: book.tabs.filter((t) => t.name === 'Notes') }).tabs.map((t) => t.name)).toEqual(['Notes']);
    expect(made({ ...book, tabs: [] })).toEqual({ tabs: [], noRows: 0 });
  });

  it('have the value alone where a formula looks at the bank tab, and say how many', () => {
    expect(cell('Loan faster', 'E8')).toMatchObject({ v: expect.any(Number) });
    expect(cell('Loan faster', 'E8')!.f).toBeUndefined();
    const about = wb.sheet('About this copy')!;
    const lines = Array.from({ length: about.lastRow }, (_, i) => about.text(i + 1, 1)).join('\n');
    expect(lines).toContain('Plan in Google has them there');
    expect(lines).toContain('So do the 27 formulas that look at the bank tab');
  });

  it('write what only Google can work out the way that Google does, so that it comes back there', () => {
    expect(cell('Rates now', 'B1')).toMatchObject({ v: 0.59, f: 'IFERROR(__xludf.DUMMYFUNCTION("GOOGLEFINANCE(""CURRENCY:NZDUSD"")"),0.59)' });
    expect(readTab('Rates now', wb.sheet('Rates now')!, 'Bank').cells[0][1]).toMatchObject({ f: 'GOOGLEFINANCE("CURRENCY:NZDUSD")', v: 0.59 });
  });

  it('write formulas so that other programs can read them', () => {
    const b = type(book, 'Notes', { B1: '=IFS(A2>1,"IFS(",TRUE,"no")', B2: '=SUM(C4:C)', B3: '=1/0', B4: 'TRUE', B5: '=LET(x,2,x*3)', B6: "=SUM('Stop early'!B7:B8)", B7: "=Later!A2&\"Plan!A1\"", B8: '=1>2' });
    const notes = made(b).tabs.find((t) => t.name === 'Notes')!;
    const at = (row: number) => notes.rows[row - 1]![1];
    expect(at(1)).toMatchObject({ f: '_xlfn.IFS(A2>1,"IFS(",TRUE,"no")', v: 'no' });
    expect(at(2)).toMatchObject({ f: 'SUM(C4:C1048576)', v: 0 });
    expect(at(3)).toMatchObject({ f: '1/0', fault: '#DIV/0!' });
    expect(at(4)).toMatchObject({ v: true });
    expect(at(5)).toMatchObject({ f: 'IFERROR(__xludf.DUMMYFUNCTION("LET(x,2,x*3)"),6)', v: 6 });
    expect(at(6)).toMatchObject({ f: "SUM('Stop early'!B7:B8)" });
    expect(at(7)).toMatchObject({ f: 'Later!A2&"Plan!A1"', v: '50Plan!A1' });
    const copy = openWorkbook(spreadsheetOf(b, 'v8', TODAY)).sheet('Notes')!;
    expect([copy.value(3, 2), copy.value(4, 2), copy.value(8, 2)]).toEqual([undefined, true, false]);
    expect(copy.get(3, 2)!.f).toBe('1/0');
  });

  it('have another name when the copy has a tab with theirs, or when it is too long', () => {
    const long = 'What if both of us stop working in ten years';
    const b = { ...book, tabs: book.tabs.map((t) => (t.name === 'Later' ? { ...t, name: 'Holdings' } : t.name === 'Notes' ? { ...t, name: long } : t)) };
    const { tabs } = made(type(b, long, { B1: '=Holdings!A2', B2: '=IF(TRUE,Holdings!A2,"Holdings!A2")' }), ['Planning', 'Holdings']);
    expect(tabs.map((t) => t.name).slice(0, 3)).toEqual([long.slice(0, 31), 'AppConfig', 'Holdings (2)']);
    expect(tabs[0].rows[0]![1]).toMatchObject({ f: "'Holdings (2)'!A2", v: 50 });
    expect(tabs[0].rows[1]![1]).toMatchObject({ f: "IF(TRUE,'Holdings (2)'!A2,\"Holdings!A2\")", v: 50 });
  });
});
