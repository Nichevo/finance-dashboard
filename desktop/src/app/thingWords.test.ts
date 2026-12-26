import { describe, expect, it } from 'vitest';
import type { Asset, AssetRow } from '../../../src/model/extras';
import type { Things } from '../model/things';
import type { DueJob, Job } from '../model/upkeep';
import { aboutThing, aboutUpkeep, ageMarks, dueWords, inYears, lastedWords, setUpWords, whenDue } from './thingWords';

describe('how old things are', () => {
  it('says how long a thing is over, or still has to go', () => {
    expect([-3.4, -1, -0.4, -0.08, -0.02, 0, 0.01, 0.42, 0.97, 1.4, 6.6].map(whenDue)).toEqual(['3 years over', '1 year over', '5 months over', '1 month over', 'now', 'now', 'now', 'in 5 months', 'in 1 year', 'in 1 year', 'in 7 years']);
  });

  it('marks what is past its life, and what has no age', () => {
    const inUse = [{ row: 4, age: 9, life: 6 }, { row: 5, age: 6, life: 6 }, { row: 6, age: 2, life: 6 }, { row: 7, age: NaN, life: 6 }];
    const marks = ageMarks({ inUse } as Things);
    expect([...marks].map(([row, m]) => [row, m.className, m.title])).toEqual([
      [4, 'over', '3 years past the 6 years that it usually lasts'],
      [5, 'over', 'At the 6 years that it usually lasts'],
      [7, 'unknown', 'It has no purchase date, so this says nothing about its age'],
    ]);
  });
});

describe('one thing', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const row = { row: 4, item: 'Kettle', status: '', bought: Date.UTC(2020, 4, 2), ended: NaN, years: NaN, paid: 89, price: NaN, planned: false, gone: false } as AssetRow;
  const asset = (age: number, life = 5) => ({ age, life }) as Asset;
  const span = { past: [{}, {}] as never[], average: 5.56 };

  it('says how old it is, how long the ones before it lasted, and what a new one costs', () => {
    expect(aboutThing(row, asset(6.58), span as never, now)).toEqual(['Bought on 2 May 2020 for $89.', 'It is 6.6 years old, past the 5 years that the list counts on.', 'The 2 that you had lasted 5.6 years, on average.']);
    expect(aboutThing({ ...row, price: 120 }, asset(0.4), undefined, now).slice(1)).toEqual(['It is 5 months old, and the list counts on 5 years.', 'A new one costs about $120.']);
    expect(aboutThing({ ...row, bought: NaN, paid: NaN }, asset(NaN), undefined, now)).toEqual(['Nothing says how old it is.', 'It has no price.']);
  });

  it('says when it went, and what you mean to buy', () => {
    expect(aboutThing({ ...row, gone: true, ended: Date.UTC(2025, 4, 2), status: 'Broken.' }, undefined, undefined, now)[1]).toBe('Gone since 2 May 2025, after 5 years: Broken.');
    expect(aboutThing({ ...row, gone: true, status: 'Gone' }, undefined, undefined, now)[1]).toBe('Gone.');
    expect(aboutThing({ ...row, planned: true, bought: NaN }, undefined, undefined, now)).toEqual(['You mean to buy it, for about $89.']);
  });

  it('says what was done for it, and what is due', () => {
    const jobs = [{ day: Date.UTC(2026, 5, 20), cost: 48 }, { day: NaN, cost: NaN }] as Job[];
    const due = [{ job: { what: 'Service' }, years: -0.6 }, { job: { what: '' }, years: 0.5 }] as DueJob[];
    expect(aboutUpkeep(jobs, due)).toEqual(['Upkeep so far: 2 jobs for $48, the last on 20 June 2026.', 'Service: 7 months late.', 'Upkeep: due in 6 months.']);
    expect([aboutUpkeep([], []), aboutUpkeep(jobs.slice(1), [])]).toEqual([[], ['Upkeep so far: 1 job.']]);
    // What was never done isn't a job so far.
    const never = { what: 'Clean', day: NaN, cost: 90, every: 1 } as Job;
    expect(aboutUpkeep([never], [{ job: never, years: 0 } as DueJob])).toEqual(['Clean: due now.']);
    expect([0.01, -2.1, 1.9].map(dueWords)).toEqual(['due now', '2 years late', 'due in 2 years']);
  });

  it('says what something usually needs, and when that was done last', () => {
    const its = { thing: {} as Asset, what: 'Service', every: 1 };
    expect(setUpWords(its)).toBe('Service, about every year');
    expect(setUpWords({ ...its, every: 2, last: { day: Date.UTC(2020, 10, 12) } as Job })).toBe('Service, about every 2 years. Last done on 12 November 2020');
    expect(setUpWords({ ...its, last: { day: NaN } as Job })).toBe('Service, about every year. The last time has no date');
  });

  it('writes years the way that people say them', () => {
    expect([0.02, 0.5, 0.96, 1, 5.56, 12].map(inYears)).toEqual(['1 month', '6 months', '1 year', '1 year', '5.6 years', '12 years']);
    expect(lastedWords({ past: [{}] as never[], average: 3 }, 'that you had')).toBe('The one that you had lasted 3 years.');
  });
});
