import { describe, expect, it } from 'vitest';
import { whatComes } from './tryWords';

const ages = Array.from({ length: 41 }, (_, i) => 50 + i);
/** This much at 50, and so much less in each year. */
const path = (from: number, less: number) => ({ ages, now: ages.map((_, i) => from - less * i) });

describe('what comes of trying something out', () => {
  it('says how long the money lasts, and what there is at 80', () => {
    expect(whatComes(path(900_000, 10_000), path(900_000, 5_000))).toBe('The money lasts past 90. At 80 there is $750k instead of $600k.');
    expect(whatComes(path(350_000, 10_000), path(900_000, 10_000))).toBe('The money lasts past 90 instead of running out at 86. At 80 there is $600k instead of $50k.');
    expect(whatComes(path(900_000, 10_000), path(350_000, 10_000))).toBe('The money runs out at 86, and in your plan it doesn’t. At 80 there is $50k instead of $600k.');
    expect(whatComes(path(350_000, 10_000), path(205_000, 10_000))).toBe('The money runs out at 71 instead of 86. At 80 there is nothing instead of $50k.');
  });

  it('says nothing about 80 when it is gone by then either way', () => {
    expect(whatComes(path(105_000, 10_000), path(205_000, 10_000))).toBe('The money runs out at 71 instead of 61.');
    expect(whatComes(path(105_000, 10_000), path(105_000, 10_000))).toBe('The money runs out at 61.');
  });

  it('goes by the last age of a plan that ends before 80', () => {
    const [a, b] = [path(900_000, 10_000), path(900_000, 5_000)].map((p) => ({ ages: p.ages.slice(0, 11), now: p.now.slice(0, 11) }));
    expect(whatComes(a, b)).toBe('The money lasts past 60. At 60 there is $850k instead of $800k.');
  });
});
