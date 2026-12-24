import { describe, expect, it } from 'vitest';
import { cellsIn, copyBlock, editing, fillBlock, pasteBlock, type Cells, type Copied, type Filled } from './blockEdit';

/** Two months, a total, and two more months. The last column can't be typed into. */
interface Line {
  is: 'month' | 'total';
  name: string;
  has: (number | null)[];
}
const rows: Line[] = [
  { is: 'month', name: 'Jan', has: [1, 2, 3] },
  { is: 'month', name: 'Feb', has: [4, null, 6] },
  { is: 'total', name: 'All', has: [5, 2, 9] },
  { is: 'month', name: 'Mar', has: [7, 8, 9] },
  { is: 'month', name: 'Apr', has: [10, 11, 12] },
];
const table: Cells<Line, number, number> = {
  rows,
  columns: [0, 1, 2],
  kindOf: (r) => r.is,
  canType: (r, c) => r.is === 'month' && c < 2,
  contentOf: (r, c) => r.has[c],
  textOf: (r, c) => (r.has[c] === null ? '' : r.has[c].toFixed(1)),
  read: (t) => (t.trim() === '' ? null : Number.isNaN(Number(t)) ? undefined : Number(t)),
};
const at = (row: number, col: number, toRow = row, toCol = col) => ({ at: { row, col }, to: { row: toRow, col: toCol } });
const said = (cells: Filled<Line, number, number>[]) => cells.map(({ r, c, entry }) => `${r.name}${c}=${entry}`).join(' ');

describe('blocks of cells', () => {
  it('are copied without the lines of another kind in between', () => {
    expect(cellsIn(table, at(1, 1, 3, 0))).toHaveLength(6);
    expect(copyBlock(table, at(0, 0, 3, 1))).toEqual({ kind: 'month', text: '1.0\t2.0\n4.0\t\n7.0\t8.0', entries: [[1, 2], [4, null], [7, 8]] });
    expect(copyBlock(table, at(2, 0, 2, 2)).text).toBe('5.0\t2.0\t9.0');
  });

  it('are pasted from the chosen cell on, past what can’t be typed into', () => {
    expect(said(pasteBlock(table, at(1, 1), '20\t21\n30\t31', null).cells)).toBe('Feb1=20 Mar1=30');
    expect(pasteBlock(table, at(0, 0), 'x\t5\r\n', null)).toMatchObject({ bad: 1, cells: [{ c: 1, entry: 5 }] });
    expect(pasteBlock(table, at(0, 0), '', null)).toEqual({ cells: [], bad: 0, left: 0 });
    // A line can be shorter than the others.
    expect(said(pasteBlock(table, at(0, 0), '1\t2\n3', null).cells)).toBe('Jan0=1 Jan1=2 Feb0=3 Feb1=null');
  });

  it('fill a selection that they fit in a whole number of times', () => {
    expect(said(pasteBlock(table, at(0, 0, 4, 1), '9', null).cells)).toBe('Jan0=9 Jan1=9 Feb0=9 Feb1=9 Mar0=9 Mar1=9 Apr0=9 Apr1=9');
    expect(said(pasteBlock(table, at(0, 0, 3, 0), '1\n2', null).cells)).toBe('Jan0=1 Feb0=2');
    expect(said(pasteBlock(table, at(0, 0, 4, 0), '1\n2', null).cells)).toBe('Jan0=1 Feb0=2 Mar0=1 Apr0=2');
  });

  it('that were copied here keep what was typed, which can be more than their text', () => {
    const copied = { kind: 'month', text: '1.0\n2.0', entries: [[1.234], [2.345]] };
    expect(said(pasteBlock(table, at(3, 0), '1.0\r\n2.0\r\n', copied).cells)).toBe('Mar0=1.234 Apr0=2.345');
    expect(said(pasteBlock(table, at(3, 0), '1.0\n2.5', copied).cells)).toBe('Mar0=1 Apr0=2.5');
    // In rows of another kind it is read again, because it can mean something else there.
    expect(said(pasteBlock(table, at(3, 0), '1.0\n2.0', { ...copied, kind: 'total' }).cells)).toBe('Mar0=1 Apr0=2');
  });

  it('are filled down with what they have, over and over', () => {
    expect(said(fillBlock(table, at(0, 0, 0, 2), 1, 4))).toBe('Feb0=1 Feb1=2 Mar0=1 Mar1=2 Apr0=1 Apr1=2');
    expect(said(fillBlock(table, at(0, 0, 1, 0), 2, 4))).toBe('Mar0=1 Apr0=4');
  });
});

describe('a row from another sheet, in a table that works some cells out', () => {
  /** What a month of a bill has, with what it usually comes to. The total is another table's, and there is no credit any more. */
  const usual = { 'read by': 0, meter: 50000, units: 500, price: 0.3, credit: 0, cost: 180, total: 180, days: 30 };
  type Column = keyof typeof usual;
  const every = Object.keys(usual) as Column[];
  const isNumber = (text: string) => !Number.isNaN(Number(text));
  const bill: Cells<string, Column, number | string> = {
    rows: ['Jan', 'Feb'],
    columns: every.filter((c) => c !== 'credit'),
    kindOf: () => 'month',
    canType: (_, c) => c !== 'total',
    contentOf: (_, c) => usual[c],
    textOf: (_, c) => String(usual[c]),
    read: (t, _, c) => (!t.trim() ? null : c === 'read by' ? t : isNumber(t) ? Number(t) : undefined),
    outside: {
      every,
      isWorkedOut: (_, c) => c === 'units' || c === 'cost',
      misfit: (t, _, c) => (!t ? 0 : (c === 'read by') === isNumber(t) ? 10 : isNumber(t) ? Math.min(3, Math.abs(Math.log(Number(t) / usual[c]))) : 0),
    },
  };
  const put = (text: string, from = 0, copied: Copied<number | string> | null = null) => {
    const { cells, bad, left } = pasteBlock(bill, at(0, from), text, copied);
    return [cells.map(({ r, c, entry }) => `${r === 'Jan' ? '' : `${r} `}${c}=${entry}`).join(' '), bad, left];
  };

  it('can be without the ones that are worked out, and passes them over', () => {
    expect(put('Us\t50400\t0.31\t31')).toEqual(['read by=Us meter=50400 price=0.31 days=31', 0, 2]);
    expect(put('50400\t0.31\n50900\t0.31', 1)).toEqual(['meter=50400 price=0.31 Feb meter=50900 Feb price=0.31', 0, 2]);
  });

  it('can have something for every column, and those still stay worked out', () => {
    expect(put('Us\t50400\t400\t0.31\t155\t155\t31')).toEqual(['read by=Us meter=50400 price=0.31 days=31', 0, 2]);
    expect(put('410\t0.31\t155', 2)).toEqual(['price=0.31', 0, 2]);
  });

  it('can have a hidden column between the others', () => {
    expect(put('Us\t50400\t0.31\t\t31')).toEqual(['read by=Us meter=50400 price=0.31 credit=null days=31', 0, 2]);
    expect(put('Us\t50400\t400\t0.31\t\t155\t155\t31')).toEqual(['read by=Us meter=50400 price=0.31 credit=null days=31', 0, 2]);
  });

  it('goes where you point when it is one cell, or was copied here', () => {
    expect(put('410', 2)).toEqual(['units=410', 0, 0]);
    expect(put('410\t0.31', 2, { kind: 'month', text: '410\t0.31', entries: [['a*b', 0.31]] })).toEqual(['units=a*b price=0.31', 0, 0]);
  });

  it('is told apart by what fits, also when a cell is blank or can’t be read', () => {
    expect(put('Us\t\t0.31\t31')).toEqual(['read by=Us meter=null price=0.31 days=31', 0, 2]);
    expect(put('Us\tthem\t0.31\t31')).toEqual(['read by=Us price=0.31 days=31', 1, 2]);
  });
});

describe('what a table does with them', () => {
  it('is one step each, and tells what couldn’t be read', () => {
    const steps: string[] = [];
    const does = editing({
      cells: table,
      copied: { current: null },
      hasSome: (r, c) => r.has[c] !== null,
      put: (cells, did, left) => steps.push(`${did}: ${said(cells)}${left ? `, ${left} left` : ''}`),
      tell: (problem) => steps.push(problem),
    });
    expect(does.copy(at(0, 0, 0, 1))).toBe('1.0\t2.0');
    does.onPaste(at(3, 0), '1.0\t2.0');
    does.onPaste(at(3, 0), 'x\t2');
    does.onPaste(at(3, 0), 'x\ty');
    does.onFill(at(0, 0), 1, 1);
    does.onClear(at(0, 1, 2, 2));
    expect(steps).toEqual([
      'pasting: Mar0=1 Mar1=2', 'pasting: Mar1=2', '1 cell couldn’t be read as a number, so it stayed as before.', 'pasting: ', '2 cells couldn’t be read as a number, so they stayed as before.',
      'filling: Feb0=1', 'clearing: Jan1=null',
    ]);
  });
});
