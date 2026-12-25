import { beforeAll, describe, expect, it } from 'vitest';
import { buildLedger } from '../../../src/data/ledger';
import { sheetDataOf } from '../../../src/data/toolCopy';
import { KEPT_PLAN, onTrack, readKept } from '../../../src/model/onTrack';
import { planOf } from '../../../src/model/planOf';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { copyForApp, onTrackIn, planTabIn, readForApp, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { planIn } from './graphs';
import { enterWorth } from './holdingEdit';
import { awayIn, changesIn, forgetReset, inBar, inputsIn, type PlanInput, planNow, type PlanReset, putAway, putInBar, resetPlan } from './resets';
import { resetsTab } from './resetsCopy';
import { spreadsheetOf } from './spreadsheet';
import { calcOf, sheetTime } from './tabCalc';
import { usedBy } from './tabList';
import { enterCells } from './tabEdit';
import type { Tab } from './tabs';
import { openWorkbook } from './xlsx';

const NOW = new Date(TODAY);
const copy = () => readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY);
let book: Book;
let part: AppPart;
let first: PlanReset;

const typed = (b: Book, row: number, v: number) => enterCells(b, 'Stop early', [{ row, col: 2, to: { v } }]);

beforeAll(async () => {
  const wb = openWorkbook(appSheet(fakeRows()).bytes);
  book = mergeGoogle(emptyBook(), readGoogleCopy(wb, TODAY), 'copy.xlsx', TODAY).book;
  part = (await readForApp(null, wb, { file: 'copy.xlsx', at: TODAY }))!;
  first = planNow(book, part, NOW, '2026-12-01')!;
});

describe('resetting the plan', () => {
  it('keeps the plan as it is on that day', () => {
    expect(planTabIn(book, part)).toBe('Stop early');
    expect([first.tab, first.on, first.from.year, first.from.month]).toEqual(['Stop early', '2026-12-01', 2026, 11]);
    expect(first.from.worth).toBeCloseTo(onTrackIn(book, part, NOW)!.actual, 6);
    expect(first.path[0][0]).toBe(45);
    expect(first.path).toHaveLength(46);
    // At the end of this year, there is what the plan starts the next one with.
    expect(first.years[0]).toMatchObject({ year: 2026, age: 45 });
    expect(first.years[0].worth).toBeCloseTo(first.path[1][1], -1);
    expect(first.inputs.map((i) => `${i.cell} ${i.name}: ${i.says}`)).toEqual(['B3 Age now: 45', 'B4 Return a year: 5%', 'B7 Put in a year: 12000', 'B8 Stop at age: 59', 'B11 Year at 45: 2026']);
  });

  it('is what “On track?” goes by from there on, here and in the app', () => {
    const kept = resetPlan(book, first, '  The loan is paid off ');
    expect(kept.resets).toEqual([{ ...first, why: 'The loan is paid off' }]);
    const track = onTrackIn(kept, part, NOW)!;
    expect([track.kept, track.from, Math.round(track.gap)]).toEqual(['2026-12-01', 11, 0]);
    // A plan that changes, or another value, doesn't move what was kept.
    const h = book.holdings.find((x) => x.name === 'US shares')!;
    const later = enterWorth(typed(kept, 4, 0.09), [{ when: '2026-11', key: h.key, entry: 50_000 }], TODAY);
    const after = onTrackIn(later, part, NOW)!;
    expect(after.expected).toBeCloseTo(track.expected, 6);
    expect(after.gap).toBeGreaterThan(30_000);

    const { sheet } = copyForApp(later, part, TODAY);
    const data = sheetDataOf({ app: 'Finance Tool', version: 1, made: TODAY, from: {}, sheet });
    const ledger = buildLedger(data);
    const inApp = onTrack(ledger, planOf(ledger, NOW)!, readKept(data.datasets[KEPT_PLAN]))!;
    expect(inApp.gap).toBeCloseTo(after.gap, 1);
    expect([inApp.kept, inApp.points.slice(0, 11).every((p) => p.plan === null)]).toEqual(['2026-12-01', true]);
    expect(copyForApp(book, part, TODAY).sheet.datasets[KEPT_PLAN]).toBeUndefined();
  });

  it('keeps the ones before it, and one for each day', () => {
    const second = planNow(typed(book, 8, 58), part, NOW, '2027-03-01')!;
    const both = resetPlan(resetPlan(book, first, ''), second, 'Less work');
    expect(both.resets.map((r) => [r.on, r.why])).toEqual([['2026-12-01', undefined], ['2027-03-01', 'Less work']]);
    expect(resetPlan(both, second, '').resets.map((r) => r.why)).toEqual([undefined, undefined]);
    expect(forgetReset(both, '2027-03-01').resets).toEqual([first]);
    expect(readBook(writeBook(both)).resets).toEqual(both.resets);
    // A fresh copy of the sheet says nothing about them.
    expect(mergeGoogle(both, copy(), 'again.xlsx', TODAY).book.resets).toEqual(both.resets);

    const grid = openWorkbook(spreadsheetOf(both, 'v1', TODAY)).sheet('Kept plans')!;
    expect([grid.text(1, 3), grid.value(4, 1), grid.value(4, 2)]).toEqual(['Less work', 45, first.path[0][1]]);
    expect(resetsTab([])).toBeNull();
  });

  it('is nothing without a plan, or without what there is now', () => {
    expect(planNow({ ...book, tabs: [] }, part, NOW, '2026-12-01')).toBeNull();
    expect(planNow({ ...book, holdings: [], worth: {}, expect: {} }, { ...part, sheet: { ...part.sheet, columns: {}, found: {} } }, NOW, '2026-12-01')).toBeNull();
  });
});

describe('what was typed in differently', () => {
  it('is found by its place, and by its name when it moved', () => {
    const now = planNow(typed(typed(book, 8, 58), 4, 0.045), part, NOW, '2027-01-01')!;
    expect(changesIn(first.inputs, now.inputs)).toEqual([
      { name: 'Return a year', cell: 'B4', was: '5%', now: '4.5%' },
      { name: 'Stop at age', cell: 'B8', was: '59', now: '58' },
    ]);
    expect([first.rules === now.rules, first.rules === planNow(enterCells(book, 'Stop early', [{ row: 30, col: 4, to: { v: 5 } }]), part, NOW, '2027-01-01')!.rules]).toEqual([true, false]);
    const moved = first.inputs.map((i): PlanInput => ({ ...i, cell: i.cell.replace(/\d+/, (n) => String(Number(n) + 1)) }));
    expect(changesIn(first.inputs, moved)).toEqual([]);
    expect(changesIn(first.inputs, first.inputs.slice(1))).toEqual([{ name: 'Age now', cell: 'B3', was: '45', now: '' }]);
    // The words around it can change, with the same thing typed in.
    const reworded = first.inputs.map((i): PlanInput => (i.cell === 'B8' ? { ...i, name: 'Last day at work' } : i));
    expect(changesIn(first.inputs, reworded)).toEqual([]);
    expect(changesIn([], first.inputs.slice(0, 1))).toEqual([{ name: 'Age now', cell: 'B3', was: '', now: '45' }]);
  });

  it('has a name for every cell that the formulas go by', () => {
    const cells = [
      [null, 'Rates:', null, 'Include'],
      ['Return', 0.05, 0.06, 'Y'],
      ['A note', 7, null, null, 0.02],
      ['Age', 'Year', 'Savings', 'Spent', 'Travel  money:'],
      [45, 2026, '=B2+C2+E3+E5+E6', '=IF(D2="Y",1,0)', 100],
      ['=A5+1', 2027, '=C5+E6', null, 200],
    ].map((line) => line.map((v) => (v === null ? undefined : typeof v === 'string' && v.startsWith('=') ? { f: v.slice(1) } : { v })));
    const tab: Tab = { name: 'Plan', cells, looks: [{}], widths: {}, hidden: { rows: [], cols: [] }, frozen: { rows: 0, cols: 0 } };
    const calc = calcOf({ ...emptyBook(), tabs: [tab] }, sheetTime(NOW));
    const ageAt = (row: number) => (row === 5 ? (calc.value('Plan', row, 1) as number) : null);
    expect(inputsIn(tab, planIn(tab)!, ageAt).map((i) => [i.cell, i.name])).toEqual([
      ['B2', 'Return'], ['C2', 'Return'], ['D2', 'Include'], ['E3', 'Travel money'], ['A5', 'Age'], ['E5', 'Travel money at 45'], ['E6', 'Travel money in row 6'],
    ]);
  });
});

describe('tabs with a button of their own', () => {
  const labels = (b: Book, p: AppPart | null = part) => inBar(b, p).map((x) => x.label);

  it('are the plan that the app goes by, and what you bought for your home', () => {
    expect(inBar(book, part)).toEqual([{ tab: 'Stop early', label: 'FIRE' }, { tab: 'Things at home', label: 'Things at home' }]);
    expect(labels(book, null)).toEqual([]);
  });

  it('are also the ones that you put there, and not the ones that you took out', () => {
    const own = putInBar(putInBar(book, 'Loan faster', true), 'Stop early', false);
    expect(labels(own)).toEqual(['Things at home', 'Loan faster']);
    expect(labels(readBook(writeBook(own)))).toEqual(labels(own));
    expect(labels(mergeGoogle(own, copy(), 'again.xlsx', TODAY).book)).toEqual(labels(own));
    expect(labels(putAway(own, 'Things at home', true))).toEqual(['Loan faster']);
  });
});

describe('tabs that are put away', () => {
  it('are the older plans, and those that you choose', () => {
    // Another tab in the sheet has something by age as well, but the app goes by the first.
    expect([...awayIn(book, part)]).toEqual(['Later']);
    const own = putAway(putAway(book, 'Later', false), 'Rates now', true);
    expect([...awayIn(own, part)]).toEqual(['Rates now']);
    expect([...awayIn(mergeGoogle(own, copy(), 'again.xlsx', TODAY).book, part)]).toEqual(['Rates now']);
    expect(readBook(writeBook(own)).away).toEqual({ Later: false, 'Rates now': true });
  });

  it('stay in the list when nothing says which plan counts', () => {
    expect(awayIn(book, null).size).toBe(0);
    expect(awayIn({ ...book, tabs: book.tabs.filter((t) => t.name !== 'Stop early') }, part).size).toBe(0);
  });

  it('are still there for the formulas that look at them', () => {
    expect(usedBy(book, 'Loan faster')).toEqual(['Stop early']);
    expect(usedBy(book, 'Later')).toEqual([]);
    const away = putAway(book, 'Loan faster', true);
    expect(calcOf(away, sheetTime(NOW)).value('Stop early', 6, 2)).toBe(calcOf(book, sheetTime(NOW)).value('Stop early', 6, 2));
  });

  it('are hidden in the spreadsheet copy', () => {
    const bytes = spreadsheetOf(book, 'v1', TODAY, null, awayIn(book, part));
    const wb = openWorkbook(bytes);
    expect(wb.sheet('Later')!.value(2, 1)).toBe(50);
    expect([...wb.sheet('About this copy')!.cells()].some(([, , c]) => String(c.v).includes('choose Unhide'))).toBe(true);
    const plain = openWorkbook(spreadsheetOf(book, 'v1', TODAY));
    expect([...plain.sheet('About this copy')!.cells()].some(([, , c]) => String(c.v).includes('choose Unhide'))).toBe(false);
  });
});
