import { describe, expect, it } from 'vitest';
import { googleCopy, statementFolder } from '../sample/files';
import { loadedBook } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { readBook, writeBook, type Book } from './book';
import { readGoogleCopy } from './googleCopy';
import { markPasted, mergeGoogle, waiting } from './googleSync';
import { gapsSince, sessionsIn, stepsWaiting, tablesBefore, tickSteps, type StepId } from './monthly';
import { KINDS, readFile } from './statements';
import { enterWorth } from './holdingEdit';
import { enter } from './planEdit';
import { choose, takeIn } from './work';
import { openWorkbook } from './xlsx';

const start = loadedBook();
const rows = fakeRows();
const files = statementFolder(rows).flatMap((f) => readFile(f.name, f.bytes));
const added = takeIn(start, files, '2027-01-02T09:00:00Z');
const settled = waiting(added).reduce((b, r) => (b.rows.find((x) => x.id === r.id)!.category === undefined ? choose(b, r.id, 'Gifts').book : b), added);
const pasted = KINDS.reduce((b, k) => markPasted(b, k), settled);

const stepOf = (book: Book, id: StepId, differ = 0) => sessionsIn(book, '2027-01', differ).flatMap((s) => s.steps).find((s) => s.id === id);
const isDone = (book: Book, ...ids: StepId[]) => ids.map((id) => stepOf(book, id)?.done ?? null);

describe('the list for the start of a month', () => {
  it('goes along with the statements', () => {
    expect(sessionsIn(start, '2027-01').map((s) => [s.is, s.from, s.about])).toEqual([['start', '2027-01-01', '2026-12'], ['worth', '2027-01-21', '2027-01']]);
    // Nothing of December is here, so having nothing left to do yet doesn't count as done.
    expect(tablesBefore(start, '2026-12').map((t) => t.kind)).toEqual(['card', 'account', 'wise']);
    expect(isDone(start, 'statements', 'categories', 'balance', 'rows', 'compare')).toEqual([null, null, null, null, null]);
    expect(isDone(added, 'statements', 'categories', 'balance', 'rows')).toEqual(['tool', null, 'tool', null]);
    expect(stepOf(added, 'categories')!.n).toBe(waiting(added).length);
    expect(isDone(settled, 'categories', 'rows')).toEqual(['tool', null]);
    expect(stepOf(settled, 'rows')!.n).toBe(rows.filter((r) => r.date >= '2026-12-01').length);
    expect(isDone(pasted, 'rows', 'compare')).toEqual(['tool', null]);
  });

  it('is over once a fresh copy has it all, with the same figures', () => {
    const copy = readGoogleCopy(openWorkbook(googleCopy(rows, { to: '2026-12' }).bytes), '2027-01-03');
    const book = mergeGoogle(pasted, copy, 'copy.xlsx', '2027-01-03T09:00:00Z').book;
    expect(stepOf(book, 'compare')!.done).toBe('tool');
    expect(stepOf(book, 'compare', 2)).toMatchObject({ done: null, n: 2 });
  });

  it('sees when rows are missing', () => {
    const [, gone] = added.rows.filter((r) => r.kind === 'wise' && r.date > '2026-12-01');
    const book = { ...added, rows: added.rows.filter((r) => r !== gone) };
    const gaps = gapsSince(book, '2026-12');
    expect(gaps.length).toBeGreaterThan(0);
    expect(stepOf(book, 'balance')).toMatchObject({ done: null, n: gaps.length });
  });

  it('names the bills that were typed for the month before and not for this one', () => {
    const { names } = stepOf(added, 'bills')!;
    expect(names).toEqual(['Power', 'Groceries', 'Fuel', 'Pets']);
    const typed = added.plan.filter((c) => c.detail && typeof added.entered['2026-11']?.[c.key] === 'number');
    expect(stepOf(enter(added, typed.map((c) => ({ when: '2026-12', key: c.key, entry: 5 }))), 'bills')).toMatchObject({ done: 'tool', names: [] });
  });
});

describe('the list for what everything is worth', () => {
  it('names what has no value yet', () => {
    const { names } = stepOf(start, 'values')!;
    expect(names!.length).toBeGreaterThan(1);
    const cells = start.holdings.map((h) => ({ when: '2027-01', key: h.key, entry: 100 }));
    const book = enterWorth(start, cells, '2027-01-21');
    expect(stepOf(book, 'values')).toMatchObject({ done: 'tool', names: [] });
    expect(stepOf(book, 'worth')).toMatchObject({ done: null });
    expect(stepOf(book, 'worth')!.n).toBeGreaterThan(0);
  });
});

describe('ticking', () => {
  it('counts as done, is kept in the master file, and can be taken back', () => {
    const book = readBook(writeBook(tickSteps(start, '2027-01', ['statements', 'plan'], true)));
    expect(isDone(book, 'statements', 'plan', 'look')).toEqual(['you', 'you', null]);
    expect(sessionsIn(book, '2027-02')[0].steps.every((s) => s.done !== 'you')).toBe(true);
    expect(tickSteps(book, '2027-01', ['plan'], true)).toBe(book);
    expect(tickSteps(book, '2027-01', ['statements', 'plan'], false).ticked).toEqual({});
  });

  it('counts what waits from the day that it starts', () => {
    const sessions = sessionsIn(start, '2027-01');
    const [first, second] = sessions.map((s) => s.steps.filter((x) => !x.done).length);
    expect([stepsWaiting(sessions, '2026-12-31'), stepsWaiting(sessions, '2027-01-20'), stepsWaiting(sessions, '2027-01-21')]).toEqual([0, first, first + second]);
  });

  it('has fewer steps for Google while the tool leads, and none once it is on its own', () => {
    const ids = (leads?: 'google' | 'alone') => sessionsIn({ ...start, leads }, '2027-01').flatMap((s) => s.steps.map((x) => x.id)).filter((id) => ['rows', 'totals', 'compare', 'worth', 'compareWorth'].includes(id));
    expect(ids('google')).toEqual(['rows', 'totals', 'compare', 'worth', 'compareWorth']);
    expect(ids()).toEqual(['rows', 'compare', 'worth', 'compareWorth']);
    expect(ids('alone')).toEqual([]);
  });

  it('leaves out Google once there is no sheet', () => {
    const ids = sessionsIn({ ...start, google: undefined }, '2027-01').flatMap((s) => s.steps.map((x) => x.id));
    expect(ids).not.toContain('rows');
    expect(ids).not.toContain('worth');
  });
});
