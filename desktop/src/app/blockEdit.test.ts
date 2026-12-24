import { describe, expect, it } from 'vitest';
import { cellsIn, copyBlock, fillBlock, pasteBlock, type Cells, type Filled } from './blockEdit';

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
    expect(pasteBlock(table, at(0, 0), '', null)).toEqual({ cells: [], bad: 0 });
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
