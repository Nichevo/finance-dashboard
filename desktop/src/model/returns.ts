/** What money earned, as the interest rate a year at which a savings account would have come to the same. */
import { toSerial } from './dates';

export interface Worth {
  /** ISO date. */
  date: string;
  worth: number;
}

/** Money that went in on a day. What came out is negative. */
export interface Flow {
  date: string;
  amount: number;
}

export const yearsBetween = (from: string, to: string) => (toSerial(to) - toSerial(from)) / 365.25;

/**
 * The yearly rate at which what was there at first, and everything that went in or came out since, comes to what it is
 * worth at the end. 0.05 is 5% a year. Undefined when no rate fits.
 */
export function yearlyRate(from: Worth, flows: Flow[], to: Worth): number | undefined {
  const parts = [{ date: from.date, amount: from.worth }, ...flows].map((p) => ({ amount: p.amount, years: yearsBetween(p.date, to.date) }));
  if (!parts.some((p) => p.amount && p.years > 0)) return undefined;
  /** By how much it would come to more than it is worth, when each year makes it this many times as much. */
  const off = (times: number) => parts.reduce((n, p) => n + p.amount * times ** p.years, -to.worth);
  const nothing = off(1);
  if (Math.abs(nothing) < 0.005) return 0;
  // The rate closest to nothing at all, on either side of it.
  for (let [low, high] = [1, 1]; high < 1000; ) {
    const [lower, higher] = [low / 1.02, high * 1.02];
    if (off(higher) < 0 !== nothing < 0) return between(off, high, higher) - 1;
    if (off(lower) < 0 !== nothing < 0) return between(off, lower, low) - 1;
    [low, high] = [lower, higher];
  }
  return undefined;
}

/** What was earned over some time. */
export interface Earned {
  /** A yearly rate, or what it grew altogether when it took less than a year. */
  rate: number;
  isYearly: boolean;
  /** The day that it started with something in it. */
  since: string;
  /** Set when hardly anything was in it for most of that time. The rate can then be anything, and says little. */
  isThin?: true;
}

/** Less than this part of the most that was ever in it is hardly anything. Only a rate that is far from nothing suffers from that. */
const THIN = 1 / 3;
const FAR = 0.5;

/**
 * As a rate a year, unless it took less than that: 2% in a week isn't 180% a year. Then it is how much the money grew
 * in the time that it was in, on average. Undefined when there was nothing to earn with, or when no rate fits.
 */
export function earned(from: Worth, flows: Flow[], to: Worth): Earned | undefined {
  const yearly = yearlyRate(from, flows, to);
  if (yearly === undefined) return undefined;
  const parts = [{ date: from.date, amount: from.worth }, ...flows].filter((p) => p.amount).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const [{ date: since, amount: first }] = parts;
  const sum = (some: Flow[], of: (p: Flow) => number) => some.reduce((n, p) => n + of(p), 0);
  const time = (p: Flow) => p.amount * yearsBetween(p.date, to.date);
  const years = yearsBetween(since, to.date);
  // From the 21st to the 21st a year later can be a day short of a year.
  const isYearly = years > 0.99;
  const put = parts.filter((p) => p.amount * first > 0);
  const rate = isYearly ? yearly : (1 + yearly) ** (sum(put, time) / sum(put, (p) => p.amount)) - 1;
  const most = Math.max(to.worth, ...parts.map((_, i) => sum(parts.slice(0, i + 1), (p) => p.amount)));
  const isThin = Math.abs(rate) > FAR && sum(parts, time) / years < most * THIN;
  return { rate, since, isYearly, ...(isThin ? { isThin } : {}) };
}

/** The rate, unless it says little. */
export const rateOf = (its: Earned | undefined) => (its?.isThin ? undefined : its?.rate);

/** Where a function that is nearly straight goes through 0, which it does between these two. */
function between(of: (x: number) => number, low: number, high: number): number {
  let [a, b] = [of(low), of(high)];
  let x = low;
  for (let i = 0; i < 50 && a !== b; i++) {
    const next = low - (a * (high - low)) / (b - a);
    const n = of(next);
    if (Math.abs(next - x) < 1e-10) return next;
    x = next;
    if (n < 0 === a < 0) [low, a] = [next, n];
    else [high, b] = [next, n];
  }
  return x;
}
