import { describe, expect, it } from 'vitest';
import type { Things } from '../model/things';
import { ageMarks, whenDue } from './thingWords';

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
