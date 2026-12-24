import { describe, expect, it } from 'vitest';
import { readView } from './planView';

describe('how the planning table was left', () => {
  it('starts with a row for each month and a column for each category', () => {
    expect(readView(null)).toMatchObject({ rows: 'months', columns: 'categories', totals: true, budgets: true, hidden: false, size: 1 });
    expect(readView('not json')).toEqual(readView(null));
  });

  it('keeps what was chosen, and fills in what an older version didn’t have', () => {
    expect(readView(JSON.stringify({ rows: 'years', budgets: false, size: 0.8 }))).toEqual({ ...readView(null), rows: 'years', budgets: false, size: 0.8 });
  });

  it('knows what each choice of the first version comes to', () => {
    const of = (zoom: string) => readView(JSON.stringify({ zoom, empty: true, back: 2 }));
    expect(['years', 'months', 'categories'].map((z) => [of(z).rows, of(z).columns])).toEqual([['years', 'groups'], ['months', 'groups'], ['months', 'categories']]);
    expect(of('years')).toEqual({ ...readView(null), rows: 'years', columns: 'groups', back: 2 });
  });
});
