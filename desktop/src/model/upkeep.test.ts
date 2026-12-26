import { describe, expect, it } from 'vitest';
import { thingsAtHome } from '../sample/atHome';
import { THINGS_AT_HOME } from '../sample/whatIfs';
import type { Book } from './book';
import { removeColumns } from './tabRows';
import { addThing } from './things';
import { addJob, dueJobs, isDone, isLast, jobsFor, toSetUp, upkeepAYear, upkeepByYear, upkeepIn, type NewJob } from './upkeep';

const now = new Date('2026-12-01T00:00:00Z');
const { book, tabOf, calc, listOf, at, type } = await thingsAtHome(now);
const upkeepOf = (b: Book) => upkeepIn(tabOf(b), calc(b), listOf(b));
const dueIn = (b: Book) => dueJobs(upkeepOf(b)!, listOf(b), now);
const said = (b: Book) => dueIn(b).map(({ thing, job, years }) => [thing.item, job.what, Number(years.toFixed(1)), job.cost]);
const job: NewJob = { what: 'Service', day: '30/11/2026', cost: '195', by: '', every: '2' };
const HEAT_PUMP = 11;

describe('what was done for the things at home', () => {
  it('is read from the table beside the list', () => {
    const its = upkeepOf(book)!;
    expect(its).toMatchObject({ head: 3, first: 11, last: 16, columns: { item: 11, what: 12, day: 13, cost: 14, by: 15, every: 16 } });
    expect(its.jobs).toHaveLength(6);
    expect(its.jobs[1]).toMatchObject({ row: 5, item: 'Fridge', thing: { row: 4 }, what: 'New door seal', cost: 140, by: 'Fix-It Fred', every: NaN });
    expect(jobsFor(its, HEAT_PUMP).map((j) => [j.row, j.what])).toEqual([[9, 'New filters'], [6, 'Service'], [4, 'Service']]);
  });

  it('is for the one that was there on that day', () => {
    const old = upkeepOf(type(book, { K5: 'Kettle', M5: 42000, K6: 'kettle ', M6: 46000, K7: 'Boat' }))!;
    expect(old.jobs.slice(1, 4).map((j) => j.thing?.row)).toEqual([17, 6, undefined]);
  });

  it('goes by the numbers of the things when both tables have them, whatever the headings are', () => {
    const numbered = type(book, { J3: 'ID', J4: 7, J5: 8, K3: 'Thing ID', L3: 'Name', M3: 'Day', N3: 'Price', O3: 'Shop', P3: 'Notes' });
    expect(upkeepOf(numbered)).toMatchObject({ columns: { id: 11, item: 12, day: 13, cost: 14, by: 15, what: 16 } });
    // The list has to call that column the same.
    const same = type(numbered, { J3: 'Thing ID', K4: 8, L4: 'Something else', K5: 7 });
    expect(upkeepOf(same)!.jobs.slice(0, 2).map((j) => j.thing?.row)).toEqual([5, 4]);
    const { book: next, row } = addJob(same, tabOf(same), listOf(same), upkeepOf(same), listOf(same).all[1], { ...job, every: '' });
    expect([at(next, `K${row}`)!.v, at(next, `L${row}`)!.v, at(next, `Q${row}`), at(next, 'Q3')]).toEqual([8, 'Dishwasher', undefined, undefined]);
  });
});

describe('what is due again', () => {
  it('counts from the last time, the first due on top', () => {
    expect(said(book)).toEqual([['Heat pump', 'Service', -0.6, 180], ['Lawn mower', 'Oil and blades', -0.1, 95], ['Heat pump', 'New filters', 0.6, 48]]);
  });

  it('knows how often and for how much from the time before', () => {
    const later = type(book, { K10: 'Heat pump', L10: 'service', M10: 46300 });
    expect(said(later).find(([, what]) => what === 'service')).toEqual(['Heat pump', 'service', 1.8, 180]);
  });

  it('counts from the day that a thing was bought when the job was never done, and stops when the thing is gone', () => {
    const never = type(book, { K10: 'Dryer', L10: 'Duct cleaned', N10: 120, P10: 5 });
    expect(said(never).find(([item]) => item === 'Dryer')).toEqual(['Dryer', 'Duct cleaned', 0.5, 120]);
    expect(said(type(book, { H11: 46300 })).map(([item]) => item)).toEqual(['Lawn mower']);
  });

  it('is due now at the most when nobody knows when it was done', () => {
    // The lawn mower was bought in 2013.
    const never = type(book, { K7: null, L7: null, M7: null, N7: null, O7: null, P7: null, K10: 'Lawn mower', L10: 'Service', P10: 1 });
    expect(said(never).find(([item]) => item === 'Lawn mower')).toEqual(['Lawn mower', 'Service', 0, NaN]);
    expect(upkeepAYear(dueIn(never))).toBeCloseTo(180 / 2 + 48, 6);
    const its = upkeepOf(never)!.jobs.find((j) => j.row === 10)!;
    expect([isDone(its), upkeepOf(never)!.jobs.filter(isDone)]).toEqual([false, expect.objectContaining({ length: 5 })]);
  });

  it('adds up for a year, and for each year ahead with prices rising', () => {
    const due = dueIn(book);
    expect(upkeepAYear(due)).toBeCloseTo(180 / 2 + 95 + 48, 6);
    const by = upkeepByYear(due, [2026, 2027, 2028], now);
    // What is late counts now, and from there on it comes back.
    expect(by.get(2026)).toEqual({ cost: 275, names: ['Heat pump (Service)', 'Lawn mower (Oil and blades)'] });
    expect(by.get(2027)!.names).toEqual(['Lawn mower (Oil and blades)', 'Heat pump (New filters)']);
    expect(by.get(2027)!.cost).toBeCloseTo(95 * 1.025 + 48 * 1.025 ** 0.55, 1);
    expect(by.get(2028)!.names).toHaveLength(3);
  });
});

describe('what usually needs doing', () => {
  const setUp = (b: Book) => toSetUp(upkeepOf(b), dueIn(b), listOf(b)).map(({ thing, what, every, last }) => [thing.item, thing.row, what, every, last?.row]);

  it('names what usually needs something, unless a job says when', () => {
    expect(setUp(book)).toEqual([]);
    expect(setUp(type(book, { B9: 'Carpet', B13: 'E-bike', B14: 'Smoke alarms' }))).toEqual([['E-bike', 13, 'Service', 1, undefined], ['Smoke alarms', 14, 'Test, or a new battery', 1, undefined]]);
    // The one in row 20 is gone.
    expect(setUp(type(book, { B13: 'Gas heater', B20: 'Car' }))).toEqual([['Gas heater', 13, 'Service', 2, undefined]]);
  });

  it('starts with the last time when there was one, and puts how often beside it', () => {
    // Nothing says how often the heat pump needs it.
    const bare = type(book, { P4: null, P6: null, P9: null });
    expect(setUp(bare)).toEqual([['Heat pump', HEAT_PUMP, 'Service', 1, 6]]);
    const [its] = toSetUp(upkeepOf(bare), dueIn(bare), listOf(bare));
    const { book: next, row } = addJob(bare, tabOf(bare), listOf(bare), upkeepOf(bare), listOf(bare).all[HEAT_PUMP - 4], { what: 'Service', day: '12/04/2024', cost: '180', by: 'Warm Air Co', every: '2' }, its.last);
    expect(row).toBe(6);
    expect(['K6', 'L6', 'M6', 'N6', 'O6', 'P6'].map((c) => at(next, c)!.v)).toEqual(['Heat pump', 'Service', 45394, 180, 'Warm Air Co', 2]);
    expect(said(next)[0]).toEqual(['Heat pump', 'Service', -0.6, 180]);
    expect(at(next, 'K10')).toBeUndefined();
  });

  it('knows that one without a day further down came later, and gives it its day', () => {
    // The service in row 6 has a day, and somebody forgot it for the next one.
    const open = type(book, { P4: null, P6: null, P9: null, K10: 'Heat pump', L10: 'Service', N10: 195 });
    const [its] = toSetUp(upkeepOf(open), dueIn(open), listOf(open));
    expect([its.last!.row, isDone(its.last!), its.last!.day]).toEqual([10, true, NaN]);
    expect([isLast(its.last, ''), isLast(its.last, '12/04/2026'), isLast(undefined, '12/04/2026')]).toEqual([false, true, false]);
    const { book: next, row } = addJob(open, tabOf(open), listOf(open), upkeepOf(open), listOf(open).all[HEAT_PUMP - 4], { what: 'Service', day: '12/04/2026', cost: '195', by: '', every: '2' }, its.last);
    expect(row).toBe(10);
    expect(said(next).at(-1)).toEqual(['Heat pump', 'Service', 1.4, 195]);
    const before = upkeepOf(book)!.jobs.find((j) => j.row === 6);
    expect([isLast(before, '12/04/2024'), isLast(before, '13/04/2024'), isLast(before, 'soon')]).toEqual([true, false, false]);
  });

  it('works without any upkeep written down', () => {
    const none = type(book, { K3: null, B13: 'Car' });
    expect(upkeepOf(none)).toBeNull();
    expect(toSetUp(null, [], listOf(none)).map((s) => s.thing.item)).toEqual(['Car', 'Heat pump', 'Lawn mower']);
  });
});

describe('writing down a job', () => {
  it('puts it in the first free row, and looks like the others', () => {
    const { book: next, row } = addJob(book, tabOf(book), listOf(book), upkeepOf(book), listOf(book).all[HEAT_PUMP - 4], { ...job, by: 'Warm Air Co' });
    expect(row).toBe(10);
    expect(['K10', 'L10', 'M10', 'N10', 'O10', 'P10'].map((c) => at(next, c)!.v)).toEqual(['Heat pump', 'Service', 46356, 195, 'Warm Air Co', 2]);
    expect(['M', 'N'].map((c) => at(next, `${c}10`)!.s)).toEqual(['M', 'N'].map((c) => at(next, `${c}9`)!.s));
    expect(said(next).map(([, what, years]) => [what, years])).toEqual([['Oil and blades', -0.1], ['New filters', 0.6], ['Service', 2]]);
    expect(listOf(next).columns).toEqual(listOf(book).columns);
  });

  it('gives a table without how often a column for that', () => {
    const { book: short } = removeColumns(book, THINGS_AT_HOME, 16, 1);
    expect(dueIn(short)).toEqual([]);
    const { book: next } = addJob(short, tabOf(short), listOf(short), upkeepOf(short), listOf(short).all[0], job);
    expect([at(next, 'P3')!.v, at(next, 'P10')!.v, said(next).length]).toEqual(['Again after (years)', 2, 1]);
  });

  it('makes a table when there is none, with a free column before it', () => {
    const { book: bare } = removeColumns(book, THINGS_AT_HOME, 10, 7);
    expect(upkeepOf(bare)).toBeNull();
    const { book: next, row } = addJob(bare, tabOf(bare), listOf(bare), null, listOf(bare).all[0], job);
    expect([row, at(next, 'K2')!.v, at(next, 'K3')!.v, at(next, 'K3')!.s]).toEqual([4, 'Upkeep', 'Item', at(next, 'B3')!.s]);
    expect(upkeepOf(next)!.jobs).toMatchObject([{ item: 'Fridge', what: 'Service', cost: 195, every: 2 }]);
    expect(listOf(next).columns).toEqual(listOf(book).columns);
  });

  it('stays when a thing beside it moves from what to buy to the list', () => {
    const beside = type(book, { K26: 'Fridge', L26: 'New bulb', M26: 46300, N26: 12 });
    const its = listOf(beside);
    const { book: next } = addThing(beside, tabOf(beside), its, { 1: 'Lounge', 2: 'Bookcase', 4: '399', 5: '20' }, its.planned[1]);
    expect(listOf(next).planned.map((p) => p.item)).toEqual(['Toaster', 'Workbench']);
    expect(upkeepOf(next)!.jobs.at(-1)).toMatchObject({ item: 'Fridge', what: 'New bulb', cost: 12 });
  });
});
