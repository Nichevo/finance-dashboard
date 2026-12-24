import { describe, expect, it } from 'vitest';
import { loadedBook, sheetCopy } from '../sample/loaded';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { monthRange } from './dates';
import { figuresOf } from './figures';
import { mergeGoogle } from './googleSync';
import { enter } from './planEdit';
import { yearsOf } from './planTable';
import { addYear, dropYear, lastAdded, nextYear } from './planYears';

const book = loadedBook();
const b = addYear(book);
const f = figuresOf(b);
const again = (x: Book, copy = sheetCopy()) => mergeGoogle(x, copy, 'later.xlsx', '2026-12-02T09:00:00Z');

describe('adding a year', () => {
  it('makes the plan longer by twelve months', () => {
    expect([nextYear(figuresOf(book)), nextYear(f)]).toEqual(['2029', '2030']);
    expect([yearsOf(f), f.months.length]).toEqual([['2025', '2026', '2027', '2028', '2029'], 51]);
    expect(yearsOf(figuresOf(addYear(b))).at(-1)).toBe('2030');
    expect(addYear(emptyBook())).toEqual(emptyBook());
  });

  it('finishes a year that stops halfway first', () => {
    const half = loadedBook(sheetCopy({ ahead: '2028-06' }));
    expect(nextYear(figuresOf(half))).toBe('2028');
    const more = addYear(half);
    expect(figuresOf(more).months.at(-1)).toBe('2028-12');
    expect(more.entered['2028-07']).toEqual(book.entered['2027-07']);
  });

  it('goes on with the rules, the numbers and the notes of the year before', () => {
    for (const m of ['01', '04', '07', '12']) {
      const { '# one-off costs': _, ...rest } = book.entered[`2028-${m}`];
      expect(b.entered[`2029-${m}`]).toEqual(rest);
    }
    expect(b.words['2029-06']).toEqual({ '# gift notes': 'Birthday' });
    expect([f.at('2029-07', 'holidays'), f.at('2029-08', 'holidays')]).toEqual([1400, undefined]);
    expect(f.at('2029-03', 'power')).toBe(f.at('2028-03', 'power'));
    expect(f.at('2029-12', '= left over')).toEqual(expect.any(Number));
  });

  it('leaves out costs that come once, with the note about them', () => {
    expect([book.entered['2028-05']['# one-off costs'], book.words['2028-05']]).toEqual([2500, { '# comment': 'New heat pump' }]);
    expect(monthRange('2029-01', '2029-12').filter((m) => b.entered[m]['# one-off costs'] !== undefined || b.words[m]?.['# comment'])).toEqual([]);
    // Typed in every year, and without a note beside it.
    expect(b.entered['2029-03']['# car service']).toBe(260);
  });

  it('goes on like the month before or the year before where the sheet works it out in its own way', () => {
    const own = (key: string, at: (m: string) => number): Book => ({
      ...book,
      entered: Object.fromEntries(Object.entries(book.entered).map(([m, { [key]: _, ...cells }]) => [m, cells])),
      forecast: Object.fromEntries(Object.entries(book.forecast).map(([m, cells]) => [m, { ...cells, [key]: at(m) }])),
    });
    const months = monthRange('2026-12', '2028-12');
    // Interest goes down a little every month, and power is higher in winter.
    const interest = addYear(own('loan interest', (m) => 400 - 3 * months.indexOf(m)));
    expect([interest.entered['2029-01']['loan interest'], figuresOf(interest).at('2029-12', 'loan interest')]).toEqual(['last month', 328]);
    const power = addYear(own('power', (m) => (m.slice(5) > '05' && m.slice(5) < '09' ? 260 : 150)));
    expect([power.entered['2029-07'].power, figuresOf(power).at('2029-07', 'power'), figuresOf(power).at('2029-12', 'power')]).toEqual(['last year', 260, 150]);
    expect(addYear(own('power', () => 0)).entered['2029-07'].power).toBeUndefined();
  });

  it('stays after saving, and when a fresh copy of the sheet is loaded', () => {
    expect(figuresOf(readBook(writeBook(b))).months).toEqual(f.months);
    const m = again(enter(b, [{ when: '2029-02', key: 'fuel', entry: 95 }]));
    expect(m.clashes).toEqual([]);
    expect([figuresOf(m.book).at('2029-02', 'fuel'), m.book.entered['2029-03'], yearsOf(figuresOf(m.book)).at(-1)]).toEqual([95, b.entered['2029-03'], '2029']);
  });

  it('is done once the sheet has the year too', () => {
    const m = again(b, sheetCopy({ ahead: '2029-12' }));
    expect([m.clashes, m.book.changed]).toEqual([[], {}]);
    expect(lastAdded(m.book, figuresOf(m.book))).toBeNull();
  });
});

describe('taking a year away again', () => {
  it('leaves nothing of it', () => {
    expect(lastAdded(b, f)).toBe('2029');
    expect(dropYear(enter(b, [{ when: '2029-02', key: 'fuel', entry: 95 }, { when: '2029', key: 'fuel', entry: 1000 }]))).toEqual(book);
  });

  it('goes one year at a time, and never takes one that is in the sheet', () => {
    const two = addYear(b);
    expect(dropYear(two)).toEqual(b);
    expect(dropYear(dropYear(two))).toEqual(book);
    expect([lastAdded(book, figuresOf(book)), dropYear(book)]).toEqual([null, book]);
  });

  it('works when the sheet has a row for its first month with nothing in it', () => {
    const one = loadedBook(sheetCopy({ spare: 1 }));
    expect(figuresOf(one).months.at(-1)).toBe('2028-12');
    expect(dropYear(again(addYear(one), sheetCopy({ spare: 1 })).book)).toEqual({ ...one, google: { ...one.google, file: 'later.xlsx', loaded: '2026-12-02T09:00:00Z' } });
  });

  it('leaves the months of that year that are in the sheet', () => {
    const half = enter(loadedBook(sheetCopy({ ahead: '2028-06' })), [{ when: '2028-05', key: 'fuel', entry: 95 }, { when: '2028', key: 'fuel', entry: 1000 }]);
    expect(lastAdded(addYear(half), figuresOf(addYear(half)))).toBe('2028');
    expect(dropYear(addYear(half))).toEqual(half);
  });
});
