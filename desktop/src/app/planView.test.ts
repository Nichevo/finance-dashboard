import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { keptIn, readView, withColumn, withKept } from './planView';
import { showing } from './tableView';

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

describe('coming from another table', () => {
  const months = readView(null);
  const years = { ...months, rows: 'years' as const };

  it('opens the year that a month is in, and goes back far enough', () => {
    expect(showing(months, '2027-03', '2026-11')).toEqual(months);
    expect(showing({ ...months, turned: ['2026', '2027'] }, '2027-03', '2026-11').turned).toEqual(['2026']);
    expect([showing(years, '2027-03', '2026-11').turned, showing({ ...years, turned: ['2027'] }, '2027-03', '2026-11').turned]).toEqual([['2027'], ['2027']]);
    expect([showing(months, '2022-03', '2026-11').back, showing({ ...years, yearsBack: 2 }, '2022', '2026-11')]).toEqual([4, { ...years, yearsBack: 4 }]);
  });

  it('opens the groups that a column is in, and leaves the others as they are', () => {
    const { plan } = loadedBook();
    expect(withColumn(plan, months, 'power')).toBe(months);
    const inGroups = withColumn(plan, { ...months, columns: 'groups' }, 'loan');
    expect(inGroups.folded).toEqual(expect.arrayContaining(['= food', '= car']));
    expect([inGroups.folded!.includes('= home'), inGroups.folded!.includes('= loan costs')]).toEqual([false, false]);
    expect(withColumn(plan, { ...months, folded: ['= food', '= home'], closed: ['totals'] }, 'power').folded).toEqual(['= food']);
  });
});

describe('the columns that stay beside the months', () => {
  it('are what is left over, until something else was chosen', () => {
    const { plan } = loadedBook();
    expect(keptIn(plan, readView(null))).toEqual(['= left over']);
    expect(keptIn(plan, readView(JSON.stringify({ kept: [] })))).toEqual([]);
    expect(keptIn([], {})).toEqual([]);
  });

  it('come behind each other, or in front of the one that they are dropped on', () => {
    expect(withKept(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(withKept(['a', 'b'], 'c', 'b')).toEqual(['a', 'c', 'b']);
    expect(withKept(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(withKept(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a']);
    expect(withKept(['a', 'b'], 'a', 'a')).toEqual(['a', 'b']);
  });
});
