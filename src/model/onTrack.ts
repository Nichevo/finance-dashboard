/**
 * On track: where the investments actually are against where a plan expected them by now. Pure functions of the ledger
 * and the plan.
 *
 * What a plan expects is taken as what the investments are worth at the end of each year. Some plans have the balance at
 * the start of a year instead, or are kept at the end of it: the ledger's own Decembers tell which. The expected balance
 * at the end of a month is that part of the way to the end of the year.
 *
 * A plan that follows the sheet moves along with every figure that is typed there, so nothing can ever be far from it.
 * The Finance Tool can keep the plan as it was on a day ("resetting" it), and then that is what counts from there on.
 *
 * Optional setting `track_balances` (comma-separated balance keys) limits which balances count as investments; by
 * default every balance that isn't debt.
 */
import type { Ledger } from '../data/ledger';
import { monthRows, monthIndex, sumGetter } from '../data/ledger';
import { toNumber } from '../data/types';
import { FLOW_KEYS } from './flow';
import type { Plan, PlanYear } from './future';

export interface ExpectedYear {
  year: number;
  age: number;
  /** What the investments are worth at the end of it. */
  worth: number;
  /** What goes into them in the whole year. Unknown for a year that only its end is there of. */
  added: number;
}

/** A plan as it was on the day that it was kept. */
export interface KeptPlan {
  /** "2026-12-25" */
  on: string;
  /** What the investments were then, at the end of the last month that was over. */
  from: { year: number; month: number; worth: number };
  years: ExpectedYear[];
}

/** The dataset that has it, in the copy that the Finance Tool makes for the app. */
export const KEPT_PLAN = 'plan_kept';

export interface TrackPoint {
  /** 0 = start of the year (end of December before), 1–12 = end of that month. */
  month: number;
  /** Null in the months before the plan was kept. */
  plan: number | null;
  actual: number | null;
}

export interface OnTrack {
  year: number;
  month: number;
  age: number;
  /** The day that the plan was kept. Null when it is the plan as the sheet has it now. */
  kept: string | null;
  /** The month that the comparison starts at the end of: 0, or the one in which the plan was kept this year. */
  from: number;
  actual: number;
  expected: number;
  /** actual − expected: positive is ahead. */
  gap: number;
  /** How far ahead or behind the year started. Null without a December balance, and when the comparison starts later. */
  startGap: number | null;
  /** Since the start of the comparison. */
  added: { actual: number; plan: number };
  growth: { actual: number; plan: number } | null;
  points: TrackPoint[];
}

function invested(ledger: Ledger, year: number, month: number): number | null {
  const r = ledger.monthRow(year, month);
  if (!r) return null;
  const only = (ledger.data.config.settings.track_balances ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let total = 0, any = false;
  for (const b of ledger.data.config.balances) {
    if (b.group === 'debt' || !ledger.has(b.key) || (only.length && !only.includes(b.key))) continue;
    const v = ledger.num(b.key, r.row);
    if (!Number.isFinite(v)) continue;
    total += v;
    any = true;
  }
  return any ? total : null;
}

/** Whether the plan has what there is at the end of each year, going by the Decembers that the ledger has. */
function isAtYearEnd(ledger: Ledger, plan: Plan): boolean {
  let start = 0, end = 0;
  for (const y of plan.years) {
    const [before, after] = [invested(ledger, y.year - 1, 12), invested(ledger, y.year, 12)];
    if (before === null || after === null || !Number.isFinite(y.balance)) continue;
    start += Math.abs(y.balance - before);
    end += Math.abs(y.balance - after);
  }
  // Being a bit nearer can be chance.
  return end < start / 2;
}

const leftOver = (y: PlanYear | undefined) => (y ? y.income + y.pension + y.inheritance - y.expenses + y.other - y.added : 0);

/** What a plan expects at the end of each year. */
export function expectedYears(ledger: Ledger, plan: Plan): ExpectedYear[] {
  const { years } = plan;
  if (!years.length) return [];
  // Such a plan puts what was left over in a year into the next one.
  if (isAtYearEnd(ledger, plan)) return years.map((y, i) => ({ year: y.year, age: y.age, worth: y.balance, added: y.added + leftOver(years[i - 1]) }));
  const [first] = years;
  return [
    { year: first.year - 1, age: first.age - 1, worth: first.balance, added: NaN },
    ...years.slice(0, -1).map((y, i) => ({ year: y.year, age: y.age, worth: years[i + 1].balance, added: y.added + leftOver(y) })),
  ];
}

/** The plan as it is now, to go by from here on. Null when nothing is known about this year. */
export function keepPlan(ledger: Ledger, plan: Plan, on: string): KeptPlan | null {
  const last = ledger.lastActual;
  const worth = last ? invested(ledger, last.year, last.month) : null;
  if (!last || worth === null) return null;
  const years = expectedYears(ledger, plan).filter((y) => y.year >= last.year && Number.isFinite(y.worth));
  return years.length ? { on, from: { ...last, worth }, years } : null;
}

const HEAD = ['year', 'age', 'worth', 'added'];

/** A kept plan as rows of text, the way that the app gets the rest of the sheet. */
export const writeKept = ({ on, from, years }: KeptPlan): string[][] => [
  [on, String(from.year), String(from.month), from.worth.toFixed(2)],
  HEAD,
  ...years.map((y) => [String(y.year), String(y.age), y.worth.toFixed(2), Number.isFinite(y.added) ? y.added.toFixed(2) : '']),
];

export function readKept(grid: string[][] | undefined): KeptPlan | null {
  if (!grid || grid.length < 3 || HEAD.some((h, i) => grid[1][i] !== h)) return null;
  const [on, year, month, worth] = grid[0];
  const years = grid.slice(2).map((r) => ({ year: Number(r[0]), age: Number(r[1]), worth: toNumber(r[2]), added: toNumber(r[3]) }));
  return { on, from: { year: Number(year), month: Number(month), worth: toNumber(worth) }, years };
}

export function onTrack(ledger: Ledger, plan: Plan, kept: KeptPlan | null = null): OnTrack | null {
  const asOf = ledger.lastActual;
  if (!asOf) return null;
  // It says nothing about the time before it was kept.
  if (kept && monthIndex(asOf.year, asOf.month) < monthIndex(kept.from.year, kept.from.month)) return onTrack(ledger, plan);
  const years = kept ? kept.years : expectedYears(ledger, plan);
  const y = years.find((x) => x.year === asOf.year);
  const actual = invested(ledger, asOf.year, asOf.month);
  if (!y || !Number.isFinite(y.worth + y.added) || actual === null) return null;

  const start = invested(ledger, asOf.year - 1, 12);
  const from = kept?.from.year === asOf.year ? kept.from.month : 0;
  const isKeptAtStart = !!kept && (from > 0 || (kept.from.year === asOf.year - 1 && kept.from.month === 12));
  const s = isKeptAtStart ? kept.from.worth : (years.find((x) => x.year === asOf.year - 1)?.worth ?? start);
  if (s === null || !Number.isFinite(s)) return null;

  const at = (m: number) => (m === from ? s : s + ((y.worth - s) * (m - from)) / (12 - from));
  const expected = at(asOf.month);
  const points: TrackPoint[] = [];
  for (let m = 0; m <= 12; m++) {
    points.push({ month: m, plan: m < from ? null : at(m), actual: m === 0 ? start : m <= asOf.month ? invested(ledger, asOf.year, m) : null });
  }

  const g = sumGetter(ledger, monthRows(ledger, monthIndex(asOf.year, from + 1), monthIndex(asOf.year, asOf.month)));
  const addedActual = ledger.has('invest_addition') ? g('invest_addition') : g(FLOW_KEYS.investNet);
  const addedPlan = (y.added * (asOf.month - from)) / 12;
  const base = from ? s : start;
  const growth = base !== null ? { actual: actual - base - addedActual, plan: expected - s - addedPlan } : null;

  return {
    year: asOf.year, month: asOf.month, age: y.age, kept: kept?.on ?? null, from, actual, expected, gap: actual - expected,
    startGap: from || start === null ? null : start - s,
    added: { actual: addedActual, plan: addedPlan },
    growth, points,
  };
}
