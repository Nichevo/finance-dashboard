import { describe, expect, it } from 'vitest';
import { addMonths, monthRange } from './dates';
import { earned, rateOf, yearlyRate, yearsBetween, type Flow } from './returns';

const day = (month: string) => `${month}-21`;
/** What it comes to when all of this earns the same rate. */
const grown = (rate: number, flows: Flow[], to: string) => flows.reduce((n, x) => n + x.amount * (1 + rate) ** yearsBetween(x.date, to), 0);
const monthly = (from: string, to: string, amount: number): Flow[] => monthRange(from, to).map((m) => ({ date: day(m), amount }));

describe('the yearly rate', () => {
  it('is the interest rate at which a savings account would have come to the same', () => {
    const flows = monthly('2024-01', '2026-11', 250);
    for (const rate of [0.062, 0.31, -0.18, 0.0004]) {
      const worth = grown(rate, [{ date: '2023-12-21', amount: 8000 }, ...flows], '2026-12-21');
      expect(yearlyRate({ date: '2023-12-21', worth: 8000 }, flows, { date: '2026-12-21', worth })).toBeCloseTo(rate, 8);
    }
  });

  it('counts money that came out as well, and when that was', () => {
    const start = { date: '2025-12-21', worth: 10000 };
    const taken = [{ date: '2026-06-21', amount: -4000 }];
    expect(yearlyRate(start, taken, { date: '2026-12-21', worth: 6000 })).toBe(0);
    expect(yearlyRate(start, taken, { date: '2026-12-21', worth: 6500 })).toBeCloseTo(0.0626, 3);
    // Taken out early, the same gain was made with less money.
    expect(yearlyRate(start, [{ date: '2026-01-21', amount: -4000 }], { date: '2026-12-21', worth: 6500 })).toBeCloseTo(0.0788, 3);
  });

  it('says what a loan costs, where every amount is negative or pays it off', () => {
    const interest = 0.06 / 12;
    let owed = -200000;
    const paid = monthly('2026-01', '2026-12', 1500);
    for (const _ of paid) owed = owed * (1 + interest) + 1500;
    expect(yearlyRate({ date: '2025-12-21', worth: -200000 }, paid, { date: '2026-12-21', worth: owed })).toBeCloseTo((1 + interest) ** 12 - 1, 3);
  });

  it('is unknown when there was nothing, or when nothing fits', () => {
    expect(yearlyRate({ date: '2026-01-21', worth: 0 }, [], { date: '2026-12-21', worth: 0 })).toBeUndefined();
    expect(yearlyRate({ date: '2026-12-21', worth: 500 }, [], { date: '2026-12-21', worth: 500 })).toBeUndefined();
    expect(yearlyRate({ date: '2026-01-21', worth: 500 }, [], { date: '2026-12-21', worth: -20 })).toBeUndefined();
  });
});

describe('what was earned', () => {
  it('is a rate a year from one 21st to the same one later, also when that is a day short', () => {
    expect(earned({ date: '2025-12-21', worth: 100 }, [], { date: '2026-12-21', worth: 107 })).toEqual({ rate: expect.closeTo(0.07, 3), isYearly: true, since: '2025-12-21' });
    expect(earned({ date: '2027-02-28', worth: 100 }, [], { date: '2028-02-27', worth: 107 })!.isYearly).toBe(true);
  });

  it('is only what it grew when it took less than a year', () => {
    expect(earned({ date: '2026-12-14', worth: 100 }, [], { date: '2026-12-21', worth: 102 })).toEqual({ rate: expect.closeTo(0.02, 6), isYearly: false, since: '2026-12-14' });
  });

  it('goes by how long the money was in, so that a small first payment makes no difference', () => {
    const [from, to] = [{ date: '2026-02-21', worth: 0 }, { date: '2026-12-21', worth: 10201 }];
    const most = { date: '2026-10-21', amount: 10000 };
    const its = earned(from, [{ date: '2026-03-21', amount: 1 }, most], to)!;
    expect(its.since).toBe('2026-03-21');
    expect(its.rate).toBeCloseTo(0.02, 3);
    expect(earned(from, [most], to)!.rate).toBeCloseTo(its.rate, 3);
  });

  it('says so when hardly anything was in it for most of the time', () => {
    const [from, to] = [{ date: '2025-12-21', worth: 100 }, { date: '2026-12-21', worth: 16 }];
    const out = (amount: number) => [{ date: '2026-01-21', amount }];
    // It made 16 while there was 100 in it, and then all of that came out.
    const its = earned(from, out(-100), to)!;
    expect([its.isThin, its.rate > 1, rateOf(its)]).toEqual([true, true, undefined]);
    // An ordinary return is one, however little was left, and so is a high one on money that stayed.
    expect(rateOf(earned(from, out(-85), to))).toBeLessThan(0.1);
    expect(rateOf(earned(from, [], { ...to, worth: 190 }))).toBeCloseTo(0.9, 2);
  });

  it('starts with the first money there was', () => {
    expect(earned({ date: '2024-12-21', worth: 0 }, monthly('2025-06', '2026-11', 100), { date: day('2026-12'), worth: 1850 })!.since).toBe('2025-06-21');
    expect(earned({ date: day('2026-01'), worth: 0 }, [], { date: day(addMonths('2026-01', 6)), worth: 0 })).toBeUndefined();
  });
});
