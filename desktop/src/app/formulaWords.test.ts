import { describe, expect, it } from 'vitest';
import { figuresOf } from '../model/figures';
import { namesOf } from '../model/names';
import { loadedBook } from '../sample/loaded';
import { GROWTH } from '../model/holdingEdit';
import { calledIn, cameFrom, typedAs, whyNot } from './formulaWords';

const book = loadedBook();
const f = figuresOf(book);
const names = namesOf(book);

describe('the numbers behind a figure', () => {
  const said = (when: string, key: string, e = book.entered[when][key]) => cameFrom(book, f, { when, key }, e);

  it('are written the way each column has them', () => {
    expect(said('2026-11', '# units')).toBe('55,504 − 55,013');
    expect(said('2026-11', '# bill')).toBe('491 × $0.3012 + 30 × $0.95');
    expect(said('2027-03', 'power', '[$ usd] last year*[salary] last year')).toMatch(/^0\.\d{4} × \$[\d,]+\.\d\d$/);
  });

  it('are nothing where there is nothing, and rules are said in words', () => {
    expect(said('2027-03', 'power', '[# price a unit]*[# meter] 90 years ago')).toBe('$0.3012 × nothing');
    expect([said('2027-03', 'power', 'last year*1.1'), said('2027-03', 'power', 12)]).toEqual(['Last year × 1.1', 'Typed in']);
  });
});

describe('what was typed into a cell', () => {
  it('is written the way it is typed there', () => {
    const typed = (when: string, key: string, e: Parameters<typeof typedAs>[3]) => typedAs(book, names, { when, key }, e);
    expect([typed('2027-01', 'fuel', 90), typed('2027-01', 'fuel', 'last year*1.03'), typed('2027-01', 'power', '[# units]*0.32')]).toEqual(['90', '=last year*1.03', '=[Units]*0.32']);
    expect([typed('2027-01', '# raise', 0.035), typed('2027-01', '# price a unit', 0.3012), typed('2026-12', '# read by', 'Them'), typed('2027-02', '# comment', 'New fridge')]).toEqual(['3.5%', '0.3012', 'Them', 'New fridge']);
    expect([typed(GROWTH, '$ us shares', 0.09), typed('2026-12', '$ us shares', '849/USD'), typed('2027-01', 'fuel', null), typed('2027-02', '# comment', null)]).toEqual(['9%', '=849/USD', '', '']);
  });
});

describe('what a cell is called in a formula', () => {
  const called = (from: [string, string], to: [string, string]) => calledIn({ when: from[0], key: from[1] }, { when: to[0], key: to[1] }, names);

  it('goes by its column and its month', () => {
    expect(called(['2027-03', '# bill'], ['2027-03', '# units'])).toBe('[Units]');
    expect(called(['2027-03', 'power'], ['2026-03', '# bill'])).toBe('[Bill] last year');
    expect([called(['2027-03', 'power'], ['2027-02', 'power']), called(['2027-01', 'power'], ['2026-08', 'power'])]).toEqual(['last month', '5 months ago']);
    // A budget looks at whole years.
    expect([called(['2027', 'fuel'], ['2026', 'fuel']), called(['2027', 'fuel'], ['2025', 'power'])]).toEqual(['last year', '[Power] 2 years ago']);
  });

  it('isn’t there for what a formula can’t look at', () => {
    expect([called(['2027-03', '# bill'], ['2027-04', '# units']), called(['2027-03', '# bill'], ['2027-03', '# bill'])]).toEqual([null, null]);
    expect([called(['2027-03', 'power'], ['2026', 'power']), called(['2027-03', 'power'], ['2027-03', '# read by']), called(['2027-03', 'power'], ['2027-03', 'transfers'])]).toEqual([null, null, null]);
  });
});

describe('why something can’t be read', () => {
  it('is a name that no column has, or else what can be typed', () => {
    expect(whyNot('=[Units]*[Prise]', names, 'Type a number.')).toBe('There is no column called “Prise”. Click on one of its cells to put its name in.');
    expect(whyNot('=[Units]**2', names, 'Type a number.')).toBe('Type a number.');
  });
});
