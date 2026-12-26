import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { THINGS_AT_HOME as THINGS } from '../sample/whatIfs';
import { fakeRows } from '../sample/world';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { copyForApp, readForApp, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { awayIn } from './resets';
import { addStep, formulaAfter, formulaMoved, newLines, type LineStep } from './rowSteps';
import { Fault } from './sheetFormula';
import { calcOf } from './tabCalc';
import { enterCells, placeOf, readTyped, tabsForGoogle } from './tabEdit';
import { headingOf, insertColumns, insertRows, removeColumns, removeRows, removeRuns, setWidths, tabsAfter } from './tabRows';
import { cellIn, widthOf, type Tab } from './tabs';
import { openWorkbook } from './xlsx';

const NOW = 46357.4;
const wb = openWorkbook(appSheet(fakeRows()).bytes);
const copy = readGoogleCopy(wb, TODAY);
/** A fresh copy of the sheet, in which these steps were done and these cells typed in the meantime. */
const fresh = (steps: LineStep[] = [], cells: Record<string, string> = {}, more: Partial<Tab> = {}) => {
  const [tabs, behind] = [copy.tabs, copy.behind].map((all) => steps.reduce((some, s) => tabsAfter(some, THINGS, s), all));
  const typed = type({ ...emptyBook(), tabs }, THINGS, cells).tabs.map(({ changed: _, ...t }): Tab => (t.name === THINGS ? { ...t, ...more } : t));
  return { ...copy, tabs: typed, behind };
};
const load = (book: Book, google = copy) => mergeGoogle(book, google, 'copy.xlsx', TODAY);
const tabOf = (b: Book, name = THINGS) => b.tabs.find((t) => t.name === name)!;
const at = (b: Book, cell: string, name = THINGS) => cellIn(tabOf(b, name), placeOf(cell).row, placeOf(cell).col);
const value = (b: Book, cell: string, tab = THINGS) => {
  const v = calcOf(b, NOW).value(tab, placeOf(cell).row, placeOf(cell).col);
  return v instanceof Fault ? v.name : v;
};
function type(b: Book, tab: string, cells: Record<string, string>): Book {
  return enterCells(b, tab, Object.entries(cells).map(([cell, text]) => {
    const { look, ...to } = readTyped(text, tabOf(b, tab).looks[at(b, cell, tab)?.s ?? 0]);
    return { ...placeOf(cell), to: Object.keys(to).length ? to : null, look };
  }));
}
/** The sheet, with something in another tab that looks at the list. */
const book = load(emptyBook()).book;
/** The settings of the app say from where to where it reads the list. */
const rangeIn = (b: Book) => tabOf(b, 'AppConfig').cells.find((line) => line[1]?.v === 'assets')![4]!.v;

describe('a formula once rows were put in or taken out', () => {
  const into: LineStep = { at: 5, n: 2 };
  const out: LineStep = { at: 5, n: 2, isOut: true };
  const [put, take] = [into, out].map((step) => (f: string) => formulaAfter(f, 'Things', step, true));

  it('looks at the same cells as before', () => {
    expect(put('B4+B5+$C$9*LOG10(A5)&"B5"')).toBe('B4+B7+$C$11*LOG10(A7)&"B5"');
    expect(put('SUM(A1:A5)+SUM(A5:A6)+SUM(A2:A4)')).toBe('SUM(A1:A7)+SUM(A7:A8)+SUM(A2:A4)');
    expect(put('SUM(B4:B)+SUM(B7:B)+SUM(C:C)+SUM(5:6)+SUM($4:$5)')).toBe('SUM(B4:B)+SUM(B9:B)+SUM(C:C)+SUM(7:8)+SUM($4:$7)');
    expect(take('B4+B7+$C$9')).toBe('B4+B5+$C$7');
    expect(take('SUM(B9:B1)')).toBe('SUM(B7:B1)');
  });

  it('has shorter ranges, or nothing to look at, where rows were taken out', () => {
    expect(take('B5+Things!$B$6')).toBe('#REF!+#REF!');
    expect(take('SUM(B5:B9)+SUM(B1:B6)+SUM(B1:B9)+SUM(B5:B6)')).toBe('SUM(B5:B7)+SUM(B1:B4)+SUM(B1:B7)+SUM(#REF!)');
    expect(take('SUM(B6:B)+SUM(5:9)')).toBe('SUM(B5:B)+SUM(5:7)');
  });

  it('minds which tab a cell is in', () => {
    expect(put("Things!B5+'Things'!B5:B6+Other!B5+'My B5'!C5")).toBe("Things!B7+'Things'!B7:B8+Other!B5+'My B5'!C5");
    expect(formulaAfter("B5+Things!B5+THINGS!A1:B$9+'It''s B5'!B5", 'Things', into, false)).toBe("B5+Things!B7+THINGS!A1:B$11+'It''s B5'!B5");
    expect(formulaAfter("'It''s B5'!B5&\"It's B5!B5\"", "It's B5", into, false)).toBe("'It''s B5'!B7&\"It's B5!B5\"");
    expect(formulaAfter('SUM(Later!A1:Later!A9)', 'Later', into, false)).toBe('SUM(Later!A1:Later!A11)');
  });
});

describe('a formula once columns were put in or taken out', () => {
  const [put, take] = [{ at: 3, n: 2, cols: true }, { at: 3, n: 2, cols: true, isOut: true }].map((step) => (f: string) => formulaAfter(f, 'Things', step as LineStep, true));

  it('looks at the same cells as before', () => {
    expect(put('B4+C5+$D$9*LOG10(C5)&"C5"')).toBe('B4+E5+$F$9*LOG10(E5)&"C5"');
    expect(put('SUM(A1:C5)+SUM(C1:D1)+SUM(A2:B4)')).toBe('SUM(A1:E5)+SUM(E1:F1)+SUM(A2:B4)');
    expect(put('SUM(C4:C)+SUM(B:D)+SUM($C:$C)+SUM(5:6)+SUM(B2:2)')).toBe('SUM(E4:E)+SUM(B:F)+SUM($E:$E)+SUM(5:6)+SUM(B2:2)');
    expect(put('Z1+AA1+XX$7')).toBe('AB1+AC1+XZ$7');
    expect(take('B4+E5+$F$9')).toBe('B4+C5+$D$9');
    expect(put("Things!C5+'Things'!C:C+Other!C5+'My C5'!D5")).toBe("Things!E5+'Things'!E:E+Other!C5+'My C5'!D5");
    expect(formulaAfter('C5+Things!C5+Things!D:D', 'Things', { at: 3, n: 1, cols: true }, false)).toBe('C5+Things!D5+Things!E:E');
  });

  it('has narrower ranges, or nothing to look at, where columns were taken out', () => {
    expect(take('C5+Things!$D$6+SUM(C:D)')).toBe('#REF!+#REF!+SUM(#REF!)');
    expect(take('SUM(C5:F9)+SUM(A1:D1)+SUM(A:F)+SUM(D2:2)')).toBe('SUM(C5:D9)+SUM(A1:B1)+SUM(A:D)+SUM(C2:2)');
  });

  it('leaves whole rows alone, and rows leave whole columns alone', () => {
    expect(take('SUM(3:4)')).toBe('SUM(3:4)');
    expect(formulaAfter('SUM(C:C)+SUM(B2:2)', 'Things', { at: 1, n: 1 }, true)).toBe('SUM(C:C)+SUM(B3:3)');
    const move = { rows: new Map([[5, 9]]), cols: new Map([[3, 1]]) };
    expect(formulaMoved('C5+$C$5+SUM(C5:C5)+SUM(C:C)+SUM(C5:C)+SUM(5:5)', 'Things', move, true)).toBe('A9+$A$9+SUM(A9:A9)+SUM(C:C)+SUM(C5:C)+SUM(5:5)');
  });
});

describe('the steps for Google', () => {
  it('puts rows next to each other in one step, and leaves out what cancels itself', () => {
    expect(addStep([{ at: 5, n: 1 }], { at: 6, n: 2 })).toEqual([{ at: 5, n: 3 }]);
    expect(addStep([{ at: 5, n: 1 }], { at: 9, n: 1 })).toEqual([{ at: 5, n: 1 }, { at: 9, n: 1 }]);
    expect(addStep([{ at: 5, n: 3 }], { at: 6, n: 1, isOut: true })).toEqual([{ at: 5, n: 2 }]);
    expect(addStep([{ at: 5, n: 1 }], { at: 5, n: 1, isOut: true, had: '' })).toEqual([]);
    expect(addStep([{ at: 5, n: 1, isOut: true, had: 'five' }], { at: 4, n: 2, isOut: true, had: 'four' })).toEqual([{ at: 4, n: 3, isOut: true, had: 'four' }]);
    // One that was put in before the others.
    expect(addStep([{ at: 8, n: 1 }, { at: 2, n: 1 }], { at: 9, n: 1, isOut: true })).toEqual([{ at: 2, n: 1 }]);
    expect(addStep([{ at: 2, n: 1 }, { at: 8, n: 1 }], { at: 2, n: 1, isOut: true })).toEqual([{ at: 7, n: 1 }]);
    // An old row stays a step of its own.
    expect(addStep([{ at: 8, n: 1 }, { at: 2, n: 1 }], { at: 4, n: 1, isOut: true })).toEqual([{ at: 8, n: 1 }, { at: 2, n: 1 }, { at: 4, n: 1, isOut: true }]);
    expect([...newLines([{ at: 8, n: 2 }, { at: 2, n: 1 }, { at: 9, n: 1, isOut: true }])].sort()).toEqual([2, 9]);
  });

  it('keeps rows and columns apart, with the rows first', () => {
    const steps = [{ at: 5, n: 1 }, { at: 3, n: 1, cols: true }, { at: 6, n: 1 }, { at: 3, n: 1, cols: true, isOut: true }, { at: 2, n: 2, cols: true }].reduce<LineStep[]>((all, s) => addStep(all, s as LineStep), []);
    expect(steps).toEqual([{ at: 5, n: 2 }, { at: 2, n: 2, cols: true }]);
    expect([[...newLines(steps)], [...newLines(steps, true)]]).toEqual([[5, 6], [2, 3]]);
  });

  it('gives the same tab as what was done, whatever that was', () => {
    // Made up, but the same each time.
    let seed = 7;
    const any = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const row = () => 1 + any(24);
    for (let round = 0; round < 400; round++) {
      const start: Tab = {
        name: 'A', looks: [{}], widths: {}, hidden: { rows: [3], cols: [] }, frozen: { rows: any(4), cols: 0 },
        cells: Array.from({ length: 24 }, (_, r) => [{ v: `row ${r + 1}` }, { f: `SUM(A${row()}:A${row()})+B$${row()}+SUM(A${row()}:A)` }]),
      };
      let steps: LineStep[] = [];
      let done = [start];
      for (let n = 0; n < 6; n++) {
        const size = done[0].cells.length;
        const step: LineStep = any(5) < 3 ? { at: 1 + any(size), n: 1 + any(3) } : { at: 1 + any(size - 4), n: 1 + any(4), isOut: true };
        steps = addStep(steps, step);
        done = tabsAfter(done, 'A', step);
      }
      expect(steps.reduce((tabs, s) => tabsAfter(tabs, 'A', s), [start])).toEqual(done);
      // What is new is empty, and nothing else is.
      expect(done[0].cells.flatMap((line, r) => (line.length ? [] : [r + 1]))).toEqual([...newLines(steps)].sort((a, b) => a - b));
    }
  });

  it('gives the same tab with columns in between as well', () => {
    let seed = 11;
    const any = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const cell = () => `${'ABCDEFGHIJKL'[any(12)]}${1 + any(9)}`;
    for (let round = 0; round < 300; round++) {
      const start: Tab = {
        name: 'A', looks: [{}], widths: { 2: 70, 6: 40 }, wide: { 4: 200 }, hidden: { rows: [3], cols: [5] }, frozen: { rows: 0, cols: any(3) },
        cells: Array.from({ length: 9 }, (_, r) => Array.from({ length: 12 }, (_, c) => (any(3) ? { v: `${r} ${c}` } : { f: `SUM(${cell()}:${cell()})+${cell()}+SUM(C:${'DEFG'[any(4)]})+B$2` }))),
        changed: { C3: null, K8: { f: `${cell()}+1` } },
      };
      let steps: LineStep[] = [];
      let done = [start];
      for (let n = 0; n < 6; n++) {
        const cols = any(3) > 0 ? { cols: true as const } : {};
        const size = cols.cols ? Math.max(...done[0].cells.map((line) => line.length)) : done[0].cells.length;
        const step: LineStep = any(5) < 3 || size < 5 ? { at: 1 + any(size), n: 1 + any(3), ...cols } : { at: 1 + any(size - 3), n: 1 + any(3), isOut: true, ...cols };
        steps = addStep(steps, step);
        done = tabsAfter(done, 'A', step);
      }
      expect(steps.reduce((tabs, s) => tabsAfter(tabs, 'A', s), [start])).toEqual(done);
    }
  });
});

describe('putting rows into a tab', () => {
  const more = insertRows(book, THINGS, 7, 1, 7);

  it('moves what is below them, and everything that looks there', () => {
    expect([at(more, 'B6')!.v, at(more, 'B7')?.v, at(more, 'B8')!.v]).toEqual(['Kettle', undefined, 'Washing machine']);
    expect(at(more, 'G1')!.f).toBe('SUM(G4:G21)');
    expect(at(more, 'D31')!.f).toBe('SUMIF($A$4:$A$21,A31,$D$4:$D$21)');
    for (const [was, now] of [['F8', 'F9'], ['D30', 'D31'], ['D33', 'D34']]) expect(value(more, now)).toBe(value(book, was));
    // From other tabs too, and from what is behind the planning table.
    const looked = type(book, 'Notes', { A9: `='${THINGS}'!D8+SUM('${THINGS}'!D4:D9)` });
    const next = insertRows({ ...looked, behind: looked.behind.map((t, i) => (i ? t : { ...t, cells: [[{ f: `'${THINGS}'!D8` }]] })) }, THINGS, 7, 2, 7);
    expect(at(next, 'A9', 'Notes')!.f).toBe(`'${THINGS}'!D10+SUM('${THINGS}'!D4:D11)`);
    expect(value(next, 'A9', 'Notes')).toBe(value(looked, 'A9', 'Notes'));
    expect(next.behind[0].cells[0][0]!.f).toBe(`'${THINGS}'!D10`);
  });

  it('goes on with the formulas that the rows around it have in common, and looks like the row that was picked', () => {
    expect(at(more, 'F7')).toMatchObject({ f: '(IF(H7<>"",H7,$F$1)-C7)/365.25' });
    expect(at(more, 'G7')).toMatchObject({ f: 'D7/E7' });
    expect(at(more, 'C7')).toEqual({ s: at(book, 'C7')!.s });
    const filled = type(more, THINGS, { A7: 'Kitchen', B7: 'Toaster', C7: '25/12/2025', D7: '120', E7: '4' });
    expect(value(filled, 'G7')).toBe(30);
    expect(value(filled, 'G1')).toBeCloseTo(Number(value(book, 'G1')) + 30, 6);
    // A list where each row goes on from the one above it has no such formula, and a row under the heading neither.
    expect(tabOf(insertRows(book, 'Stop early', 20, 1, 20), 'Stop early').cells[19].some((c) => c?.f?.startsWith('A') || c?.f?.startsWith('G'))).toBe(false);
    expect(tabOf(insertRows(book, THINGS, 4, 1, 4)).cells[3].some((c) => c?.f)).toBe(false);
    const three = insertRows(book, THINGS, 8, 3, 7);
    expect(['G8', 'G9', 'G10'].map((c) => at(three, c)!.f)).toEqual(['D8/E8', 'D9/E9', 'D10/E10']);
  });

  it('keeps rows in view and out of sight, and what was typed before', () => {
    const typed = type(book, THINGS, { B9: 'Couch', G2: '=B9' });
    const with2 = { ...typed, tabs: typed.tabs.map((t) => (t.name === THINGS ? { ...t, hidden: { rows: [5, 12], cols: [] } } : t)) };
    const next = tabOf(insertRows(with2, THINGS, 6, 1, 6));
    expect(next.hidden.rows).toEqual([5, 13]);
    expect(next.changed).toMatchObject({ B10: { v: 'Sofa' }, G2: null, F6: null, G6: null });
    expect(Object.keys(next.changed!)).toHaveLength(4);
    expect(next.frozen.rows).toBe(3);
    expect(tabOf(insertRows(book, THINGS, 2, 1, 2)).frozen.rows).toBe(4);
  });

  it('does nothing below the last row, where everything is empty already', () => {
    expect(insertRows(book, THINGS, tabOf(book).cells.length + 1, 1, 5)).toBe(book);
    expect(removeRows(book, THINGS, 90, 2)).toEqual({ book, lost: [] });
  });

  it('moves the rows that the app reads, in its settings', async () => {
    expect(rangeIn(book)).toBe('A3:I21');
    expect(rangeIn(more)).toBe('A3:I22');
    expect(tabOf(more, 'AppConfig').changed).toEqual({ E76: { v: 'A3:I21' } });
    // What another tab has stays where it is.
    expect(rangeIn(insertRows(book, 'Later', 2, 1, 2))).toBe('A3:I21');
    const part = (await readForApp(null, wb, { file: 'copy.xlsx', at: '2026-12-01T00:00:00Z' } as never)) as AppPart;
    const items = (b: Book) => copyForApp(b, part, '2026-12-01T00:00:00Z').sheet.datasets.assets.map((line) => line[1]);
    const filled = type(more, THINGS, { A7: 'Kitchen', B7: 'Toaster' });
    expect(items(filled)).toHaveLength(items(book).length + 1);
    expect(items(filled)).toEqual(expect.arrayContaining(['Toaster', 'Drill']));
  });
});

describe('taking rows out', () => {
  it('gives back the same book when they were just put in', () => {
    const { book: back, lost } = removeRows(insertRows(book, THINGS, 7, 2, 7), THINGS, 7, 2);
    expect(lost).toEqual([]);
    expect(back.tabs).toEqual(book.tabs);
    expect(back.behind).toEqual(book.behind);
  });

  it('makes ranges shorter, and says which cells have nothing to look at now', () => {
    const looked = type(book, 'Notes', { A9: `='${THINGS}'!D6*2` });
    const { book: next, lost } = removeRows(type(looked, THINGS, { G2: '=B6' }), THINGS, 6, 1);
    expect(at(next, 'G1')!.f).toBe('SUM(G4:G19)');
    expect(lost).toEqual(['Notes A9', 'G2']);
    expect(value(next, 'A9', 'Notes')).toBe('#REF!');
    expect(value(next, 'G1')).toBeCloseTo(Number(value(book, 'G1')) - 89 / 5, 6);
    expect(tabOf(next).steps).toEqual([{ at: 6, n: 1, isOut: true, had: 'Kitchen, Kettle' }]);
    expect(rangeIn(next)).toBe('A3:I20');
  });

  it('takes out rows that aren’t next to each other as if that was done one by one', () => {
    const looked = type(type(book, 'Notes', { A9: `='${THINGS}'!D12*2` }), THINGS, { G2: '=B6' });
    const { book: next, lost } = removeRuns(looked, THINGS, [[6, 7], [12, 12]]);
    expect(next).toEqual(removeRows(removeRows(looked, THINGS, 12, 1).book, THINGS, 6, 2).book);
    // Each is where it is once all of them are gone.
    expect(lost).toEqual(['Notes A9', 'G2']);
    expect(rangeIn(next)).toBe('A3:I18');
  });
});

describe('getting the same rows into Google', () => {
  const mine = type(insertRows(book, THINGS, 7, 1, 7), THINGS, { A7: 'Kitchen', B7: 'Toaster', D7: '120', E7: '4' });

  it('says which rows to put in first, and has each new row in one piece', () => {
    const paste = tabsForGoogle(mine)!;
    expect(paste.lines).toEqual([{ tab: THINGS, steps: [{ at: 7, n: 1 }] }]);
    expect(paste.blocks).toEqual([
      { tab: 'AppConfig', from: 'E76', to: 'E76', cells: 1, text: 'A3:I22' },
      { tab: THINGS, from: 'A7', to: 'G7', cells: 6, text: 'Kitchen\tToaster\t\t120\t4\t=(IF(H7<>"",H7,$F$1)-C7)/365.25\t=D7/E7' },
    ]);
    expect(paste.empty).toEqual([]);
    // A row that is still empty has nothing to paste.
    expect(tabsForGoogle(insertRows(book, 'Loan faster', 3, 1, 3))).toMatchObject({ lines: [{ tab: 'Loan faster', steps: [{ at: 3, n: 1 }] }], blocks: [] });
  });

  it('puts them in again after a fresh copy that doesn’t have them, with what the sheet has got since', () => {
    const again = load(mine, fresh([], { D12: '600', B27: 'Attic' }));
    expect(again.tabClashes).toEqual([]);
    expect(tabOf(again.book).steps).toEqual([{ at: 7, n: 1 }]);
    expect([at(again.book, 'B7')!.v, at(again.book, 'B8')!.v, at(again.book, 'D13')!.v, at(again.book, 'B28')!.v]).toEqual(['Toaster', 'Washing machine', 600, 'Attic']);
    expect(at(again.book, 'G1')!.f).toBe('SUM(G4:G21)');
    expect(tabsForGoogle(again.book)).toEqual(tabsForGoogle(mine));
    // It still looks the same, where nothing is typed yet too.
    expect(at(again.book, 'C7')).toEqual(at(mine, 'C7'));
    // The comparison with Google is with what the sheet has.
    expect(at(again.asGoogle, 'B7')!.v).toBe('Washing machine');
  });

  it('knows when Google has them, also when only some of them are there or nothing is pasted yet', () => {
    const rows = load(mine, fresh([{ at: 7, n: 1 }]));
    expect(tabOf(rows.book).steps).toBeUndefined();
    expect(tabsForGoogle(rows.book)).toMatchObject({ lines: [], blocks: [{ from: 'E76' }, { from: 'A7', to: 'B7' }, { from: 'D7', to: 'G7' }] });
    const all = load(mine, fresh([{ at: 7, n: 1 }], { A7: 'Kitchen', B7: 'Toaster', D7: '120', E7: '4', F7: '=(IF(H7<>"",H7,$F$1)-C7)/365.25', G7: '=D7/E7' }));
    expect(all.tabClashes).toEqual([]);
    expect(tabsForGoogle(all.book)!.blocks.map((b) => b.tab)).toEqual(['AppConfig']);
    const two = removeRows(type(insertRows(mine, THINGS, 12, 1, 12), THINGS, { B12: 'Rug' }), THINGS, 5, 1).book;
    expect(tabOf(two).steps).toEqual([{ at: 7, n: 1 }, { at: 12, n: 1 }, { at: 5, n: 1, isOut: true, had: 'Kitchen, Dishwasher' }]);
    const half = load(two, fresh([{ at: 7, n: 1 }]));
    expect(tabOf(half.book).steps).toEqual(tabOf(two).steps!.slice(1));
    expect(tabsForGoogle(half.book)!.blocks.map((b) => `${b.from}:${b.to}`)).toEqual(['E76:E76', 'A6:B6', 'B11:G11', 'D6:G6']);
    expect(['B6', 'B7', 'B11', 'G11', 'G1'].map((c) => value(half.book, c))).toEqual(['Toaster', 'Washing machine', 'Rug', '#DIV/0!', '#DIV/0!']);
    expect(half.tabClashes).toEqual([]);
  });

  it('comes back from the master file with them', () => {
    const again = readBook(writeBook(mine));
    expect(again.tabs).toEqual(mine.tabs);
    expect(tabOf(again).steps).toEqual([{ at: 7, n: 1 }]);
  });
});

describe('putting columns into a tab', () => {
  // Between what was paid and how long it lasts.
  const more = insertColumns(book, THINGS, 5, 1, 4);

  it('moves what is beside them, and everything that looks there', () => {
    expect([at(more, 'D3')!.v, at(more, 'E3')?.v, at(more, 'F3')!.v]).toEqual(['Paid', undefined, 'Lasts']);
    expect([at(more, 'H1')!.f, at(more, 'H6')!.f, at(more, 'G6')!.f]).toEqual(['SUM(H4:H20)', 'D6/F6', '(IF(I6<>"",I6,$G$1)-C6)/365.25']);
    for (const [was, now] of [['G1', 'H1'], ['F8', 'G8'], ['D30', 'D30'], ['D33', 'D33']]) expect(value(more, now)).toBe(value(book, was));
    const looked = type(book, 'Notes', { A9: `='${THINGS}'!G6+SUM('${THINGS}'!D4:E9)` });
    const next = insertColumns(looked, THINGS, 5, 2, 5);
    expect(at(next, 'A9', 'Notes')!.f).toBe(`'${THINGS}'!I6+SUM('${THINGS}'!D4:G9)`);
    expect(value(next, 'A9', 'Notes')).toBe(value(looked, 'A9', 'Notes'));
  });

  it('looks like the column that was picked, as wide too, and goes on with the totals on both sides of it', () => {
    const looks = (b: Book, cell: string) => tabOf(b).looks[at(b, cell)?.s ?? 0];
    expect([looks(more, 'E3'), looks(more, 'E6')]).toEqual([looks(book, 'D3'), looks(book, 'D6')]);
    expect([4, 5, 6].map((c) => widthOf(tabOf(more), c))).toEqual([4, 4, 5].map((c) => widthOf(tabOf(book), c)));
    const totals = type(book, THINGS, { D18: '=SUM(D4:D15)', E18: '=SUM(E4:E15)' });
    expect(at(insertColumns(totals, THINGS, 5, 2, 4), 'F18')!.f).toBe('SUM(F4:F15)');
  });

  it('keeps columns in view and out of sight, and what was typed before', () => {
    const typed = type(book, THINGS, { E9: '20' });
    const some = { ...typed, tabs: typed.tabs.map((t) => (t.name === THINGS ? { ...t, hidden: { rows: [5], cols: [2, 7] } } : t)) };
    const next = tabOf(insertColumns(some, THINGS, 5, 1, 5));
    expect(next.hidden).toEqual({ rows: [5], cols: [2, 8] });
    expect(next.changed).toEqual({ F9: { v: 15 } });
    expect(next.frozen).toEqual({ rows: 3, cols: 2 });
    expect(tabOf(insertColumns(book, THINGS, 2, 1, 2)).frozen).toEqual({ rows: 3, cols: 3 });
  });

  it('does nothing past the last column, and is undone by taking them out', () => {
    expect(insertColumns(book, THINGS, 17, 1, 16)).toBe(book);
    expect(removeColumns(book, THINGS, 17, 2)).toEqual({ book, lost: [] });
    const { book: back, lost } = removeColumns(insertColumns(book, THINGS, 5, 2, 5), THINGS, 5, 2);
    expect(lost).toEqual([]);
    expect(back.tabs.map(({ wide: _, ...t }) => t)).toEqual(book.tabs);
  });

  it('moves the columns that the app reads', async () => {
    expect(rangeIn(more)).toBe('A3:J21');
    const part = (await readForApp(null, wb, { file: 'copy.xlsx', at: '2026-12-01T00:00:00Z' } as never)) as AppPart;
    const list = (b: Book) => copyForApp(b, part, '2026-12-01T00:00:00Z').sheet.datasets.assets;
    expect(list(type(more, THINGS, { E3: 'Stall', E4: 'Market' }))[1]).toEqual([...list(book)[1].slice(0, 4), 'Market', ...list(book)[1].slice(4)]);
  });
});

describe('taking columns out', () => {
  it('makes ranges narrower, and says which cells have nothing to look at now', () => {
    const looked = type(book, 'Notes', { A9: `='${THINGS}'!E6*2+SUM('${THINGS}'!D6:E6)` });
    const { book: next, lost } = removeColumns(looked, THINGS, 5, 1);
    expect(lost.slice(0, 3)).toEqual(['Notes A9', 'F4', 'F5']);
    expect(at(next, 'A9', 'Notes')!.f).toBe(`#REF!*2+SUM('${THINGS}'!D6:D6)`);
    expect(tabOf(next).steps).toEqual([{ at: 5, n: 1, cols: true, isOut: true, had: 'Lasts' }]);
    expect(headingOf(tabOf(book), 1)).toBe('What wears out, and what that costs a year');
    expect(tabOf(next).widths[5]).toBe(tabOf(book).widths[6]);
  });
});

describe('getting the same columns into Google', () => {
  const both = insertRows(insertColumns(book, THINGS, 5, 1, 4), THINGS, 7, 1, 7);
  const mine = type(both, THINGS, { E3: 'Stall', E4: 'Market', E6: 'Mall', A7: 'Kitchen', B7: 'Toaster' });
  const steps: LineStep[] = [{ at: 7, n: 1 }, { at: 5, n: 1, cols: true }];

  it('says which ones to put in, and has each new column in one piece', () => {
    const paste = tabsForGoogle(mine)!;
    expect(paste.lines).toEqual([{ tab: THINGS, steps }]);
    expect(paste.blocks.filter((b) => b.tab === THINGS).map((b) => [b.from, b.to, b.cells])).toEqual([['A7', 'H7', 4], ['E3', 'E6', 3]]);
  });

  it('puts in what a fresh copy doesn’t have yet, whichever was done there first', () => {
    for (const done of [[], [steps[0]], [steps[1]], steps]) {
      const again = load(mine, fresh(done, { B27: 'Attic' }));
      expect(again.tabClashes).toEqual([]);
      expect(tabOf(again.book).steps ?? []).toEqual(steps.filter((s) => !done.includes(s)));
      expect(['B7', 'E3', 'E6', 'F3', 'H1', 'D7'].map((c) => at(again.book, c)?.v ?? at(again.book, c)?.f)).toEqual(['Toaster', 'Stall', 'Mall', 'Lasts', 'SUM(H4:H21)', undefined]);
      const cells = (b: Book) => tabsForGoogle(b)!.blocks.reduce((n, block) => n + block.cells, 0);
      expect(cells(again.book)).toBe(cells(mine));
    }
  });

  it('keeps how wide the columns are here', () => {
    const wide = setWidths(mine, THINGS, { 2: 260 });
    expect(widthOf(tabOf(load(wide, fresh(steps)).book), 2)).toBe(260);
    expect(tabsForGoogle(setWidths(book, THINGS, { 2: 260 }))).toBeNull();
    expect(readBook(writeBook(wide)).tabs).toEqual(wide.tabs);
  });
});

describe('a tab that is hidden in Google', () => {
  it('is out of the list, until it is brought back', () => {
    const { book: b } = load(emptyBook(), fresh([], {}, { isHidden: true }));
    expect([...awayIn(b, null)]).toEqual([THINGS]);
    expect([...awayIn({ ...b, away: { [THINGS]: false } }, null)]).toEqual([]);
  });
});
