import { describe, expect, it } from 'vitest';
import { withOpenEnds } from './openEnds';
import type { Tab, TabCell } from './tabs';

/** A tab of so many rows with these formulas at the top. */
const tab = (rows: number, ...formulas: string[]): Tab => ({
  name: 'Totals',
  looks: [{}],
  widths: {},
  frozen: { rows: 0, cols: 0 },
  hidden: { rows: [], cols: [] },
  cells: Array.from({ length: rows }, (_, i): TabCell[] => [i < formulas.length ? { f: formulas[i], v: 1 } : { v: i }]),
});
const after = (rows: number, ...formulas: string[]) => withOpenEnds(tab(rows, ...formulas)).cells.slice(0, formulas.length).map((line) => line[0]!.f);

describe('ranges that a download has closed', () => {
  it('go on to the end again', () => {
    expect(after(8, "SUM('What I have'!C2:C8)", 'SUMIFS(List!$C$2:$C8,List!D2:D8,A1)')).toEqual(["SUM('What I have'!C2:C)", 'SUMIFS(List!$C$2:$C,List!D2:D,A1)']);
    // The download has the rows that the tab has in Google, also those without anything in them.
    expect(after(8, 'SUM(List!C2:C50)', 'COUNT(List!A1:A50)')).toEqual(['SUM(List!C2:C)', 'COUNT(List!A1:A)']);
  });

  it('are only those that end at the last row of the tab with the formula', () => {
    const typed = ['SUM(List!C2:C$8)', 'SUM(List!C2:C5)', 'SUM(C2:C8)', 'SUM(List!C2:C80)', 'List!C8', 'IF(A2="List!C2:C8",1,2)'];
    expect(after(8, 'SUM(List!C2:C8)', 'SUM(List!D2:D8)', ...typed)).toEqual(['SUM(List!C2:C)', 'SUM(List!D2:D)', ...typed]);
  });

  it('leave a tab alone that has none', () => {
    const one = tab(4, 'SUM(List!C2:C3)');
    expect(withOpenEnds(one)).toBe(one);
  });
});
