import { describe, expect, it } from 'vitest';
import type { AssetRow } from '../../../src/model/extras';
import { thingsAtHome } from '../sample/atHome';
import { betterLife, countOn, lastedFor, lifespans, takeLeave, waysToGo, type Lifespan } from './lifespans';

const now = new Date('2026-12-01T00:00:00Z');
const { book, tabOf, listOf, at, type } = await thingsAtHome(now);
const spans = lifespans(listOf(book), now);
const named = (name: string) => spans.find((s) => s.name === name)!;

describe('how long things lasted', () => {
  it('goes by what is gone, the ones that had the most of them first', () => {
    expect(spans.map((s) => [s.name, s.past.length])).toEqual([['Drill', 2], ['Kettle', 2], ['Old dryer', 1], ['Television', 1]]);
    const kettle = named('Kettle');
    expect(kettle.past.map((p) => [p.row, p.status, Number(p.years.toFixed(1))])).toEqual([[17, 'Broken', 5.7], [16, 'Leaked', 5.4]]);
    expect(kettle).toMatchObject({ life: 5, average: expect.closeTo(5.56, 1) });
    expect(kettle.now.map((a) => a.row)).toEqual([6]);
    expect(named('Old dryer').now).toEqual([]);
  });

  it('needs to know when it went', () => {
    const noDay = listOf(type(book, { H17: null }));
    expect(lifespans(noDay, now).find((s) => s.name === 'Kettle')!.past.map((p) => p.row)).toEqual([16]);
    const days = { bought: Date.UTC(2020, 0, 1), ended: NaN };
    // Its age goes on counting, so that says nothing.
    expect(lastedFor({ ...days, years: 6.92 } as AssetRow, now)).toBeNaN();
    expect(lastedFor({ ...days, years: 3 } as AssetRow, now)).toBe(3);
    expect(lastedFor({ ...days, bought: NaN, years: 4 } as AssetRow, now)).toBe(4);
  });

  it('knows a better number to count on, once two of them say so', () => {
    expect([betterLife(named('Drill')), betterLife(named('Kettle')), betterLife(named('Television'))]).toEqual([6, null, null]);
    // One that is there now has lasted longer than that already.
    const drill = named('Drill');
    expect(betterLife({ ...drill, now: [{ ...drill.now[0], age: 7 }] } as Lifespan)).toBeNull();
    const next = countOn(book, tabOf(book), listOf(book), drill, 6);
    expect([at(next, 'E13')!.v, at(next, 'E18')!.v]).toEqual([6, 10]);
  });
});

describe('something that is gone', () => {
  it('has the day and what happened, and counts for how long such things last', () => {
    const next = takeLeave(book, tabOf(book), listOf(book), 12, '1/12/2026', ' Seized up ');
    expect([at(next, 'H12'), at(next, 'I12')!.v]).toEqual([{ v: 46357, s: at(book, 'H15')!.s }, 'Seized up']);
    const its = listOf(next);
    expect([its.inUse.length, its.all.length]).toEqual([10, 17]);
    expect(lifespans(its, now).find((s) => s.name === 'Lawn mower')!.average).toBeCloseTo(13.15, 1);
  });

  it('is gone without a day as well', () => {
    const says = (why: string) => at(takeLeave(book, tabOf(book), listOf(book), 14, '', why), 'I14')!.v;
    expect([says(''), says('Sold to a friend'), says('Left behind')]).toEqual(['Gone', 'Sold to a friend', 'Gone, Left behind']);
    expect(listOf(takeLeave(book, tabOf(book), listOf(book), 14, '', 'Left behind')).inUse.some((a) => a.item === 'Ladder')).toBe(false);
  });

  it('offers the words that the list has, the most used first', () => {
    expect(waysToGo(listOf(type(book, { I18: 'Broken' })))[0]).toBe('Broken');
  });
});
