import { describe, expect, it } from 'vitest';
import { linesIn } from './lineMatch';
import type { Tab, TabCell } from './tabs';

/** Text that starts with "=" is a formula, and null is an empty cell. */
type Line = (string | number | null)[];
const tab = (...rows: Line[]): Tab => ({
  name: 'Some list',
  cells: rows.map((row) => row.map((x) => (x === null ? undefined : typeof x === 'string' && x.startsWith('=') ? { f: x.slice(1), v: 1 } : { v: x })) as TabCell[]),
  looks: [{}],
  widths: {},
  hidden: { rows: [], cols: [] },
  frozen: { rows: 1, cols: 0 },
});
const MINE: Line[] = [['Item', 'Price', 'Total'], ['Mercury', 40, '=B2'], ['Venus', 15, '=C2+B3'], [null, null, null], ['Mars', 60, '=C3+B5'], ['Saturn', 25, '=C5+B6']];
const rows = (...theirs: Line[]) => {
  const { row } = linesIn(tab(...theirs), tab(...MINE));
  return MINE.map((_, i) => row(i + 1));
};
const cols = (theirs: Line[], mine = MINE) => {
  const { col } = linesIn(tab(...theirs), tab(...mine));
  return mine[0].map((_, i) => col(i + 1));
};

describe('the rows of a tab in a fresh copy', () => {
  it('are the same ones when nothing came or went', () => {
    expect(rows(...MINE)).toEqual([1, 2, 3, 4, 5, 6]);
    // Whatever is in them by now.
    expect(rows(MINE[0], ['Neptune', 45, '=B2'], ...MINE.slice(2))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('are further on after a new one, and one that is gone is nowhere', () => {
    expect(rows(MINE[0], ['Pluto', 80, '=B2'], ...MINE.slice(1))).toEqual([1, 3, 4, 5, 6, 7]);
    expect(rows(...MINE.slice(0, 2), ...MINE.slice(3))).toEqual([1, 2, null, 3, 4, 5]);
  });

  it('are known by their words when the figures in them changed too', () => {
    expect(rows(MINE[0], ['Pluto', 80, '=B2'], ['Mercury', 41, '=C2+B3'], ['Venus', 16, '=C3+B4'], [], ['Mars', 61, '=C4+B6'], ['Saturn', 26, '=C6+B7'])).toEqual([1, 3, 4, 5, 6, 7]);
  });

  it('are found where they went when the list was put in another order', () => {
    // Nobody can tell which empty row was which.
    expect(rows(MINE[0], MINE[4], MINE[1], MINE[5], [], MINE[2])).toEqual([1, 3, 6, null, 2, 4]);
  });

  it('go on past the last one', () => {
    expect(linesIn(tab(...MINE, ['Pluto', 80, null]), tab(...MINE)).row(9)).toBe(10);
  });
});

describe('the columns of a tab in a fresh copy', () => {
  it('are found by what is in the rows that both have', () => {
    const more = MINE.map((line, i) => [line[0], i ? null : 'Where', ...line.slice(1)]);
    expect(cols(more)).toEqual([1, 3, 4]);
    expect(cols([more[0], ['Pluto', 'Far', 80, '=C2'], ...more.slice(1)])).toEqual([1, 3, 4]);
    expect(cols(MINE.map((line) => [line[0], line[2]]))).toEqual([1, null, 2]);
  });

  it('stay the same when only rows came or went, and the other way round', () => {
    const plain = [[1, 1, 1], [2, 2, 2], [2, 2, 2]];
    expect(cols([...plain, [3, 3, 3]], plain)).toEqual([1, 2, 3]);
    const { row } = linesIn(tab([1, 1, 1, 9], [2, 2, 2, 9], [2, 2, 2, 9]), tab(...plain));
    expect([1, 2, 3].map(row)).toEqual([1, 2, 3]);
  });
});
