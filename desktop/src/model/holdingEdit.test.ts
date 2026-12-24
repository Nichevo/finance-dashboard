import { describe, expect, it } from 'vitest';
import { googleCopy } from '../sample/files';
import { loadedBook, sheetCopy, TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { readBook, writeBook, type Book } from './book';
import { monthRange } from './dates';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { addHolding, canType, changeHolding, enterWorth, GROWTH, hiddenHoldings, holdingNameProblem, readGrowth, removeHolding, withHoldingShown, worthAt, type WorthCell } from './holdingEdit';
import { worthsOf, type Holding } from './holdings';
import { addYear, dropYear } from './planYears';
import { shape } from './shape';
import { openWorkbook, type Cell } from './xlsx';

const book = loadedBook();
const { places } = googleCopy(fakeRows());
const rowOf = (month: string) => monthRange('2025-10', month).length + 3;
const type = (b: Book, cells: WorthCell[], today = TODAY) => enterWorth(b, cells, today);
const at = (b: Book, month: string, key: string) => worthsOf(b).at(month, key);
/** Loads a fresh copy, with some cells of it changed. */
function again(b: Book, cells: [name: string, when: string | number, cell: Cell][] = [], today = '2026-12-02T09:00:00Z') {
  const wb = openWorkbook(googleCopy(fakeRows()).bytes);
  for (const [name, when, cell] of cells) wb.sheet('Plan')!.set(typeof when === 'number' ? when : rowOf(when), places.worth[name], cell);
  return mergeGoogle(b, readGoogleCopy(wb, today), 'later.xlsx', today);
}

describe('typing what something is worth', () => {
  it('goes on from the new value, and remembers what the sheet has', () => {
    const was = book.worth['2026-12']['$ retirement fund'];
    const b = type(book, [{ when: '2026-12', key: '$ retirement fund', entry: 45000 }]);
    expect(at(b, '2027-01', '$ retirement fund')).toBeCloseTo(45000 * (1 + 0.055 / 12) + 95, 6);
    expect(b.changed['2026-12']).toEqual({ '$ retirement fund': { was } });
    // Typed back again, it is as if nothing happened.
    expect(type(b, [{ when: '2026-12', key: '$ retirement fund', entry: was }])).toEqual(book);
    expect(type(b, [{ when: '2026-12', key: '$ retirement fund', entry: 45000 }])).toBe(b);
  });

  it('is what you expect when the month hasn’t begun, until its value is typed in', () => {
    const b = type(book, [{ when: '2027-02', key: '$ index fund', entry: '30000+500' }]);
    expect([b.expect['2027-02'], b.worth['2027-02']]).toEqual([{ '$ index fund': '30000+500' }, undefined]);
    expect([worthsOf(b).last, at(b, '2027-02', '$ index fund')]).toEqual(['2026-12', 30500]);
    const real = type(b, [{ when: '2027-02', key: '$ index fund', entry: 29000 }], '2027-02-21');
    expect([real.expect, real.worth['2027-02'], worthsOf(real).last]).toEqual([{}, { '$ index fund': 29000 }, '2027-02']);
    expect(real.changed['2027-02']).toEqual({ '$ index fund': { was: null } });
  });

  it('follows its own forecast again once it is emptied', () => {
    const b = type(book, [{ when: '2027-02', key: '$ index fund', entry: 1 }]);
    expect(type(b, [{ when: '2027-02', key: '$ index fund', entry: null }])).toEqual(book);
    const empty = type(book, [{ when: '2026-12', key: '$ index fund', entry: null }]);
    expect(at(empty, '2026-12', '$ index fund')).toBeCloseTo(at(book, '2026-11', '$ index fund')! * (1 + 0.072 / 12) + 625, 6);
  });

  it('changes how much it grows in a year', () => {
    expect(['6', '6%', ' 6.5 % ', '-2', '', 'fast'].map(readGrowth)).toEqual([0.06, 0.06, 0.065, -0.02, null, undefined]);
    const b = type(book, [{ when: GROWTH, key: '$ us shares', entry: 0.1 }]);
    expect(at(b, '2027-01', '$ us shares')).toBeCloseTo(at(book, '2026-12', '$ us shares')! * (1 + 0.1 / 12), 6);
    expect(b.changed[GROWTH]).toEqual({ '$ us shares': { was: 0.08 } });
    const none = type(book, [{ when: GROWTH, key: '$ us shares', entry: null }]);
    expect([worthAt(none, GROWTH, '$ us shares'), at(none, '2027-06', '$ us shares')]).toEqual([null, at(book, '2026-12', '$ us shares')]);
  });

  it('can’t be done where it would say nothing', () => {
    const one = (key: string) => book.holdings.find((h) => h.key === key)!;
    expect([canType(one('$ usd'), '2026-12', TODAY), canType(one('$ usd'), '2027-01', TODAY)]).toEqual([true, false]);
    expect(['$ house loan', '$ usd', '$ wise', '$ worth'].map((k) => canType(one(k), GROWTH, TODAY))).toEqual([false, false, true, true]);
    expect(type(book, [{ when: '2027-01', key: '$ usd', entry: 0.6 }, { when: '2026-12', key: '$ nothing', entry: 5 }])).toBe(book);
  });

  it('is in the master file', () => {
    const b = type(book, [{ when: '2027-02', key: '$ index fund', entry: '30000+500' }, { when: '2026-12', key: '$ wise', entry: 12.5 }, { when: GROWTH, key: '$ us shares', entry: 0.1 }]);
    expect(readBook(writeBook(b))).toEqual(b);
  });
});

describe('which ones there are', () => {
  const setup = { name: ' Green  bonds ', is: 'investment' as const, paid: ['hobbies'] };
  const { book: b, key } = addHolding(book, setup);
  const bonds = (x: Book) => x.holdings.find((h) => h.key === '$ green bonds');

  it('can be more than the sheet has', () => {
    expect([key, bonds(b)]).toEqual(['$ green bonds', { key: '$ green bonds', name: 'Green bonds', is: 'investment', paid: ['hobbies'], mine: true }]);
    const filled = type(b, [{ when: '2026-12', key, entry: 900 }, { when: GROWTH, key, entry: 0.04 }]);
    expect(at(filled, '2027-01', key)).toBeCloseTo(900 * (1 + 0.04 / 12) + 45, 6);
    expect(addHolding(b, setup).key).toBe('$ green bonds 2');
  });

  it('need a name that no other one has', () => {
    expect([holdingNameProblem(book, ' '), holdingNameProblem(book, 'us  Shares'), holdingNameProblem(book, 'US shares', '$ us shares'), holdingNameProblem(book, 'Gold')]).toEqual([expect.any(String), expect.any(String), null, null]);
  });

  it('can be set up in another way, which keeps the growth', () => {
    const c = changeHolding(book, '$ us shares', { name: 'American shares', is: 'investment', paid: ['index fund'] });
    expect(c.holdings.find((h) => h.key === '$ us shares')).toEqual({ key: '$ us shares', name: 'American shares', is: 'investment', paid: ['index fund'], rate: 0.08, mine: true });
  });

  it('go again with everything that was typed in, when the sheet doesn’t have them', () => {
    const filled = withHoldingShown(type(b, [{ when: '2026-12', key, entry: 900 }, { when: '2027-03', key, entry: 950 }]), worthsOf(b), key, false);
    expect(filled.show).toEqual({ [key]: false });
    expect(removeHolding(filled, key)).toEqual(book);
    expect(removeHolding(book, '$ us shares')).toBe(book);
  });

  it('follow what a category is called in the plan', () => {
    const c = shape(b, [{ do: 'rename', key: 'hobbies', name: 'Bonds' }, { do: 'rename', key: 'loan interest', name: 'Interest' }]);
    expect(bonds(c)!.paid).toEqual(['bonds']);
    const m = again(c).book;
    expect([bonds(m)!.paid, m.holdings.find((h) => h.key === '$ house loan')!.interest]).toEqual([['bonds'], 'interest']);
  });
});

describe('the ones that are out of the way', () => {
  const w = worthsOf(book);

  it('have had nothing in them for a year', () => {
    expect([...hiddenHoldings(book, w)]).toEqual([['$ old fund', 'old']]);
    // In the year after it was closed, it still shows what became of it.
    const early = { ...book, worth: Object.fromEntries(Object.entries(book.worth).filter(([m]) => m < '2026-11')) };
    expect(hiddenHoldings(early, worthsOf(early)).size).toBe(0);
  });

  it('are the ones that you hide as well, and stay in view when you want that', () => {
    const b = withHoldingShown(withHoldingShown(book, w, '$ wise', false), w, '$ old fund', true);
    expect(b.show).toEqual({ '$ wise': false, '$ old fund': true });
    expect([...hiddenHoldings(b, w)]).toEqual([['$ wise', 'you']]);
    expect(withHoldingShown(withHoldingShown(b, w, '$ wise', true), w, '$ old fund', false)).toEqual(book);
  });

  it('aren’t the ones that were just added', () => {
    const { book: b, key } = addHolding(book, { name: 'Gold', is: 'investment' });
    expect(hiddenHoldings(b, worthsOf(b)).has(key)).toBe(false);
  });
});

describe('a fresh copy of the sheet', () => {
  const b = type(book, [
    { when: '2026-12', key: '$ retirement fund', entry: 45000 },
    { when: '2027-02', key: '$ index fund', entry: 31000 },
    { when: GROWTH, key: '$ us shares', entry: 0.1 },
  ]);

  it('leaves what was typed here, for as long as the sheet doesn’t have it', () => {
    const m = again(b);
    expect([m.clashes, m.book.changed]).toEqual([[], b.changed]);
    expect([m.book.worth, m.book.expect, m.book.holdings]).toEqual([b.worth, b.expect, b.holdings]);
    expect(m.asGoogle.worth).toEqual(book.worth);
  });

  it('is done with it once the sheet has the same', () => {
    const m = again(b, [['Retirement fund', '2026-12', { v: 45000 }], ['US shares', 2, { f: '10%/12', v: 0.1 / 12 }]]);
    expect(m.book.changed).toEqual({ '2027-02': { '$ index fund': { was: null } } });
    expect(m.book.worth['2026-12']['$ retirement fund']).toBe(45000);
  });

  it('counts where the sheet was changed as well, and says so', () => {
    const m = again(b, [['Retirement fund', '2026-12', { v: 44000 }], ['US shares', 2, { f: '9%/12', v: 0.09 / 12 }]]);
    expect(m.clashes).toEqual([
      { when: '2026-12', key: '$ retirement fund', name: 'Retirement fund', mine: 45000, google: 44000 },
      { when: GROWTH, key: '$ us shares', name: 'US shares', mine: 0.1, google: 0.09 },
    ]);
    expect([worthAt(m.book, '2026-12', '$ retirement fund'), worthAt(m.book, GROWTH, '$ us shares')]).toEqual([44000, 0.09]);
  });

  it('has what a month came to, which is no clash with what you expected of it', () => {
    const m = again(b, [['Index fund', '2027-02', { v: 30100 }]], '2027-02-22T09:00:00Z');
    expect(m.clashes).toEqual([]);
    expect([m.book.expect['2027-02'], m.book.worth['2027-02']['$ index fund'], m.book.changed['2027-02']]).toEqual([undefined, 30100, undefined]);
  });

  it('leaves how they were set up here, and the ones that it doesn’t have', () => {
    const setup: Omit<Holding, 'key'> = { name: 'American shares', is: 'apart', under: 'Others' };
    const added = addHolding(changeHolding(b, '$ us shares', setup), { name: 'Gold', is: 'investment' });
    const filled = type(added.book, [{ when: '2026-11', key: added.key, entry: 500 }, { when: '2027-05', key: added.key, entry: 600 }]);
    const m = again(filled).book;
    expect([m.holdings, m.worth['2026-11'][added.key], m.expect['2027-05'][added.key], m.changed]).toEqual([filled.holdings, 500, 600, filled.changed]);
    expect(again(again(filled).book).book).toEqual(m);
  });

  it('without anything of the kind changes nothing', () => {
    const copy = sheetCopy();
    const { holdings: _, ...planning } = copy.planning;
    const m = mergeGoogle(b, { ...copy, planning }, 'other.xlsx', TODAY);
    expect([m.book.holdings, m.book.worth, m.book.expect]).toEqual([b.holdings, b.worth, b.expect]);
  });
});

describe('a year that was added', () => {
  it('goes again with what was expected of it, and leaves the growth', () => {
    const b = type(addYear(book), [{ when: '2029-06', key: '$ index fund', entry: 90000 }, { when: GROWTH, key: '$ index fund', entry: 0.05 }]);
    expect(worthsOf(b).months.at(-1)).toBe('2029-12');
    const less = dropYear(b);
    expect([worthsOf(less).months.at(-1), less.expect, less.changed]).toEqual(['2028-12', {}, { [GROWTH]: { '$ index fund': { was: 0.072 } } }]);
  });
});
