import { describe, expect, it } from 'vitest';
import { ruleWords, viewWords, type Named } from './listWords';

const SHELF: Named = { name: 'Shelf', kind: 'text' };
const PAID: Named = { name: 'Paid', kind: 'number', format: '"$"#,##0' };
const BOUGHT: Named = { name: 'Bought', kind: 'date', format: 'd/mm/yyyy' };
const about = (col: number) => [SHELF, PAID, BOUGHT][col - 1];

describe('what is shown of a list', () => {
  it('names what was ticked, or says how much that is', () => {
    expect(ruleWords({ only: ['Top'] }, SHELF)).toBe('Shelf is Top');
    expect(ruleWords({ only: ['Top', 'Wall', ''] }, SHELF)).toBe('Shelf is Top, Wall or empty');
    expect(ruleWords({ only: ['Top', 'Wall', 'Floor', ''] }, SHELF)).toBe('Shelf is one of 4');
    expect(ruleWords({ only: [] }, SHELF)).toBe('Shelf has nothing ticked');
  });

  it('writes amounts and days the way that the column does', () => {
    expect(ruleWords({ from: 25 }, PAID)).toBe('Paid from $25');
    expect(ruleWords({ from: 25, to: 1200 }, PAID)).toBe('Paid from $25 up to $1,200');
    expect(ruleWords({ to: 45325 }, BOUGHT)).toBe('Bought up to 3/02/2024');
    expect(ruleWords({ from: 40, to: 40 }, PAID)).toBe('Paid is $40');
    expect(ruleWords({ only: ['Top'], words: ' to ' }, SHELF)).toBe('Shelf is Top and has “to”');
  });

  it('says how many rows are left, and how they are sorted', () => {
    const rows = [6, 4];
    expect(viewWords({ rules: [{ col: 1, only: ['Top'] }, { col: 2, from: 10 }, { col: 3 }], sorts: [{ col: 2, isDown: true }, { col: 1 }], rows, of: 7 }, about)).toEqual({
      shown: '2 of 7 rows shown.',
      by: 'Shelf is Top, and Paid from $10.',
      sorted: 'Sorted by Paid, largest first, then by Shelf.',
    });
    expect(viewWords({ rules: [], sorts: [{ col: 1 }], rows, of: 2 }, about)).toEqual({ shown: '', by: '', sorted: 'Sorted by Shelf, A to Z.' });
    expect(viewWords({ rules: [], sorts: [{ col: 3, isDown: true }], rows, of: 2 }, about).sorted).toBe('Sorted by Bought, newest first.');
  });
});
