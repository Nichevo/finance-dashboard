import { describe, expect, it } from 'vitest';
import { detailBlocks, type DetailColumn } from '../model/detailTable';
import { figuresOf } from '../model/figures';
import { enter } from '../model/planEdit';
import type { TableRow } from '../model/planTable';
import { loadedBook } from '../sample/loaded';
import { detailSays, detailText } from './detailWords';

const loaded = loadedBook();
const columns = detailBlocks(loaded, { folded: new Set(), hidden: new Map() }).flatMap((b) => b.columns);
const month = (when: string): TableRow => ({ is: 'month', when, ahead: when > '2026-11' });
const year = (when: string): TableRow => ({ is: 'year', when });
/** The column with this heading, and the plan's own one of a block by the block's name. */
const column = (name: string): DetailColumn => columns.find((c) => c.name === name)!;
const says = (row: TableRow, name: string, book = loaded) => {
  const { figure, says } = detailSays(book, figuresOf(book), row, column(name));
  return figure === undefined ? says : `${figure}, ${says}`;
};

describe('what a cell of the breakdowns says', () => {
  it('is what was typed in, or the numbers that it was worked out from', () => {
    expect(says(month('2026-11'), 'Units')).toBe('491, 55,504 − 55,013');
    expect(says(month('2026-11'), 'Bill')).toBe('$176.39, 491 × $0.3012 + 30 × $0.95');
    expect(says(month('2026-11'), 'Price a unit')).toBe('$0.3012, Typed in');
    expect(says(month('2027-02'), 'Units')).toMatch(/^\d+, Same as last year$/);
    expect(says(month('2027-02'), 'Meter')).toBe('Nothing typed in');
  });

  it('says of the plan’s own figure where that comes from', () => {
    expect(says(month('2026-11'), 'Power')).toBe('$176.47, In Planning: from your bank rows');
    expect(says(month('2027-01'), 'Power')).toMatch(/^\$209\.62, In Planning: /);
    const typed = enter(loaded, [{ when: '2026-11', key: 'power', entry: 180 }, { when: '2027-01', key: 'power', entry: 'last month*1.1' }]);
    expect([says(month('2026-11'), 'Power', typed), says(month('2027-01'), 'Power', typed)]).toEqual(['$180.00, In Planning: typed in', '$187.61, In Planning: last month × 1.1']);
  });

  it('says what a year has', () => {
    expect(says(year('2026'), 'Units')).toMatch(/^[\d,]+, Everything added up: 11 months and 1 forecast$/);
    expect(says(year('2026'), 'Price a unit')).toBe('$0.2980, The average of its months: 11 months and 1 forecast');
    expect(says(year('2026'), 'Meter')).toBe('55,504, The last one: November 2026');
    expect(says(year('2027'), 'Power')).toMatch(/^\$[\d,.]+, Everything added up: 12 forecasts$/);
    expect([says(year('2028'), 'Meter'), says(year('2026'), 'Read by')]).toEqual(['Nothing in it', '']);
  });

  it('writes the plan’s figures in whole dollars, and the others in their own way', () => {
    expect([detailText(176.47, column('Power')), detailText(176.389, column('Bill')), detailText(0.3012, column('Price a unit')), detailText(0.045, column('Raise')), detailText(undefined, column('Bill'))]).toEqual(['$176', '$176.39', '$0.3012', '4.5%', '']);
  });
});
