import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { FAKE_STOP } from '../sample/whatIfs';
import { fakeRows } from '../sample/world';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { readGoogleCopy } from './googleCopy';
import { monthRange } from './dates';
import { figuresOf } from './figures';
import { mergeGoogle } from './googleSync';
import { enter } from './planEdit';
import { Fault } from './sheetFormula';
import { calcOf, compareTabs } from './tabCalc';
import { enterCells, formatOf, keepTabs, kindOf, placeOf, readTyped, spans, tabsForGoogle, typedText } from './tabEdit';
import { cellIn, type Tab } from './tabs';
import { openWorkbook } from './xlsx';

const NOW = 46357.4;
const wb = openWorkbook(appSheet(fakeRows()).bytes);
const load = (book = emptyBook(), copy = wb) => mergeGoogle(book, readGoogleCopy(copy, TODAY), 'copy.xlsx', TODAY);
const book = load().book;
const tabOf = (b: Book, name: string) => b.tabs.find((t) => t.name === name)!;
const at = (tab: Tab, cell: string) => cellIn(tab, placeOf(cell).row, placeOf(cell).col);
/** What a cell comes to, with the tool's own figures. */
const value = (b: Book, tab: string, cell: string) => {
  const v = calcOf(b, NOW).value(tab, placeOf(cell).row, placeOf(cell).col);
  return v instanceof Fault ? v.name : v;
};
const type = (b: Book, tab: string, cells: Record<string, string>) =>
  enterCells(b, tab, Object.entries(cells).map(([cell, text]) => {
    const look = tabOf(b, tab).looks[at(tabOf(b, tab), cell)?.s ?? 0];
    const { look: next, ...to } = readTyped(text, look);
    return { ...placeOf(cell), to: Object.keys(to).length ? to : null, look: next };
  }));

describe('the other tabs of the workbook', () => {
  it('has all of them but the planning and the bank tab, in their order', () => {
    expect(book.tabs.map((t) => t.name)).toEqual(['Notes', 'AppConfig', 'Later', 'Stop early', 'Loan faster', 'Rates now', 'Things at home']);
    expect(book.behind.map((t) => t.name)).toEqual(['Plan', 'Bank']);
  });

  it('keeps formulas, numbers and what cells look like', () => {
    const tab = tabOf(book, 'Stop early');
    expect(tab.frozen).toEqual({ rows: 10, cols: 1 });
    expect(tab.widths[1]).toBe(175);
    expect(at(tab, 'A12')).toEqual({ f: 'A11+1' });
    expect(at(tab, 'B3')).toMatchObject({ v: 45 });
    const look = (cell: string) => tab.looks[at(tab, cell)!.s!];
    expect(look('B4')).toEqual({ format: '0.0%', fill: 'E6F2F6' });
    expect(look('C10')).toEqual({ fill: '33547F', ink: 'FFFFFF', bold: true });
    // An empty cell with a colour is there for its colour.
    expect(at(tab, 'D3')).toEqual({ s: expect.any(Number) });
    expect(look('D3')).toEqual({ fill: 'FFF7CC' });
  });

  it('takes what only Google can work out from what its export hides it in, with the last value', () => {
    const tab = tabOf(book, 'Rates now');
    expect(at(tab, 'B1')).toMatchObject({ f: 'GOOGLEFINANCE("CURRENCY:NZDUSD")', v: 0.59 });
    expect(value(book, 'Rates now', 'B2')).toBe(59);
    expect(calcOf(book, NOW).kept('Rates now', 1, 2)).toBe('GOOGLEFINANCE');
  });

  it('works out the same as the sheet, with the tool’s own figures for the plan and the bank', () => {
    const { asGoogle } = load();
    const all = compareTabs(asGoogle, wb, NOW);
    expect(all).toMatchObject({ kept: 1, daily: 0, differences: [] });
    expect(all.checked).toBeGreaterThan(400);
    // It would say so when something is different.
    expect(compareTabs(type(asGoogle, 'Stop early', { B4: '6%' }), wb, NOW).differences[0]).toMatchObject({ tab: 'Stop early', cell: 'F11' });
  });

  it('follows a change to the plan, and to a figure in the tab', () => {
    const more = enter(book, [{ when: '2027-03', key: 'groceries', entry: 5000 }]);
    const inYear = (b: Book) => figuresOf(b).sum(monthRange('2027-01', '2027-12'), book.plan.find((c) => c.name === 'All spending')!.key);
    expect(inYear(more)).toBeGreaterThan(inYear(book) + 3000);
    expect(value(book, 'Stop early', 'B5')).toBeCloseTo(inYear(book), 6);
    expect(value(more, 'Stop early', 'B5')).toBeCloseTo(inYear(more), 6);
    const stop = (b: Book) => tabOf(b, 'Stop early').cells.findIndex((_, r) => r >= 10 && value(b, 'Stop early', `D${r + 1}`) === 0) + 1;
    expect(value(book, 'Stop early', `A${stop(book)}`)).toBe(FAKE_STOP);
    const early = type(book, 'Stop early', { B8: '50' });
    expect(value(early, 'Stop early', `A${stop(early)}`)).toBe(50);
    expect(Number(value(early, 'Stop early', 'G56'))).toBeLessThan(Number(value(book, 'Stop early', 'G56')));
  });

  it('reads bank rows from the tool, and says which it doesn’t know', () => {
    expect(value(book, 'Loan faster', 'E8')).toBeGreaterThan(0);
    // The running balance of the bank’s table isn’t something that the tool has.
    const balance = type(book, 'Notes', { B1: '=Bank!Z3+1', C1: '=Bank!AB3', D1: '=Bank!Q1' });
    expect(calcOf(balance, NOW).kept('Notes', 1, 2)).toBe('Bank!Z3');
    expect([value(balance, 'Notes', 'C1'), value(balance, 'Notes', 'D1')]).toEqual([null, wb.sheet('Bank')!.value(1, 17)]);
  });

  it('comes back from the master file as it was, with filled formulas written once', () => {
    const changed = type(book, 'Notes', { A2: '^ up', A3: '=1+1', A4: "'=x", B4: 'TRUE' });
    const text = writeBook(changed);
    const again = readBook(text);
    expect(again.tabs).toEqual(changed.tabs);
    expect(again.behind).toEqual(changed.behind);
    expect(writeBook(again)).toBe(text);
    expect(text.split('=C11+D11-E11+F11')).toHaveLength(2);
    expect(text).not.toContain('C12+D12');
  });
});

describe('typing into them', () => {
  it('reads numbers, percentages, dates and words as a sheet does', () => {
    expect(readTyped('1,234.5')).toEqual({ v: 1234.5 });
    expect(readTyped('5%')).toEqual({ v: 0.05, look: { format: '0%' } });
    expect(readTyped('$12.50')).toEqual({ v: 12.5, look: { format: '"$"#,##0.00' } });
    expect(readTyped('25/12/2026')).toEqual({ v: 46381, look: { format: 'd/mm/yyyy' } });
    expect(readTyped('5', { format: '0.0%' })).toEqual({ v: 0.05 });
    expect(readTyped('true')).toEqual({ v: true });
    expect(readTyped("'5")).toEqual({ v: '5' });
    expect(readTyped('  ')).toEqual({});
    // In capitals, as Google writes it, or else it wouldn’t move along when it is copied.
    expect(readTyped(`=sum(b4:c$10)*b4+'Stop b4'!k7-count(c:c)&"b4"`)).toEqual({ f: `SUM(B4:C$10)*B4+'Stop b4'!K7-COUNT(C:C)&"b4"` });
    // What is still open at the end is closed, as Google does it.
    expect(readTyped('=SUM(B4;ROUND(C4,1')).toEqual({ f: 'SUM(B4;ROUND(C4,1))' });
    expect(() => readTyped('=(SUM(B4)*2,')).toThrow('A bracket isn’t closed.');
    expect(() => readTyped('=GOOGLEFINANCE("X")')).toThrow('The tool can’t work out GOOGLEFINANCE.');
  });

  it('writes a formula in capitals, but not its words or the names of tabs', () => {
    const f = (text: string) => readTyped(text).f;
    expect(f('=sum(b4:b9)*$c$2')).toBe('SUM(B4:B9)*$C$2');
    expect(f('=sumif(a:a,"kitchen b4",d:d)')).toBe('SUMIF(A:A,"kitchen b4",D:D)');
    expect(f("='Stop early'!b4+Rates!c5")).toBe("'Stop early'!B4+Rates!C5");
    expect(f('=if(a1>0,round(a1/2,1),"")')).toBe('IF(A1>0,ROUND(A1/2,1),"")');
  });

  it('knows which numbers can be added up', () => {
    expect([undefined, '"$"#,##0', '0.0%', 'd mmm yyyy', '"days" 0'].map(kindOf)).toEqual(['number', 'number', 'percent', 'date', 'number']);
  });

  it('says cells beside or under each other as one', () => {
    expect(spans(['B5', 'A5', 'C5'])).toEqual(['A5 to C5']);
    expect(spans(['A5', 'B5', 'A6', 'B6', 'D6', 'A7'])).toEqual(['A5 to B6', 'D6', 'A7']);
    expect(spans(['Z9', 'AA9', 'A10'])).toEqual(['Z9 to AA9', 'A10']);
    expect(spans([])).toEqual([]);
  });

  it('shows a cell the way that it would be typed', () => {
    expect(typedText({ f: 'B4*2', v: 3 }, undefined)).toBe('=B4*2');
    expect(typedText({ v: 0.062 }, { format: '0%' })).toBe('6.2%');
    expect(typedText({ v: 46381 }, { format: 'mmm yyyy' })).toBe('25/12/2026');
    expect(typedText({ v: '5' }, undefined)).toBe("'5");
    expect(typedText({ v: 0.1 + 0.2 }, undefined)).toBe('0.3');
    expect(typedText(undefined, undefined)).toBe('');
  });

  it('writes the number of a new formula like the first cell that it looks at', () => {
    const like = (f: string, name = 'Stop early') => formatOf(f, book.tabs, name);
    expect(like('G11/12')).toBe('"$"#,##0');
    expect(like('SUM(B4:B5)*2')).toBe('0.0%');
    expect(like("ROUND('Stop early'!C12,0)", 'Notes')).toBe('"$"#,##0');
    expect(like('A8+30', 'Loan faster')).toBe('mmm yyyy');
    // Days between two dates, a count and a year aren’t of that kind.
    for (const f of ['A9-A8', 'COUNT(B8:B9)', 'YEAR(A8)', '2*3']) expect([f, like(f, 'Loan faster')]).toEqual([f, undefined]);
  });

  it('remembers what Google has until the cell is that again', () => {
    const one = type(book, 'Stop early', { B8: '55' });
    const two = type(one, 'Stop early', { B8: '50', H1: 'mine' });
    expect(tabOf(two, 'Stop early').changed).toEqual({ B8: { v: 59 }, H1: null });
    const back = type(two, 'Stop early', { B8: '59', H1: '' });
    expect(tabOf(back, 'Stop early').changed).toBeUndefined();
    expect(at(tabOf(back, 'Stop early'), 'H1')).toBeUndefined();
    expect(at(tabOf(back, 'Stop early'), 'B8')).toEqual(at(tabOf(book, 'Stop early'), 'B8'));
    // Nothing happens when it is the same.
    expect(type(book, 'Stop early', { B8: '59' })).toBe(book);
  });

  it('gives blocks of changed cells to paste, and those to empty', () => {
    const changed = type(book, 'Stop early', { B3: '46', B4: '4.5%', B5: '=40000*1.1', C4: 'less', D20: '1', A1: '' });
    expect(tabsForGoogle(changed)).toEqual({
      tabs: [],
      lines: [],
      blocks: [
        { tab: 'Stop early', from: 'B3', to: 'B5', cells: 3, text: '46\n4.5%\n=40000*1.1' },
        { tab: 'Stop early', from: 'C4', to: 'C4', cells: 1, text: 'less' },
        { tab: 'Stop early', from: 'D20', to: 'D20', cells: 1, text: '1' },
      ],
      empty: [{ tab: 'Stop early', cells: ['A1'] }],
    });
    expect(tabsForGoogle(book)).toBeNull();
    const wide = type(book, 'Notes', { B2: '1', C2: '2', B3: '31/12/2026', C3: '4' });
    expect(tabsForGoogle(wide)!.blocks).toEqual([{ tab: 'Notes', from: 'B2', to: 'C3', cells: 4, text: '1\t2\n2026/12/31\t4' }]);
  });

  it('keeps them over a fresh copy of the sheet, unless the sheet changed the same cell', () => {
    const mine = type(book, 'Stop early', { B8: '55', B3: '46' });
    const again = load(mine);
    expect(again.tabClashes).toEqual([]);
    expect(tabOf(again.book, 'Stop early').changed).toEqual({ B8: { v: 59 }, B3: { v: 45 } });
    expect(value(again.book, 'Stop early', 'B8')).toBe(55);

    const theirs = type(book, 'Stop early', { B8: '58', B3: '46' }).tabs.map(({ changed: _, ...t }): Tab => t);
    const { tabs, clashes } = keepTabs(theirs, mine.tabs);
    expect(clashes).toEqual([{ tab: 'Stop early', cell: 'B8', mine: { v: 55 }, google: { v: 58 } }]);
    // The other one is there now.
    expect(tabs).toEqual(theirs);
    // A tab that isn’t in the copy stays while it has something of yours.
    expect(keepTabs([], mine.tabs).tabs.map((t) => t.name)).toEqual(['Stop early']);
  });
});
