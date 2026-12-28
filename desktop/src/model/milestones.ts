/** The ages that matter in the plan by age: when a loan is paid off, when you stop working, and when the money runs out. */
import type { Plan } from '../../../src/model/future';
import type { Book } from './book';
import { addMonths } from './dates';
import { figuresOf } from './figures';
import { runsOut } from './graphs';
import { valuesOf } from './holdingValues';

export interface Milestone {
  /** Such as "loan $ house loan". */
  id: string;
  name: string;
  age: number;
  /** Worked out by going on like the last year of the forecasts, or not as sure for another reason. */
  isAbout?: true;
  isBad?: true;
  /** The key of the loan, when it is about one. */
  loan?: string;
}

/** Less than this isn't owed any more. */
const NOTHING = 0.5;

export interface PaidOff {
  key: string;
  name: string;
  /** The month, or only the year when you typed that in. */
  when: string;
  isAbout?: true;
  isTyped?: true;
}

/** How many months it takes to pay this off, with the same amount for interest and the loan together in each. Null when it never ends. */
export function monthsToPay(owed: number, paid: number, interest: number): number | null {
  if (!(paid > 0)) return null;
  const rate = interest / owed;
  if (rate < 1e-6) return Math.ceil(owed / paid);
  return Math.ceil(Math.log((paid + interest) / paid) / Math.log(1 + rate));
}

/** When each loan is paid off that the plan pays off: as you typed it, as the forecasts have it, or else as they go on. */
export function paidOff(book: Book): PaidOff[] {
  const f = figuresOf(book);
  const values = valuesOf(book, f.at, f.over, f.months.at(-1) ?? '');
  const { months, last } = values;
  const end = months.at(-1);
  return book.holdings.filter((h) => h.is === 'loan').flatMap((h): PaidOff[] => {
    const its = { key: h.key, name: h.name };
    const typed = book.loanEnds?.[h.key];
    const owes = (m: string) => -(values.at(m, h.key) ?? 0);
    if (!end || !(owes(last) > NOTHING)) return [];
    if (typed) return [{ ...its, when: typed, isTyped: true }];
    if (!h.paid?.length) return [];
    const done = months.find((m) => m > last && owes(m) <= NOTHING);
    if (done) return [{ ...its, when: done }];
    // The last year of the forecasts, or as much of it as there is.
    const some = months.filter((m) => m > last).slice(-12);
    if (!some.length) return [];
    const paid = (owes(addMonths(some[0], -1)) - owes(end)) / some.length;
    const interest = h.interest ? some.reduce((n, m) => n + Math.abs(f.at(m, h.interest!) ?? 0), 0) / some.length : 0;
    const more = monthsToPay(owes(end), paid, interest);
    return more === null || more > 1200 ? [] : [{ ...its, when: addMonths(end, more), isAbout: true }];
  });
}

/** What you say about when a loan ends: a year, or null to go by its forecasts again. */
export function setLoanEnd(book: Book, key: string, year: string | null): Book {
  const { loanEnds, ...rest } = book;
  const { [key]: _, ...others } = loanEnds ?? {};
  const next = year === null ? others : { ...others, [key]: year };
  return Object.keys(next).length ? { ...rest, loanEnds: next } : rest;
}

interface Given {
  /** The ages of the plan from this year on, and the year of each when it has them. */
  ages: number[];
  years?: number[];
  worth: number[];
  thisYear: number;
  /** The plan the way that the finance app reads it. */
  plan: Plan | null;
  loans: PaidOff[];
  /** The age to stop at, when a cell above the plan has it. The plan's own income says it better. */
  stopAt?: number;
}

/** In the order of the ages. What isn't between the first and the last age of the plan is left out. */
export function milestonesOf({ ages, years, worth, thisYear, plan, loans, stopAt }: Given): Milestone[] {
  const out: Milestone[] = [];
  const ageIn = (year: number) => (years ? ages[years.indexOf(year)] : ages[0] + year - thisYear);
  for (const l of loans) out.push({ id: `loan ${l.key}`, name: `${l.name} is paid off`, age: ageIn(Number(l.when.slice(0, 4))), loan: l.key, ...(l.isAbout ? { isAbout: true } : {}) });
  const ahead = plan?.years.slice(plan.start) ?? [];
  const lessThan = (part: number) => ahead.find((y, i) => i > 0 && ahead[i - 1].income > 0 && y.income <= ahead[i - 1].income * part)?.age;
  const stops = lessThan(0) ?? stopAt;
  const partly = lessThan(0.6);
  if (partly !== undefined && (stops === undefined || partly < stops)) out.push({ id: 'part', name: 'You work less', age: partly });
  if (stops !== undefined) out.push({ id: 'stop', name: 'You stop working', age: stops });
  const pension = ahead.find((y) => y.pension > 0);
  if (pension) out.push({ id: 'pension', name: 'The pension starts', age: pension.age });
  for (const y of ahead) if (y.inheritance > 0) out.push({ id: `inheritance ${y.age}`, name: 'An inheritance', age: y.age });
  const gone = runsOut(ages, worth);
  if (gone !== null) out.push({ id: 'gone', name: 'The money runs out', age: gone, isBad: true });
  return out.filter((m) => ages.includes(m.age)).sort((a, b) => a.age - b.age);
}
