import { beforeAll, describe, expect, it } from 'vitest';
import { looksLikeAmount, readEntries, writeEntries, type PhoneEntry } from '../../../src/data/entries';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { addMonths } from './dates';
import { figuresOf, lastOver } from './figures';
import { canEnterIn, offerOf, phoneWaiting, putIn, settle } from './fromPhone';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { worthAt } from './holdingEdit';
import { enter, entryAt } from './planEdit';
import { notesOf } from './shape';
import { openWorkbook } from './xlsx';

let book: Book;
let ahead: string;
let n = 0;
const typed = (some: Partial<PhoneEntry>): PhoneEntry => ({ id: `e${++n}`, at: `2026-12-24T09:00:${String(n % 60).padStart(2, '0')}.000Z`, is: 'plan', month: ahead, key: 'groceries', name: 'Groceries', amount: '50', how: 'more', ...some });
const at = (b: Book, month: string, key: string) => figuresOf(b).at(month, key) ?? 0;

beforeAll(() => {
  book = mergeGoogle(emptyBook(), readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY), 'copy.xlsx', TODAY).book;
  ahead = addMonths(lastOver(book), 3);
});

describe('what can be typed on a phone', () => {
  it('has the months ahead, the columns that take a figure, and the holdings', () => {
    const can = canEnterIn(book, TODAY);
    expect(can.months[0]).toBe(addMonths(lastOver(book), 1));
    expect(can.months.length).toBeLessThanOrEqual(24);
    expect(can.plan.find((c) => c.key === 'groceries')).toMatchObject({ name: 'Groceries' });
    expect(can.plan.some((c) => c.key.startsWith('= '))).toBe(false);
    expect(can.worth.length).toBeGreaterThan(0);
    expect(can.worth.every((h) => book.holdings.find((x) => x.key === h.key)!.is !== 'rate')).toBe(true);
    const some = can.worth.find((h) => h.last)!;
    expect(String(worthAt(book, some.month, some.key))).toBe(some.last);
    expect(can.done).toEqual([]);
  });

  it('comes back the way it was written, without what isn’t whole', () => {
    const all = [typed({}), typed({ is: 'note', note: 'Ask about the roof' })];
    expect(readEntries(writeEntries(all))).toEqual(all);
    expect(readEntries(JSON.stringify({ app: 'Finance app', version: 1, entries: [null, 5, { id: 'x' }, { ...all[0], month: '2027-13' }, { ...all[0], amount: 50 }, { ...all[1], note: '' }] }))).toEqual([]);
    expect(() => readEntries('{"app":"Other","entries":[]}')).toThrow('isn’t from');
    expect(() => readEntries('{"app":"Finance app","version":2,"entries":[]}')).toThrow('newer');
  });

  it('knows an amount from a slip', () => {
    expect(['250', '-250', '$1,250.50', '.5'].map((t) => looksLikeAmount(t, 'plan'))).toEqual([true, true, true, true]);
    expect(['', 'abc', '849/usd', '2..5', '-'].map((t) => looksLikeAmount(t, 'plan'))).toEqual([false, false, false, false, false]);
    expect(['1200+350', '849/usd', '12,300', 'usd', ''].map((t) => looksLikeAmount(t, 'worth'))).toEqual([true, true, true, false, false]);
  });
});

describe('putting in what was typed on a phone', () => {
  it('adds to what is planned, or takes its place', () => {
    const was = at(book, ahead, 'groceries');
    expect(at(putIn(book, [typed({ amount: '50' })], TODAY), ahead, 'groceries')).toBeCloseTo(was + 50, 2);
    expect(at(putIn(book, [typed({ amount: '-$1,000' })], TODAY), ahead, 'groceries')).toBeCloseTo(was - 1000, 2);
    expect(at(putIn(book, [typed({ amount: '900', how: 'instead' })], TODAY), ahead, 'groceries')).toBe(900);
    // Two for the same month both count.
    expect(at(putIn(book, [typed({}), typed({ amount: '25' })], TODAY), ahead, 'groceries')).toBeCloseTo(was + 75, 2);
  });

  it('keeps a rule that is there', () => {
    const ruled = enter(book, [{ when: ahead, key: 'groceries', entry: 'last year*1.03' }]);
    const next = putIn(ruled, [typed({ amount: '80' })], TODAY);
    const c = next.plan.find((x) => x.key === 'groceries')!;
    expect(entryAt(next, c, ahead)).toBe('last year*1.03 + 80');
    expect(at(next, ahead, 'groceries')).toBeCloseTo(at(ruled, ahead, 'groceries') + 80, 2);
    const other = enter(book, [{ when: ahead, key: 'groceries', entry: '[power]*2' }]);
    expect(at(putIn(other, [typed({ amount: '-80' })], TODAY), ahead, 'groceries')).toBeCloseTo(at(other, ahead, 'groceries') - 80, 2);
  });

  it('puts what it is about in the column for that', () => {
    const cost = book.plan.find((c) => notesOf(book.plan, c.key) && c.holds !== 'total')!;
    const words = notesOf(book.plan, cost.key)!;
    const once = putIn(book, [typed({ key: cost.key, note: 'New fence' })], TODAY);
    const said = book.words[ahead]?.[words.key];
    expect(once.words[ahead][words.key]).toBe(said ? `${said}, New fence` : 'New fence');
    expect(putIn(once, [typed({ key: cost.key, note: 'Gate' })], TODAY).words[ahead][words.key]).toMatch(/New fence, Gate$/);
  });

  it('types what something is worth', () => {
    const h = canEnterIn(book, TODAY).worth.find((x) => x.last)!;
    const month = TODAY.slice(0, 7);
    const next = putIn(book, [typed({ is: 'worth', key: h.key, name: h.name, month, amount: '1,200+350' })], TODAY);
    expect(worthAt(next, month, h.key)).toBe('1200+350');
    expect(offerOf(book, typed({ is: 'worth', key: h.key, month: addMonths(month, 1) }), TODAY).why).toContain('hasn’t begun');
    expect(offerOf(book, typed({ is: 'worth', key: h.key, month, amount: '5/xyz' }), TODAY).why).toContain('can’t be read');
  });

  it('says why something can’t be put in, and keeps it waiting', () => {
    const bad = [typed({ month: lastOver(book) }), typed({ key: 'not here', name: 'Not here' }), typed({ amount: 'lots' })];
    expect(bad.map((e) => offerOf(book, e, TODAY).why)).toEqual([expect.stringContaining('is over'), 'There is no Not here here any more.', expect.stringContaining('isn’t an amount')]);
    expect(putIn(book, bad, TODAY)).toBe(book);
  });

  it('never offers the same entry twice', () => {
    const [a, b, c] = [typed({}), typed({}), typed({ is: 'note', note: 'Ask about the roof' })];
    expect(phoneWaiting(book, [c, b, a, a]).map((e) => e.id)).toEqual([a.id, b.id, c.id]);
    const next = settle(putIn(book, [a], TODAY), [c]);
    expect(phoneWaiting(next, [a, b, c])).toEqual([b]);
    expect(canEnterIn(next, TODAY).done).toEqual([a.id, c.id]);
    expect(readBook(writeBook(next)).fromPhone).toEqual([a.id, c.id]);
  });
});
