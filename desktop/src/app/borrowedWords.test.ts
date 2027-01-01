import { describe, expect, it } from 'vitest';
import { borrowedKey, columnsIn } from '../model/borrowed';
import { figuresOf } from '../model/figures';
import type { TableRow } from '../model/planTable';
import { loadedBook } from '../sample/loaded';
import { borrowedCell, borrowedCopy, borrowedSays, lentIn, withBorrowed } from './borrowedWords';

const book = loadedBook();
const f = figuresOf(book);
const month = (when: string): TableRow => ({ is: 'month', when, ahead: when > f.over });

describe('a column of another table', () => {
  const columns = columnsIn('holdings', book, f);
  const find = (name: string) => columns.find((c) => c.name === name)!;

  it('is what its own table says', () => {
    expect(borrowedSays(book, f, month(f.over), find('House loan')).says).toContain('paid off in a month');
    expect(borrowedSays(book, f, { is: 'budget', when: '2026' }, find('House loan'))).toMatchObject({ figure: '', says: '' });
    for (const t of ['planning', 'breakdowns'] as const) for (const b of columnsIn(t, book, f)) expect(borrowedSays(book, f, month(f.over), b).says).toBeTruthy();
  });

  it('is written the way it is there', () => {
    expect(borrowedCell(find('Index fund, return'), 0.0734)).toEqual({ text: '7.3%' });
    expect(borrowedCell(find('Wealth'), -1200).className).toBe('minus');
    expect([borrowedCopy({ as: 'percent' }, 0.0734), borrowedCopy({ as: 'money' }, 12.345678), borrowedCopy({ as: 'rate' }, 0.59)]).toEqual(['7.34%', '12.35', '0.59']);
  });

  it('can be found by name, with the figures of one thing together', () => {
    expect(lentIn(columns, 'end month').map((b) => [b.block, b.ones.map((o) => o.about)])).toEqual([['End of the month', ['Everyday (End of the month)']]]);
    expect(lentIn(columns, 'index fund')[0].ones[0].figures.map((b) => b.figure)).toEqual([undefined, 'paid in', 'gain', 'return']);
  });

  it('keeps its place when others are chosen', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((k) => borrowedKey('holdings', k));
    expect(withBorrowed([a, 'left', b], [b, c])).toEqual(['left', b, c]);
  });
});
