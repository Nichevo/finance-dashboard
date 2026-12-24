/**
 * What each holding is worth in every month: what was typed in for it, or else what it comes to by going on from the
 * month before. `figure` gives what the plan pays in, so that a forecast can look at a holding and the other way round.
 */
import type { Book, PlanColumn } from './book';
import { addMonths, monthRange } from './dates';
import type { Entry } from './entry';
import type { Holding } from './holdings';
import { catKey } from './text';
import { worthOf, type RateOf } from './worthEntry';

export const isHolding = (key: string) => key.startsWith('$ ');

/** What a month comes to when no value is typed in for it. */
export interface Step {
  before: number;
  growth: number;
  added: number;
}

export const isCounted = (h: Holding) => h.is === 'investment' || h.is === 'loan' || h.is === 'account';
/** Whether its months ahead can be worked out from the month before them. What is counted stays as it is without a rule. */
const goesOn = (h: Holding) => isCounted(h) || (h.is === 'apart' && (h.rate !== undefined || !!h.paid?.length || h.plus !== undefined));

/** What a plan's figure means for a holding: money that comes in from it is money that goes out of the holding. */
export const signOf = (c: PlanColumn | undefined) => (c && !c.holds && c.income ? -1 : 1);

export interface Values {
  /** From the first month with a value to the last one of the plan. */
  months: string[];
  /** The last month with values that were typed in. The ones after it have forecasts. */
  last: string;
  /** What the exchange rate with this name was in a month, or else the last one before it. */
  rateIn(month: string): RateOf;
  typed(month: string, key: string): number | undefined;
  at(month: string, key: string): number | undefined;
  /** The month that the money for a month's value is planned in. */
  paidIn(h: Holding, month: string): string;
  /** What some of the plan's columns pay in together. */
  sumOf(keys: string[], month: string): number;
  /** What goes in, as the forecasts have it. */
  planned(h: Holding, month: string): number;
  /** What it comes to by going on from this much. Undefined when it doesn't go on by itself. */
  stepFrom(h: Holding, before: number | undefined, month: string): Step | undefined;
}

export function valuesOf(book: Book, figure: (month: string, key: string) => number | undefined, over: string, until: string): Values {
  const { holdings } = book;
  const counted = new Set(holdings.filter(isCounted).map((h) => h.key));
  const filled = Object.keys(book.worth).sort();
  const last = filled.findLast((m) => Object.keys(book.worth[m]).some((k) => counted.has(k))) ?? filled.at(-1) ?? over;
  const end = [until, filled.at(-1) ?? '', ...Object.keys(book.expect)].sort().at(-1)!;
  const months = holdings.length && last ? monthRange(filled[0] ?? last, end) : [];
  const place = new Map(months.map((m, i) => [m, i]));

  const rateKeys = new Map(holdings.filter((h) => h.is === 'rate').map((h) => [catKey(h.name), h.key]));
  const rateIn = (month: string): RateOf => (name) => {
    const key = rateKeys.get(name);
    if (!key) return undefined;
    for (let i = place.get(month) ?? -1; i >= 0; i--) {
      const e = book.worth[months[i]]?.[key];
      if (typeof e === 'number' && e) return e;
    }
    return undefined;
  };
  const value = (list: 'worth' | 'expect', month: string, key: string) => {
    const e: Entry | undefined = book[list][month]?.[key];
    return e === undefined ? undefined : worthOf(e, rateIn(month));
  };

  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const sumOf = (keys: string[], month: string) => keys.reduce((n, k) => n + signOf(columns.get(k)) * (figure(month, k) ?? 0), 0);
  const paidIn = (h: Holding, month: string) => (h.later ? addMonths(month, -1) : month);
  const planned = (h: Holding, month: string) => sumOf(h.paid ?? [], paidIn(h, month)) + (h.plus ?? 0);
  const stepFrom = (h: Holding, before: number | undefined, month: string): Step | undefined => {
    const add = planned(h, month);
    if (!goesOn(h) || (before === undefined && !add)) return undefined;
    // What comes out of an investment when it is empty was on its way for a while.
    const isLate = before === 0 && add < 0 && h.is === 'investment';
    return { before: before ?? 0, growth: ((before ?? 0) * (h.rate ?? 0)) / 12, added: isLate ? 0 : add };
  };

  const byKey = new Map(holdings.map((h) => [h.key, h]));
  const done = new Map<string, (number | undefined)[]>();
  const busy = new Set<string>();
  const at = (month: string, key: string): number | undefined => {
    const [i, h] = [place.get(month) ?? -1, byKey.get(key)];
    if (!h) return undefined;
    let s = done.get(key);
    if (!s) done.set(key, (s = []));
    // What is paid in can itself look at what this was worth in an earlier month, but not in the same one.
    if (i >= s.length && busy.has(key)) return NaN;
    busy.add(key);
    while (s.length <= i) {
      const m = months[s.length];
      const before = s[s.length - 1];
      const has = value('worth', m, key) ?? value('expect', m, key);
      const step = has !== undefined || (before === undefined && m <= last) ? undefined : stepFrom(h, before, m);
      s.push(step ? step.before + step.growth + step.added : has);
    }
    busy.delete(key);
    return s[i];
  };
  return { months, last, rateIn, typed: (month, key) => value('worth', month, key), at, paidIn, sumOf, planned, stepFrom };
}
