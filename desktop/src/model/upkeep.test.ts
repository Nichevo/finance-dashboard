import { describe, expect, it } from 'vitest';
import { thingsAtHome } from '../sample/atHome';
import { THINGS_AT_HOME } from '../sample/whatIfs';
import type { Book } from './book';
import { removeColumns } from './tabRows';
import { addThing } from './things';
import { addJob, dueJobs, jobsFor, upkeepAYear, upkeepByYear, upkeepIn, withoutNext, type NewJob } from './upkeep';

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
    expect(withoutNext(upkeepOf(book)!, dueIn(book), listOf(book)).map((a) => a.item).sort()).toEqual(['Dishwasher', 'Fridge']);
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
