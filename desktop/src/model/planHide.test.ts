import { describe, expect, it } from 'vitest';
import { loadedBook, sheetCopy } from '../sample/loaded';
import { readBook, writeBook, type Book } from './book';
import { figuresOf } from './figures';
import { mergeGoogle } from './googleSync';
import { enter } from './planEdit';
import { hiddenColumns, lastUsed, withShown } from './planHide';
import { shape } from './shape';

const book = loadedBook();
/** By key, without the categories that never got a column. */
const hidden = (b: Book) => Object.fromEntries([...hiddenColumns(b, figuresOf(b))].filter(([, why]) => why !== 'apart'));
const apart = (b: Book) => [...hiddenColumns(b, figuresOf(b))].filter(([, why]) => why === 'apart').map(([key]) => key);
const show = (b: Book, key: string, isShown: boolean) => withShown(b, figuresOf(b), key, isShown);
const OLD = { 'flatmate share': 'old', gym: 'old' };

describe('columns that hide by themselves', () => {
  it('are the ones with nothing in them for a year, and nothing planned', () => {
    expect(hidden(book)).toEqual(OLD);
    expect([lastUsed(book, figuresOf(book), 'gym'), lastUsed(book, figuresOf(book), '# comment'), lastUsed(book, figuresOf(book), '= holiday')]).toEqual(['2025-11', '2028-05', '']);
  });

  it('come back with a forecast, a budget, or a bank row that comes in', () => {
    expect(hidden(enter(book, [{ when: '2028-06', key: 'gym', entry: 50 }]))).toEqual({ 'flatmate share': 'old' });
    expect(hidden(enter(book, [{ when: '2027', key: 'gym', entry: 600 }]))).toEqual({ 'flatmate share': 'old' });
    // A budget for a year that is over, and a forecast of nothing, change nothing.
    expect(hidden(enter(book, [{ when: '2025', key: 'gym', entry: 600 }, { when: '2027-01', key: 'gym', entry: 'last year' }]))).toEqual(OLD);
    const late = { ...book.rows.find((r) => r.category === 'Gym')!, id: 'new', date: '2026-12-03' };
    expect(hidden({ ...book, rows: [...book.rows, late] })).toEqual({ 'flatmate share': 'old' });
  });

  it('can be a whole group, but not a new one, and not a total over several groups', () => {
    const group = (keys: string[]): Book => shape(book, [{ do: 'add', key: '= past', name: 'Past', is: 'group', income: false }, ...keys.map((key) => ({ do: 'move' as const, key, under: '= past' }))]);
    expect(hidden(group([]))).toEqual(OLD);
    // As it is once the sheet has that group too.
    const there = (keys: string[]): Book => ({ ...group(keys), shape: undefined });
    expect(hidden(there(['gym', 'flatmate share']))).toEqual({ ...OLD, '= past': 'old' });
    expect(hidden(there(['gym', 'pets']))).toEqual(OLD);
    const types = { ...book, plan: book.plan.map((c) => (c.key === '= must-haves' ? { ...c, adds: ['gym'] } : c)) };
    expect(hidden(types)).toEqual(OLD);
  });

  it('go together with their notes', () => {
    const noted = shape(book, [{ do: 'add', key: '# gym notes', name: 'Gym notes', is: 'words', income: false, under: '= life', after: 'gym' }]);
    const there: Book = { ...noted, shape: undefined };
    expect(hidden(there)).toEqual({ ...OLD, '# gym notes': 'old' });
    expect(hidden(enter(there, [{ when: '2027-03', key: '# gym notes', entry: 'Start again?' }]))).toEqual({ 'flatmate share': 'old' });
    expect(hidden(show(there, 'gym', true))).toEqual({ 'flatmate share': 'old' });
    expect(hidden(show(there, 'gym', true))).toEqual(hidden(show(show(there, '# gym notes', true), 'gym', true)));
    expect(hidden(show(book, 'gifts', false))).toEqual({ ...OLD, gifts: 'you', '# gift notes': 'you' });
    expect(hidden(show(book, '# gift notes', false))).toEqual({ ...OLD, '# gift notes': 'you' });
  });

  it('can be categories that have no column', () => {
    const rows = book.rows.map((r) => (r.category === 'Gym' ? { ...r, category: 'Swimming' } : r));
    expect(hidden({ ...book, rows })).toEqual({ ...OLD, swimming: 'old' });
    expect(hidden(show({ ...book, rows }, 'swimming', true))).toEqual(OLD);
  });

  it('can say more about others, and small numbers count there', () => {
    const without = (key: string, months = Object.keys(book.entered)) => enter(book, months.map((when) => ({ when, key, entry: null })));
    expect(hidden(without('# bread'))).toEqual({ ...OLD, '# bread': 'old' });
    expect(hidden(without('# bread', Object.keys(book.entered).filter((m) => m !== '2026-02')))).toEqual(OLD);
    const small = enter(without('# bread'), [{ when: '2026-05', key: '# bread', entry: 0.002 }]);
    expect(hidden(small)).toEqual(OLD);
    expect([hidden(show(book, '# bread', false)), lastUsed(small, figuresOf(small), '# bread')]).toEqual([{ ...OLD, '# bread': 'you' }, '2026-05']);
    // What they say more about hides without them: they have a table of their own.
    expect(hidden(show(book, 'pets', false))).toEqual({ ...OLD, pets: 'you' });
  });

  it('are the categories that never got a column too, except for new ones', () => {
    expect(apart(book)).toEqual(['transfers']);
    expect([apart(show(book, 'transfers', true)), show(show(book, 'transfers', true), 'transfers', false)]).toEqual([[], book]);
    const boat = (date: string): Book => ({ ...book, rows: [...book.rows, { ...book.rows[0], id: 'new', date, category: 'Boat' }] });
    expect([apart(boat('2026-09-02')), apart(boat('2026-08-30'))]).toEqual([['transfers'], ['transfers', 'boat']]);
    expect(hidden(show(boat('2026-09-02'), 'boat', false))).toEqual({ ...OLD, boat: 'you' });
    // Without a plan there is nothing else to show.
    expect(apart({ ...book, plan: [] })).toEqual([]);
  });

  it('don’t exist before there is a month that is over', () => {
    expect(hiddenColumns({ ...book, rows: [], typed: {}, forecast: {}, google: undefined }, figuresOf({ ...book, rows: [], typed: {}, forecast: {}, google: undefined })).size).toBe(0);
  });
});

describe('showing and hiding a column yourself', () => {
  it('is remembered only when it isn’t so by itself', () => {
    const b = show(book, 'gym', true);
    expect([b.show, hidden(b)]).toEqual([{ gym: true }, { 'flatmate share': 'old' }]);
    expect(show(b, 'gym', false)).toEqual(book);
    expect(show(book, 'gym', false)).toBe(book);
    const c = show(book, 'fuel', false);
    expect([c.show, hidden(c)]).toEqual([{ fuel: false }, { ...OLD, fuel: 'you' }]);
    expect(show(c, 'fuel', true)).toEqual(book);
  });

  it('takes what is in a group along, and shows the group again with what is in it', () => {
    const b = show(book, '= home', false);
    expect(Object.keys(hidden(b)).sort()).toEqual(['= home', '= loan costs', 'flatmate share', 'gym', 'loan', 'loan interest', 'power', 'rates']);
    expect(show(b, '= home', true)).toEqual(book);
    expect(show(b, 'power', true)).toEqual(book);
    // An old group comes back with everything that is in it.
    const old: Book = { ...book, plan: [...book.plan.filter((c) => c.key !== 'gym'), { key: '= past', name: 'Past', income: false, holds: 'total', adds: ['gym'] }, { key: 'gym', name: 'Gym', income: false, under: '= past' }] };
    expect(hidden(old)).toEqual({ ...OLD, '= past': 'old' });
    expect(hidden(show(old, '= past', true))).toEqual({ 'flatmate share': 'old' });
    expect(hidden(show(old, 'gym', true))).toEqual({ 'flatmate share': 'old' });
  });

  it('is for totals over several groups as well', () => {
    expect(hidden(show(book, '= must-haves', false))).toEqual({ ...OLD, '= must-haves': 'you' });
  });

  it('stays after saving, and when a fresh copy of the sheet is loaded', () => {
    const b = show(show(book, 'gym', true), 'fuel', false);
    expect(readBook(writeBook(b)).show).toEqual(b.show);
    expect(hidden(mergeGoogle(b, sheetCopy(), 'later.xlsx', '').book)).toEqual({ 'flatmate share': 'old', fuel: 'you' });
  });
});
