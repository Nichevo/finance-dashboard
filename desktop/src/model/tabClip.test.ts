import { describe, expect, it } from 'vitest';
import { cellName } from './sheetFormula';
import { emptyBook, type Book } from './book';
import { clipAfter, copyArea, fillArea, pasteArea, pasteInto, type TabArea } from './tabClip';
import { enterCells, enterTab, placeOf, readTyped } from './tabEdit';
import { insertColumns, insertRows, removeColumns, removeRows } from './tabRows';
import { cellIn, type Tab } from './tabs';

const EMPTY: Tab = { name: 'What if', cells: [], looks: [{}, { format: '0.0%' }, { fill: 'FFF7CC', bold: true }], widths: {}, hidden: { rows: [], cols: [] }, frozen: { rows: 0, cols: 0 } };
/** A tab with these typed in. */
const typed = (cells: Record<string, string>, tab = EMPTY) => enterTab(tab, Object.entries(cells).map(([cell, text]) => ({ ...placeOf(cell), to: readTyped(text) })));
/** "B2:C4" as its rows and columns. */
const area = (range: string): TabArea => {
  const [a, b] = range.split(':').map(placeOf);
  const count = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return { rows: count(a.row, b.row), cols: count(a.col, b.col) };
};
const all = (tab: Tab) => Object.fromEntries(tab.cells.flatMap((line, r) => line.flatMap((c, i) => (c?.f !== undefined || c?.v !== undefined ? [[cellName(r + 1, i + 1), c.f !== undefined ? `=${c.f}` : c.v]] : []))));
const text = (tab: Tab) => (row: number, col: number) => String(cellIn(tab, row, col)?.v ?? '');
/** Everything from this cell on. */
const from = (cell: string) => ({ rows: Array.from({ length: 30 }, (_, i) => placeOf(cell).row + i), cols: Array.from({ length: 30 }, (_, i) => placeOf(cell).col + i) });
const paste = (tab: Tab, cell: string, what: string, clip: Parameters<typeof pasteArea>[4], picked = { rows: 1, cols: 1 }) => pasteArea(tab, from(cell), picked, what, clip);

describe('copying cells of a tab', () => {
  const tab = typed({ A1: '100', A2: '=A1*(1+$B$1)', B1: '5%', B2: 'on\ntwo lines' });

  it('gives their text, on one line each', () => {
    expect(copyArea(tab, area('A1:B2'), text(tab)).text).toBe('100\t0.05\n\ton two lines');
  });

  it('moves the formulas along when they are pasted here', () => {
    const clip = copyArea(tab, area('A2:A2'), () => '105');
    expect(all(enterTab(tab, paste(tab, 'A3', '105', clip).entries))).toMatchObject({ A3: '=A2*(1+$B$1)' });
    // Another program can put a new line behind it.
    expect(all(enterTab(tab, paste(tab, 'C5', '105\r\n', clip).entries))).toMatchObject({ C5: '=C4*(1+$B$1)' });
    // Once something else was copied, it is that.
    expect(all(enterTab(tab, paste(tab, 'C5', '106', clip).entries))).toMatchObject({ C5: 106 });
  });

  it('leaves the formulas as they are when they were cut out', () => {
    const clip = copyArea(tab, area('A2:A2'), () => '105', true);
    expect(all(enterTab(tab, paste(tab, 'C5', '105', clip).entries))).toMatchObject({ C5: '=A1*(1+$B$1)' });
  });

  it('takes along what the cells look like', () => {
    const [row, col] = [1, 1];
    const like = enterTab(tab, [{ row, col, to: { v: 100 }, look: { fill: 'FFF7CC', bold: true } }]);
    const next = enterTab(like, paste(like, 'D4', '100', copyArea(like, area('A1:A1'), text(like))).entries);
    expect(next.looks[cellIn(next, 4, 4)!.s!]).toEqual({ fill: 'FFF7CC', bold: true });
  });
});

describe('moving cells of a tab', () => {
  const NAME = EMPTY.name;
  const start = typed({ A1: '100', A2: '200', B1: '=A1*2', B2: '=A2*2+A1', C1: '=SUM(A1:A2)', C2: '=SUM(A1:A9)', C3: '=$A2' });
  const other = typed({ A1: "='What if'!B2", A2: '=B2' }, { ...EMPTY, name: 'Other' });
  const book: Book = { ...emptyBook(), tabs: [start, other] };
  const tabOf = (b: Book, name = NAME) => b.tabs.find((t) => t.name === name)!;
  /** What cutting out does: the cells are copied, and then emptied. */
  const cut = (b: Book, range: string) => {
    const [tab, { rows, cols }] = [tabOf(b), area(range)];
    return { clip: copyArea(tab, { rows, cols }, text(tab), true), b: enterCells(b, NAME, rows.flatMap((row) => cols.map((col) => ({ row, col, to: null })))) };
  };
  const pasteCut = (b: Book, cell: string, clip: ReturnType<typeof copyArea>) => pasteInto(b, NAME, paste(tabOf(b), cell, clip.text, clip));

  it('has every formula look at them where they are now', () => {
    const { b, clip } = cut(book, 'A2:B2');
    const next = pasteCut(b, 'A6', clip);
    expect(all(tabOf(next))).toEqual({ A1: 100, B1: '=A1*2', A6: 200, B6: '=A6*2+A1', C1: '=SUM(A1:A2)', C2: '=SUM(A1:A9)', C3: '=$A6' });
    expect(all(tabOf(next, 'Other'))).toEqual({ A1: "='What if'!B6", A2: '=B2' });
  });

  it('takes a range along only as a whole', () => {
    const { b, clip } = cut(book, 'A1:A2');
    expect(all(tabOf(pasteCut(b, 'E5', clip)))).toEqual({ E5: 100, E6: 200, B1: '=E5*2', B2: '=E6*2+E5', C1: '=SUM(E5:E6)', C2: '=SUM(A1:A9)', C3: '=$E6' });
  });

  it('moves a row to a new one, also when rows were put in after it was cut out', () => {
    const { b, clip } = cut(book, 'A2:C2');
    const step = { at: 1, n: 1 };
    const wider = insertRows(b, NAME, step.at, step.n, 1);
    const now = clipAfter(clip, tabOf(wider), step)!;
    const next = tabOf(pasteCut(wider, 'A1', now));
    expect(all(next)).toEqual({ A1: 200, B1: '=A1*2+A2', C1: '=SUM(A2:A10)', A2: 100, B2: '=A2*2', C2: '=SUM(A2:A3)', C4: '=$A1' });
    // What was copied before the new row doesn't know where its cells are.
    expect(all(tabOf(pasteCut(wider, 'A1', clip))).B1).not.toBe('=A1*2+A2');
  });

  it('forgets what was copied once its rows are taken out', () => {
    const { rows, cols } = area('A1:C2');
    const clip = copyArea(start, { rows, cols }, text(start));
    const less = removeRows(book, NAME, 1, 1).book;
    expect(clipAfter(clip, tabOf(less), { at: 1, n: 1, isOut: true })).toBeNull();
    const below = clipAfter(copyArea(start, area('A2:B2'), text(start)), tabOf(less), { at: 1, n: 1, isOut: true })!;
    expect(all(enterTab(tabOf(less), paste(tabOf(less), 'A4', below.text, below).entries))).toMatchObject({ A4: 200, B4: '=A4*2+#REF!' });
  });

  it('moves a column to a new one, and forgets it once that is taken out', () => {
    const { b, clip } = cut(book, 'A1:B2');
    const step = { at: 1, n: 2, cols: true } as const;
    const wider = insertColumns(b, NAME, step.at, step.n, 1);
    const now = clipAfter(clip, tabOf(wider), step)!;
    expect(all(tabOf(pasteCut(wider, 'A1', now)))).toEqual({ A1: 100, A2: 200, B1: '=A1*2', B2: '=A2*2+A1', E1: '=SUM(A1:A2)', E2: '=SUM(C1:C9)', E3: '=$A2' });
    const less = removeColumns(book, NAME, 2, 1).book;
    expect(clipAfter(copyArea(start, area('A1:C1'), text(start)), tabOf(less), { at: 2, n: 1, isOut: true, cols: true })).toBeNull();
  });

  it('copies them to another tab, with their formulas and their looks', () => {
    const { b, clip } = cut(book, 'A1:B2');
    const wider = insertRows(b, NAME, 1, 1, 1);
    // Rows that came in where they were copied don't matter in another tab.
    const now = clipAfter(clip, tabOf(wider), { at: 1, n: 1 })!;
    expect(clipAfter(now, tabOf(wider, 'Other'), { at: 1, n: 1, isOut: true })).toBe(now);
    const next = pasteInto(wider, 'Other', paste(tabOf(wider, 'Other'), 'C3', now.text, now));
    expect(all(tabOf(next, 'Other'))).toMatchObject({ C3: 100, C4: 200, D3: '=C3*2', D4: '=C4*2+C3' });
    // What looked at them where they were still does.
    expect(all(tabOf(next))).toEqual(all(tabOf(wider)));
    const rates: Tab = { ...EMPTY, name: 'Rates', cells: [[{ v: 0.05, s: 2 }]] };
    const pasted = enterTab(tabOf(book), paste(tabOf(book), 'E1', '5%', copyArea(rates, area('A1:A1'), () => '5%')).entries);
    expect(pasted.looks[cellIn(pasted, 1, 5)!.s!]).toEqual(EMPTY.looks[2]);
  });
});

describe('pasting text from elsewhere', () => {
  it('reads it the way that it would be typed', () => {
    const { entries, bad } = paste(EMPTY, 'B2', '$1,234.50\t5%\n=B2*2\tNote', null);
    expect(bad).toBe(0);
    expect(all(enterTab(EMPTY, entries))).toEqual({ B2: 1234.5, C2: 0.05, B3: '=B2*2', C3: 'Note' });
  });

  it('fills the selection when it fits a whole number of times', () => {
    expect(paste(EMPTY, 'A1', '1\t2', null, { rows: 3, cols: 4 }).entries).toHaveLength(12);
    expect(paste(EMPTY, 'A1', '1\t2', null, { rows: 1, cols: 3 }).entries).toHaveLength(2);
  });

  it('goes on past the end of the tab, and says how many formulas it couldn’t read', () => {
    const { entries, bad } = pasteArea(EMPTY, { rows: [1, 2], cols: [1] }, { rows: 1, cols: 1 }, '1\t2\n3\t4\n5\t=NOPE(1)', null);
    expect(entries.map((e) => cellName(e.row, e.col))).toEqual(['A1', 'B1', 'A2', 'B2', 'A3']);
    expect(bad).toBe(1);
  });

  it('empties the cells that it has nothing for', () => {
    expect(paste(EMPTY, 'A1', 'x\t\ty', null).entries.map((e) => e.to)).toEqual([{ v: 'x' }, null, { v: 'y' }]);
    expect(paste(EMPTY, 'A1', '', null)).toEqual({ entries: [], bad: 0 });
  });
});

describe('filling cells', () => {
  it('repeats what is there, with the formulas moved', () => {
    const tab = typed({ A1: '7', B1: '=A1*2' });
    expect(all(enterTab(tab, fillArea(tab, area('A1:B1'), area('A2:B3'))))).toEqual({ A1: 7, B1: '=A1*2', A2: 7, B2: '=A2*2', A3: 7, B3: '=A3*2' });
    expect(all(enterTab(tab, fillArea(tab, area('B1:B1'), area('C1:D1'))))).toMatchObject({ C1: '=B1*2', D1: '=C1*2' });
  });

  it('goes on with numbers that go up by the same step', () => {
    const tab = typed({ C5: '2027', C6: '2028', D5: '1', D6: '1', E5: '1', E6: '2', E7: '4' });
    expect(all(enterTab(tab, fillArea(tab, area('C5:D6'), area('C7:D8'))))).toMatchObject({ C7: 2029, C8: 2030, D7: 1, D8: 1 });
    expect(all(enterTab(tab, fillArea(tab, area('C5:C6'), area('C3:C4'), true)))).toMatchObject({ C3: 2025, C4: 2026 });
    // These have no step, so they are repeated.
    expect(all(enterTab(tab, fillArea(tab, area('E5:E7'), area('E8:E10'))))).toMatchObject({ E8: 1, E9: 2, E10: 4 });
    expect(all(enterTab(tab, fillArea(tab, area('E5:E7'), area('E2:E4'), true)))).toMatchObject({ E2: 1, E3: 2, E4: 4 });
  });

  it('passes over rows that are out of sight', () => {
    const tab = typed({ A1: '=B1' });
    expect(all(enterTab(tab, fillArea(tab, area('A1:A1'), { rows: [4, 5], cols: [1] })))).toEqual({ A1: '=B1', A4: '=B4', A5: '=B5' });
  });

  it('goes by the order in which a sorted list is shown', () => {
    const tab = typed({ A9: '1', A3: '2', B9: '=C9' });
    expect(all(enterTab(tab, fillArea(tab, { rows: [9, 3], cols: [1] }, { rows: [5, 2], cols: [1] })))).toMatchObject({ A9: 1, A3: 2, A5: 3, A2: 4 });
    expect(all(enterTab(tab, fillArea(tab, { rows: [9], cols: [2] }, { rows: [3, 5], cols: [2] })))).toMatchObject({ B3: '=C3', B5: '=C5' });
  });
});
