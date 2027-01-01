import { describe, expect, it } from 'vitest';
import { loadedBook } from '../sample/loaded';
import { borrowedIn, borrowedKey, columnsIn } from './borrowed';
import { detailAt, detailBlocks } from './detailTable';
import { figuresOf } from './figures';
import { worthsOf } from './holdings';
import { columnId, holdingAt, holdingBlocks, summaryAt } from './holdingsTable';
import { leftOverOf } from './planColumns';
import { enter } from './planEdit';
import { blocksOf, cellAt, KEPT, lastTwelve, nextTwelve, sumAt, type TableRow } from './planTable';

const book = loadedBook();
const f = figuresOf(book);
const w = worthsOf(book, f);
const left = leftOverOf(book.plan)!.key;
const month = (when: string): TableRow => ({ is: 'month', when, ahead: when > f.over });
const everyday = book.holdings.find((h) => h.under === 'End of the month')!;
const loan = book.holdings.find((h) => h.name === 'House loan')!;
const fixedIn = (kept: string[], b = book) => {
  const figures = figuresOf(b);
  return blocksOf(b, figures, { folded: new Set(), months: figures.months, kept, borrowed: borrowedIn(kept, b, figures) })[0];
};
const worthOf = (key: string) => borrowedKey('holdings', columnId(key, 'worth'));

describe('a column of another table in the plan', () => {
  it('stands next to what is left over, with the figures that it has over there', () => {
    const block = fixedIn([left, worthOf(everyday.key)]);
    expect([block.key, block.columns.map((c) => c.heading)]).toEqual([KEPT, [book.plan.find((c) => c.key === left)!.name, 'Everyday (End of the month)']]);
    const c = block.columns[1];
    const months = f.months.filter((m) => w.at(m, everyday.key) !== undefined);
    expect(months.length).toBeGreaterThan(20);
    for (const m of months) expect(cellAt(book, f, month(m), c)).toBe(w.at(m, everyday.key));
  });

  it('has the end of a year and of twelve months, and nothing beside a budget', () => {
    const c = fixedIn([worthOf(loan.key)]).columns[0];
    expect(cellAt(book, f, { is: 'year', when: '2025' }, c)).toBe(w.at('2025-12', loan.key));
    expect(sumAt(f, lastTwelve(f), c)).toBe(w.at(f.over, loan.key));
    expect(sumAt(f, nextTwelve(f), c)).toBe(w.at(nextTwelve(f).at(-1)!, loan.key));
    for (const is of ['budget', 'left'] as const) expect(cellAt(book, f, { is, when: '2025' }, c)).toBeUndefined();
  });

  it('goes along when the plan changes', () => {
    // What is paid off after the day of the values is in those of the next month.
    const when = nextTwelve(f)[1];
    const at = (b: typeof book) => cellAt(b, figuresOf(b), month(when), fixedIn([worthOf(loan.key)], b).columns[0])!;
    const paid = loan.paid![0];
    const more = enter(book, [{ when: nextTwelve(f)[0], key: paid, entry: f.at(nextTwelve(f)[0], paid)! + 500 }]);
    expect(Math.abs(at(more) - at(book))).toBeCloseTo(500, 2);
  });

  it('is left out when it is gone', () => {
    expect(fixedIn([left, worthOf('$ gone')]).columns.map((c) => c.key)).toEqual([left]);
    expect(fixedIn([worthOf('$ gone')]).key).not.toBe(KEPT);
  });
});

describe('the other tables', () => {
  it('can have columns of the plan, and of each other', () => {
    const own = book.plan.find((c) => c.detail && c.holds !== 'words')!.key;
    const kept = [borrowedKey('planning', left), borrowedKey('breakdowns', own)];
    const [a, b] = holdingBlocks(book, w, { shows: ['paid'], folded: new Set(), months: w.months, kept, borrowed: borrowedIn(kept, book, f) })[0].columns;
    expect([holdingAt(w, month(f.over), a).n, holdingAt(w, month(f.over), b).n]).toEqual([f.at(f.over, left), f.at(f.over, own)]);
    for (const what of ['paid', 'twelve', 'expected'] as const) expect(summaryAt(w, what, a).n).toBeUndefined();
    const keys = [borrowedKey('planning', left), worthOf(loan.key)];
    const [x, y] = detailBlocks(book, { folded: new Set(), hidden: new Map(), kept: keys, borrowed: borrowedIn(keys, book, f) })[0].columns;
    expect([detailAt(f, month(f.over), x), detailAt(f, month(f.over), y)]).toEqual([f.at(f.over, left), w.at(f.over, loan.key)]);
  });

  it('have a key of their own for every column', () => {
    const keys = (['planning', 'holdings', 'breakdowns'] as const).flatMap((t) => columnsIn(t, book, f).map((b) => b.key));
    expect(new Set(keys).size).toBe(keys.length);
    expect(borrowedIn(keys, book, f).map((b) => b.key).sort()).toEqual([...keys].sort());
  });
});
