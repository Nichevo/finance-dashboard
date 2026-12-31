import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { loadedBook, sheetCopy, TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, type Book } from './book';
import { budgetAt, figuresOf } from './figures';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { besidePlan, leftOver, planByAge, planIn, runningTotal, runsOut, sharesOf } from './graphs';
import { enter } from './planEdit';
import { beforeChanges } from './before';
import { calcOf } from './tabCalc';
import { enterCells, placeOf, readTyped } from './tabEdit';
import type { Tab } from './tabs';
import { openWorkbook } from './xlsx';

const book = loadedBook();
const f = figuresOf(book);
const run = (key: string, year = '2026', b = book) => runningTotal(b, b === book ? f : figuresOf(b), key, year);

describe('the running total of a year', () => {
  it('adds up the months of the group that someone is in, forecasts and all', () => {
    const food = run('groceries')!;
    expect([food.name, food.is, food.year, food.months.length, food.over]).toEqual(['Food', 'spent', '2026', 12, 11]);
    expect(food.sums[0]).toBeCloseTo(f.at('2026-01', '= food')!, 6);
    expect(food.sums[10]).toBeCloseTo(f.sum(f.months.filter((m) => m >= '2026-01' && m <= '2026-11'), '= food'), 6);
    expect(food.sums[11]).toBe(food.total);
    expect(food.budget).toBe(budgetAt(book, '2026', '= food'));
    expect(run('= food')).toEqual(food);
  });

  it('knows which group a column is about', () => {
    const of = (key: string) => run(key)!.name;
    // A group inside another one, what says more about a column, and a comment.
    expect([of('loan'), of('= loan costs'), of('# units'), of('# gift notes')]).toEqual(['Loan costs', 'Loan costs', 'Home', 'Life']);
    expect([of('salary'), of('# raise'), of('# comment'), of('a percentage'), of('= must-haves')]).toEqual(['All income', 'All income', 'All spending', 'All spending', 'Must-haves']);
  });

  it('tells money that comes in, money that is spent and the rest apart', () => {
    expect(['salary', '= left over', 'fuel', '# one-off costs', '= nice-to-haves', 'index fund'].map((k) => run(k)!.is)).toEqual(['in', 'in', 'spent', 'spent', 'spent', 'other']);
  });

  it('has the year before when all of it is there, and a budget when there is one', () => {
    // The sheet starts in October 2025.
    expect(run('groceries')!.before).toBeUndefined();
    expect(run('groceries', '2027')!.before).toBe(run('groceries')!.total);
    expect([run('# one-off costs')!.budget, run('groceries', '2028')!.budget]).toEqual([undefined, undefined]);
    expect([run('groceries', '2027')!.over, run('groceries', '2025')!.months.length]).toEqual([0, 3]);
    expect(run('groceries', '2031')).toBeNull();
    expect(runningTotal(emptyBook(), figuresOf(emptyBook()), 'groceries', '2026')).toBeNull();
  });
});

describe('percentages of income', () => {
  it('have each month by itself beside the six months up to it', () => {
    const its = sharesOf(book, f)!;
    expect(its.lines.map((l) => [l.name, l.over])).toEqual([['All spending', 1], ['All spending', 6], ['Savings', 1], ['Savings', 6]]);
    // The sheet starts in October 2025, and it goes on for a year after the last month that is over.
    expect([its.months[0], its.months[its.over], its.months.at(-1)]).toEqual(['2025-10', '2026-11', '2027-11']);
    expect(its.lines[0].values[its.over]).toBeCloseTo(f.at('2026-11', '= all spending')! / f.at('2026-11', '= all income')!, 9);
    expect(its.lines[1].values.slice(0, 6).map(Number.isFinite)).toEqual([false, false, false, false, false, true]);
    expect(its.isCut).toBe(false);
  });

  it('are about what someone is in, and go by what was chosen', () => {
    expect(sharesOf(book, f, '= savings')!.lines.map((l) => l.key)).toEqual(['= savings', '= savings']);
    const mine: Book = { ...book, measures: [{ of: 'fuel', as: 'share', months: 12 }] };
    expect(sharesOf(mine, f)!.lines.map((l) => [l.key, l.over])).toEqual([['fuel', 1], ['fuel', 12]]);
    expect([sharesOf({ ...book, measures: [] }, f), sharesOf(emptyBook(), figuresOf(emptyBook()))]).toEqual([null, null]);
  });

  it('leave out a month without income, and say so when one is far out', () => {
    const paid = (n: number): Book => ({ ...book, typed: { ...book.typed, '2026-11': { ...book.typed['2026-11'], '= all income': n } } });
    const none = paid(0);
    const some = paid(10);
    expect(sharesOf(none, figuresOf(none))!.lines[0].values[13]).toBeNaN();
    expect(sharesOf(some, figuresOf(some))!.isCut).toBe(true);
  });
});

describe('left over by month', () => {
  it('goes from this January to the end of the year after next', () => {
    const left = leftOver(book, f)!;
    expect([left.name, left.months[0], left.months.at(-1), left.months[left.over]]).toEqual(['Left over', '2026-01', '2028-12', '2026-11']);
    expect(left.values[3]).toBe(f.at('2026-04', '= left over'));
    expect(left.low!.n).toBe(Math.min(...left.values.slice(11)));
    expect(left.below).toBe(0);
  });

  it('says which months ahead fall short', () => {
    const b = enter(book, [{ when: '2027-03', key: 'holidays', entry: 30000 }, { when: '2027-08', key: 'house', entry: 20000 }]);
    const left = leftOver(b, figuresOf(b))!;
    expect([left.low!.month, left.below]).toEqual(['2027-03', 2]);
    expect(left.low!.n).toBeLessThan(-10000);
  });

  it('is nothing without that column', () => {
    expect(leftOver({ ...book, plan: book.plan.filter((c) => c.key !== '= left over') }, f)).toBeNull();
    expect(leftOver(emptyBook(), figuresOf(emptyBook()))).toBeNull();
  });
});

describe('a plan by age', () => {
  const load = (): Book => mergeGoogle(emptyBook(), readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY), 'copy.xlsx', TODAY).book;
  const NOW = 46357.4;
  const HEADERS = { age: 'age', year: 'year', investments: 'at the start' };
  const mine = load();
  const tabOf = (b: Book, name = 'Stop early') => b.tabs.find((t) => t.name === name)!;
  const type = (b: Book, tab: string, cells: Record<string, string>) => enterCells(b, tab, Object.entries(cells).map(([cell, text]) => ({ ...placeOf(cell), to: readTyped(text) })));
  const plan = (b: Book, at = { row: 1, col: 1 }, year = 2026) => {
    const before = beforeChanges(b);
    return planByAge(tabOf(b), planIn(tabOf(b), HEADERS)!, calcOf(b, NOW), before && calcOf(before, NOW), at, year);
  };
  /** A tab with these cells, by row. */
  const tab = (...lines: (string | number | null)[][]): Tab => ({ ...tabOf(mine), name: 'Made here', cells: lines.map((l) => l.map((v) => (v === null ? undefined : { v }))) });
  const read = (t: Tab, at = { row: 1, col: 1 }, year = 2026) => {
    const place = planIn(t);
    return place && planByAge(t, place, calcOf({ ...mine, tabs: [t] }, NOW), null, at, year);
  };

  it('is found by the headings of the app’s settings, or by the usual words', () => {
    expect(planIn(tabOf(mine), HEADERS)).toEqual({ head: 10, age: 1, year: 2, worth: [{ col: 3, name: '' }] });
    expect(planIn(tabOf(mine))).toBeNull();
    expect(planIn(tab(['Age', 'Year', 'Savings'], [50, 2026, 10]))).toEqual({ head: 1, age: 1, year: 2, worth: [{ col: 3, name: '' }] });
    // The second one that is called that.
    const two = tab(['How old', 'Pot', 'Pot'], [50, 1, 2]);
    expect(planIn(two, { age: 'how old', investments: 'pot#2' })!.worth).toEqual([{ col: 3, name: '' }]);
    expect(planIn(tabOf(mine, 'Loan faster'), HEADERS)).toBeNull();
    // A word in a text or a list of names isn't a plan.
    expect(planIn(tab(['Age', 'Savings'], ['Name', 'Bank']))).toBeNull();
    expect(planIn(tab(['Age now', 45], ['Savings', 10]))).toBeNull();
  });

  it('has what everything is worth from this year on', () => {
    const p = plan(mine)!;
    expect([p.ages[0], p.ages.at(-1), p.now.length, p.was, p.at]).toEqual([45, 90, 46, undefined, -1]);
    expect(p.now[0]).toBeCloseTo(calcOf(mine, NOW).value('Stop early', 6, 2) as number, 6);
    expect([plan(mine, { row: 14, col: 5 })!.at, plan(mine, { row: 14, col: 5 }, 2028)!.at, plan(mine, { row: 1, col: 1 }, 2028)!.ages[0]]).toEqual([3, 1, 47]);
  });

  it('puts it beside what it was before the changes that were made here', () => {
    const was = plan(mine)!.now;
    const more = plan(type(mine, 'Stop early', { B7: '30000' }))!;
    more.was!.forEach((n, i) => expect(n).toBeCloseTo(was[i], 6));
    expect(more.now[10]).toBeGreaterThan(more.was![10] + 100_000);
    expect(runsOut(more.ages, more.now)! > runsOut(more.ages, more.was!)!).toBe(true);
    // A budget in Planning that this plan looks at counts as well.
    const less = plan(enter(mine, [{ when: '2027-03', key: 'holidays', entry: 9000 }]))!;
    less.was!.forEach((n, i) => expect(n).toBeCloseTo(was[i], 6));
    expect(less.now.at(-1)!).toBeLessThan(less.was!.at(-1)!);
  });

  it('has one line when a change makes no difference to it', () => {
    expect(plan(type(mine, 'Stop early', { D3: 'A note', D4: '12' }))!.was).toBeUndefined();
    expect(plan(type(mine, 'Loan faster', { B5: '900' }))!.was).toBeUndefined();
  });

  it('can stand beside others, with a name over it and years that are dates', () => {
    const many = tab(
      [null, null, 'Usual', null, 'Slower'],
      [null, null, 'Rate:', null, 'Rate:'],
      ['Age', 'Year', 'Total investments', 'Put in', 'Total investments now'],
      ...[45658, 46023, 46388, 46753].map((day, i) => [44 + i, day, 100 * (i + 1), 5, i < 3 ? 50 * (i + 1) : null]),
      ['Notes'],
    );
    expect(planIn(many)!.worth).toEqual([{ col: 3, name: 'Usual' }, { col: 5, name: 'Slower' }]);
    expect(read(many, { row: 6, col: 4 })).toEqual({ name: 'Usual', ages: [45, 46, 47], years: [2026, 2027, 2028], rows: [5, 6, 7], col: 3, now: [200, 300, 400], at: 1 });
    // This one ends sooner.
    expect(read(many, { row: 6, col: 7 })).toEqual({ name: 'Slower', ages: [45, 46], years: [2026, 2027], rows: [5, 6], col: 5, now: [100, 150], at: 1 });
    // All of it is over, so that is what there is to see.
    expect(read(many, { row: 1, col: 1 }, 2031)!.ages).toEqual([44, 45, 46, 47]);
  });

  it('goes beside another plan by year, or else by age', () => {
    const one = { name: '', ages: [45, 46, 47], years: [2026, 2027, 2028], now: [1, 2, 3], at: -1 };
    // Someone can be a year younger in an older plan.
    const older = { name: '', ages: [44, 45, 46], years: [2026, 2027, 2028], now: [10, 20, 30], at: -1 };
    expect(besidePlan(one, older)).toEqual([10, 20, 30]);
    expect(besidePlan(one, { ...older, years: undefined })).toEqual([20, 30, NaN]);
  });

  it('says at what age the money is gone', () => {
    expect(runsOut([60, 61, 62], [10, 0, -1])).toBe(62);
    expect(runsOut([60, 61], [10, 0])).toBeNull();
    expect(read(tab(['Age', 'Savings'], [60, 10], [61, 'none']))).toBeNull();
  });
});

describe('the plan before the changes', () => {
  it('is nothing for as long as nothing was changed', () => {
    expect(beforeChanges(book)).toBeNull();
    // What is over is what it is, and words change nothing.
    expect(beforeChanges(enter(book, [{ when: '2026-05', key: 'power', entry: 400 }, { when: '2027-02', key: '# comment', entry: 'Other fridge' }]))).toBeNull();
  });

  it('has the forecasts and budgets that Google still has', () => {
    const b = enter(book, [{ when: '2027-01', key: 'loan', entry: 900 }, { when: '2027', key: 'groceries', entry: 9999 }, { when: '2026-05', key: 'power', entry: 400 }]);
    const [was, now] = [figuresOf(beforeChanges(b)!), figuresOf(b)];
    for (const m of ['2027-01', '2027-06', '2028-12']) expect(was.at(m, 'loan')).toBe(f.at(m, 'loan'));
    expect(budgetAt(beforeChanges(b)!, '2027', 'groceries')).toBe(budgetAt(book, '2027', 'groceries'));
    // A figure of a month that is over stays: it is what was spent.
    expect([was.at('2026-05', 'power'), now.at('2026-05', 'power')]).toEqual([400, 400]);
  });

  it('comes to nothing once Google has them too', () => {
    const b = enter(book, [{ when: '2027-01', key: 'groceries', entry: 900 }]);
    expect(figuresOf(beforeChanges(b)!).at('2027-01', 'groceries')).toBeCloseTo(f.at('2027-01', 'groceries')!, 6);
    expect(beforeChanges(mergeGoogle(book, sheetCopy(), 'later.xlsx', '2026-12-02T09:00:00Z').book)).toBeNull();
  });
});
