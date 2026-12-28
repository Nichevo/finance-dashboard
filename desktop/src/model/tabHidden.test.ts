import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { THINGS_AT_HOME as THINGS } from '../sample/whatIfs';
import { fakeRows } from '../sample/world';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import type { LineStep } from './rowSteps';
import { tabsForGoogle } from './tabEdit';
import { gapsIn, hiddenHere, outOfSight, shownHere, showLines } from './tabHidden';
import { insertColumns, insertRows, removeColumns, tabsAfter } from './tabRows';
import { tabsCopy } from './tabsCopy';
import type { Tab } from './tabs';
import { openWorkbook } from './xlsx';

const NOW = 46357.4;
const copy = readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY);
/** A fresh copy of the sheet, that hides these rows and columns of the list, after these steps in it. */
const fresh = (rows: number[], cols: number[], steps: LineStep[] = []) => {
  const tabs = copy.tabs.map((t): Tab => (t.name === THINGS ? { ...t, hidden: { rows, cols } } : t));
  return { ...copy, tabs: steps.reduce((all, s) => tabsAfter(all, THINGS, s), tabs) };
};
const load = (book: Book, google: typeof copy) => mergeGoogle(book, google, 'copy.xlsx', TODAY).book;
const tabOf = (b: Book, name = THINGS) => b.tabs.find((t) => t.name === name)!;
const out = (b: Book, way: 'rows' | 'cols' = 'cols') => [...hiddenHere(tabOf(b), way)].sort((x, y) => x - y);
const book = load(emptyBook(), fresh([8], [4, 5, 7]));

describe('what is out of sight in a tab', () => {
  it('is what the sheet hides, until it is shown here', () => {
    expect([out(book), out(book, 'rows')]).toEqual([[4, 5, 7], [8]]);
    const some = showLines(book, THINGS, 'cols', [5], true);
    expect([out(some), shownHere(tabOf(some), 'cols')]).toEqual([[4, 7], [5]]);
    expect(out(showLines(some, THINGS, 'rows', [8], true), 'rows')).toEqual([]);
    // That is for the tool only, and nothing for Google.
    expect(tabOf(some).hidden).toEqual({ rows: [8], cols: [4, 5, 7] });
    expect(tabsForGoogle(some)).toBeNull();
  });

  it('is what someone hides here as well', () => {
    const some = showLines(book, THINGS, 'cols', [2, 3], false);
    expect(out(some)).toEqual([2, 3, 4, 5, 7]);
    expect(shownHere(tabOf(some), 'cols')).toEqual([]);
    expect(readBook(writeBook(some)).tabs).toEqual(some.tabs);
  });

  it('only remembers what isn’t as in the sheet', () => {
    const there = showLines(showLines(book, THINGS, 'cols', [2, 5], true), THINGS, 'cols', [3], false);
    expect(tabOf(there).show).toEqual({ cols: { 3: false, 5: true } });
    expect(tabOf(showLines(showLines(there, THINGS, 'cols', [3], true), THINGS, 'cols', [5], false)).show).toBeUndefined();
    expect(showLines(book, THINGS, 'cols', [4, 5], false)).toBe(book);
    expect(showLines(book, 'Nowhere', 'cols', [4], true)).toBe(book);
  });

  it('moves along when rows and columns come and go', () => {
    const some = showLines(showLines(book, THINGS, 'cols', [5], true), THINGS, 'rows', [10], false);
    const more = insertRows(insertColumns(some, THINGS, 3, 2, 3), THINGS, 9, 1, 9);
    expect([out(more), shownHere(tabOf(more), 'cols'), out(more, 'rows')]).toEqual([[6, 9], [7], [8, 11]]);
    // Without the column that was shown, there is nothing left to remember about columns.
    const less = tabOf(removeColumns(some, THINGS, 5, 1).book);
    expect([less.hidden.cols, less.show]).toEqual([[4, 6], { rows: { 10: false } }]);
  });
});

describe('a fresh copy of the sheet', () => {
  const mine = showLines(showLines(showLines(book, THINGS, 'cols', [5], true), THINGS, 'cols', [2], false), THINGS, 'rows', [6], false);

  it('leaves what was shown and hidden here alone', () => {
    const again = load(mine, fresh([8], [4, 5, 7]));
    expect([out(again), out(again, 'rows')]).toEqual([[2, 4, 7], [6, 8]]);
    // What the sheet hides since then goes out of sight, and what it shows comes back.
    expect(out(load(mine, fresh([], [4, 5, 9])))).toEqual([2, 4, 9]);
  });

  it('finds the same columns when others came in there', () => {
    const again = load(mine, fresh([8], [4, 5, 7], [{ at: 3, n: 1, cols: true }]));
    expect([out(again), shownHere(tabOf(again), 'cols')]).toEqual([[2, 5, 8], [6]]);
  });

  it('has nothing to remember once the sheet is like that too', () => {
    expect(tabOf(load(mine, fresh([6, 8], [2, 4, 7]))).show).toBeUndefined();
  });
});

describe('the spreadsheet copy', () => {
  it('hides the same', () => {
    const some = showLines(showLines(book, THINGS, 'cols', [5], true), THINGS, 'rows', [10], false);
    const tab = tabsCopy(some, NOW, []).tabs.find((t) => t.name === THINGS)!;
    expect(tab.hidden!.flatMap((is, i) => (is ? [i + 1] : []))).toEqual([4, 7]);
    expect(tab.hiddenRows).toEqual([8, 10]);
  });
});

describe('saying what is out of sight', () => {
  it('goes by name, and takes those without one together', () => {
    const names: Record<number, string> = { 6: 'Total', 9: 'Inheritance' };
    expect(outOfSight([3, 4, 5, 6, 8, 9, 12], (c) => names[c] ?? '')).toEqual([
      { first: 3, last: 5, name: '' }, { first: 6, last: 6, name: 'Total' }, { first: 8, last: 8, name: '' }, { first: 9, last: 9, name: 'Inheritance' }, { first: 12, last: 12, name: '' },
    ]);
  });

  it('is where the table goes on behind it', () => {
    expect([...gapsIn([3, 4, 8, 9], [1, 2, 5, 6, 7])]).toEqual([[0, [1, 2]], [2, [5, 6, 7]]]);
    // Nothing comes after the last one in a list, so only the line below the table can say so.
    expect([...gapsIn([1, 2], [3])]).toEqual([]);
    expect([...gapsIn([], [3])]).toEqual([]);
  });
});
