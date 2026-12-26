/**
 * What the plan by age leans on: the plan with one thing about it changed at a time, and how often the money lasts when
 * returns go up and down. The plan's own formulas work it out, with other ones in a column or two. The figures for a fall,
 * for costs and for the age of the pension are those of the finance app.
 */
import { toNumber } from '../../../src/data/types';
import { modelCompare } from '../../../src/model/budget';
import { normal, quantile, rng, volatilityOf } from '../../../src/model/range';
import { readReference } from '../../../src/model/reference';
import type { Book } from './book';
import { planFor, planHeadersIn, planTabIn, type AppPart } from './forApp';
import { columnOf, planByAge, planIn, runsOut, type PlanByAge } from './graphs';
import { calcOf, sheetTime } from './tabCalc';
import type { Tab } from './tabs';
import { enterCells } from './tabEdit';
import { inFormula, reachOf, spendingIn, withColumn, withSpending } from './tryOut';
import type { Variable } from './variables';

/** The plan's formulas in a book, for a column with what everything is worth. */
export function pathOf(book: Book, name: string, headers: Record<string, string>, col: number, now: Date): PlanByAge | null {
  const tab = book.tabs.find((t) => t.name === name);
  const place = tab && planIn(tab, headers);
  return tab && place ? planByAge(tab, place, calcOf(book, sheetTime(now)), null, { row: 0, col }, now.getFullYear()) : null;
}

// ---- how the money grows ----

export interface Growing {
  /** What a dollar becomes from each age to the next one, such as 1.06. */
  growth: number[];
  /** What comes in from each age to the next one, less what goes out. */
  flow: number[];
}

/**
 * Finds out from the plan itself how its money grows: by putting a little more in, and looking at what that becomes.
 * The first years can come from somewhere else, such as forecasts. Those grow like the first year after them. Null
 * when the plan doesn't go on from one year to the next.
 */
export function growingIn(book: Book, tab: Tab, headers: Record<string, string>, plan: PlanByAge, now: Date): Growing | null {
  const { rows, col, now: worth } = plan;
  const first = rows.slice(0, -1).findIndex((row, i) => reachOf(tab, [{ row: rows[i + 1], col }]).has(row * 10_000 + col));
  if (first < 0) return null;
  const more = Math.max(1000, Math.abs(worth[first]) / 100);
  const other = pathOf(withColumn(book, tab.name, col, [rows[first]], (x) => `${x}+${more}`), tab.name, headers, col, now);
  if (!other) return null;
  const known = worth.map((n, i) => other.now[i] - n);
  const after = rows.slice(0, -1).map((_, i) => (i < first ? NaN : known[i + 1] / known[i]));
  if (!after.slice(first).every((g) => g > 0.5 && g < 2)) return null;
  const growth = after.map((g) => (Number.isFinite(g) ? g : after[first]));
  return { growth, flow: growth.map((g, i) => worth[i + 1] - worth[i] * g) };
}

/** The path that comes of other growth. Once the money is gone, it is gone. */
function goOn(start: number, { growth, flow }: Growing, extra: (i: number) => number): number[] {
  const out = [start];
  for (let i = 0; i < growth.length; i++) out.push(out[i] < 0 ? out[i] : out[i] * Math.max(0.4, growth[i] + extra(i)) + flow[i]);
  return out;
}

// ---- when returns go up and down ----

export interface Chance {
  runs: number;
  /** How far a year's return usually is from the average, such as 0.15. */
  spread: number;
  /** The average return a year. */
  mean: number;
  /** Part of the runs in which the money lasts. */
  lasts: number;
  /** The middle one of the ages at which it is gone, in the runs where it doesn't last. */
  gone: number | null;
  ages: number[];
  /** One run in ten is below this at each age, half of them, and one in ten above. Below nothing there is nothing. */
  low: number[];
  mid: number[];
  high: number[];
}

/** The same runs every time, so that the answer only changes when the plan does. */
const SEED = 12345;

export function chanceOf({ ages, now: worth }: Pick<PlanByAge, 'ages' | 'now'>, growing: Growing, spread: number, runs = 1000): Chance {
  const rand = rng(SEED);
  const paths = Array.from({ length: runs }, () => {
    // Drawn for every year, also those after the money is gone: otherwise the next run would have other returns.
    const draws = growing.growth.map(() => spread * normal(rand));
    return goOn(worth[0], growing, (i) => draws[i]);
  });
  const gone = paths.flatMap((p) => runsOut(ages, p) ?? []).sort((a, b) => a - b);
  const at = (q: number) => ages.map((_, i) => Math.max(0, quantile(paths.map((p) => p[i]).sort((a, b) => a - b), q)));
  return {
    runs, spread, ages,
    mean: growing.growth[0] - 1,
    lasts: 1 - gone.length / runs,
    gone: gone.length ? gone[Math.floor(gone.length / 2)] : null,
    low: at(0.1), mid: at(0.5), high: at(0.9),
  };
}

// ---- one thing changed at a time ----

/** Less than this in every year is as good as nothing. */
const NOTHING = 100;

/** What a small change to one variable does to the plan. */
export interface Effect {
  /** How much more it was made, or what it was set to when it is a choice. */
  by?: number;
  to?: string;
  /** How much more there is then at the age that plans are compared at. */
  more: number;
  /** The age at which the money is gone then, when that is another one than in the plan. Null when it lasts then. */
  gone?: number | null;
}

/** The place in the list of the age that plans are compared at. */
export const laterIn = (ages: number[]) => (ages.indexOf(LATER) < 0 ? ages.length - 1 : ages.indexOf(LATER));

/** How much more of it is worth asking about: half a percent at least, because a tenth says little about a return. */
const nudgeOf = (value: number, step = 1) => (Math.abs(value) < 1 && step < 1 ? Math.max(step, 0.005) : step);

/**
 * What becomes of the plan with a little more of this, or with the other choice. Of several choices, it is the one that
 * matters most. Null when the plan comes to the same: not everything that a formula looks at counts.
 */
export function effectOf(book: Book, tab: Tab, headers: Record<string, string>, plan: PlanByAge, { row, col, value, step, options }: Pick<Variable, 'row' | 'col' | 'value' | 'step' | 'options'>, now: Date): Effect | null {
  // It is written the way that it would be typed, so TRUE is no text.
  const said = typeof value === 'boolean' ? String(value).toUpperCase() : value;
  const nudge = typeof value === 'number' ? nudgeOf(value, step) : 0;
  const others: { to: string | number | boolean; is: Pick<Effect, 'by' | 'to'> }[] = options
    ? options.filter((o) => o !== said).map((o) => ({ to: typeof value === 'boolean' ? o === 'TRUE' : o, is: { to: o } }))
    : typeof value === 'number' ? [{ to: value + nudge, is: { by: nudge } }] : [];
  const [at, gone] = [laterIn(plan.ages), runsOut(plan.ages, plan.now)];
  return others.reduce<Effect | null>((most, { to, is }) => {
    const path = pathOf(enterCells(book, tab.name, [{ row, col, to: { v: to } }]), tab.name, headers, plan.col, now)?.now;
    if (!path?.some((n, i) => !(Math.abs(n - plan.now[i]) < NOTHING))) return most;
    const then = runsOut(plan.ages, path);
    const its: Effect = { ...is, more: path[at] - plan.now[at], ...(then === gone ? {} : { gone: then }) };
    return most && !(Math.abs(its.more) > Math.abs(most.more)) ? most : its;
  }, null);
}

export interface Case {
  key: string;
  name: string;
  says: string;
  worth: number[];
  /** The age at which the money is gone. Null when it lasts. */
  gone: number | null;
  /** What there is at the age that they are compared at. */
  then: number;
}

export interface Risks {
  ages: number[];
  /** The age that they are compared at. */
  at: number;
  /** The first one is the plan as it is. */
  cases: Case[];
  chance: Chance | null;
}

/** Someone who gets this old needs the money to last. */
export const LATER = 80;
/** Less than this a year isn't worth a line. */
const LITTLE = 500;
const LESS = 0.01;

/** Such as "5%" or "1.5%". */
export const percent = (n: number) => `${Number((n * 100).toFixed(1))}%`;
const thousands = (n: number) => `$${Math.round(Math.abs(n) / 100) * 100}`.replace(/\B(?=(\d{3})+$)/g, ',');

/**
 * Works it out bit by bit, so that there can be something else in between. It comes to null without a plan by age.
 * `more` is what someone tries out to spend on top of the plan in each year. It is in the book already.
 */
export function* risksIn(book: Book, part: AppPart, now: Date, more = 0): Generator<void, Risks | null> {
  const name = planTabIn(part);
  const headers = planHeadersIn(part);
  const tab = book.tabs.find((t) => t.name === name);
  const place = tab && planIn(tab, headers);
  const has = place && planFor(book, part, now);
  if (!tab || !place || !has) return null;
  const col = place.worth[0].col;
  yield;
  const base = pathOf(book, tab.name, headers, col, now);
  if (!base) return null;
  const { ages, rows } = base;
  const { ledger, plan } = has;
  const { config, datasets } = ledger.data;
  const reference = readReference(datasets.reference);
  const figure = (...from: number[]) => from.find(Number.isFinite)!;
  const setting = (key: string) => toNumber(config.settings[key]);
  const i80 = laterIn(ages);

  const cases: Case[] = [];
  const add = (key: string, title: string, says: string, worth: number[] | undefined) => {
    if (worth) cases.push({ key, name: title, says, worth, gone: runsOut(ages, worth), then: worth[i80] });
  };
  const other = (b: Book) => pathOf(b, tab.name, headers, col, now)?.now;
  yield;
  const growing = growingIn(book, tab, headers, base, now);
  yield;
  const mean = growing ? growing.growth[0] - 1 : NaN;
  add('now', 'As it is now', growing ? `${percent(mean)} return a year` : '', base.now);

  const inherited = columnOf(tab, place.head, headers.inheritance ?? 'inheritance');
  if (inherited && plan.years.slice(plan.start).some((y) => y.inheritance > 0)) add('inherit', 'No inheritances', 'Without any of them', other(withColumn(book, tab.name, inherited, rows, () => '0')));
  yield;

  // Until then, spending is what was forecast by month, and not what the plan makes of it.
  const from = Math.max(now.getFullYear() + 1, ...ledger.years.map((y) => y.year + 1));
  const ahead = rows.filter((_, i) => (base.years ? base.years[i] >= from : i > 0));
  const spending = spendingIn(tab, place, headers);
  const model = modelCompare(ledger, plan);
  const gap = model?.recentGap ? model.recentGap - more : 0;
  if (spending && Math.abs(gap) >= LITTLE) {
    const years = model!.recentYears;
    add('gap', 'Spending like the last years', `${thousands(gap)} a year ${gap > 0 ? 'more' : 'less'} than ${more ? 'that' : 'the plan has'}, as ${years.length > 1 ? `from ${years[0]} to ${years[years.length - 1]}` : `in ${years[0]}`}`, other(withSpending(book, tab.name, spending, ahead, gap)));
    yield;
  }
  if (spending) {
    const rise = figure(reference.num('cost_stress'), 0.015);
    add('costs', 'Costs rise faster', `${percent(rise)} a year more than the plan has`, other(withColumn(book, tab.name, spending, rows, (x, i) => (i ? `${x}*${(1 + rise) ** i}` : null))));
    yield;
  }
  if (growing) add('return', 'Lower returns', `${percent(LESS)} a year less`, goOn(base.now[0], growing, () => -LESS));

  // The worst time for a fall is when money starts to go out.
  const isPart = plan.years.some((y) => y.income > 0) && ages.includes(plan.partAge);
  const when = isPart ? ages.indexOf(plan.partAge) : (growing?.flow.findIndex((n) => n < 0) ?? -1);
  if (when >= 0) {
    const fall = Math.abs(figure(reference.num('severe_fall'), -0.4));
    add('fall', `Markets fall at ${ages[when]}`, `${percent(fall)} in the year that you ${isPart && plan.partAge < plan.fullAge ? 'go part-time' : 'stop working'}`, other(withColumn(book, tab.name, col, [rows[when]], (x) => `${x}*${1 - fall}`)));
    yield;
  }

  const pension = columnOf(tab, place.head, headers.pension ?? 'pension');
  const age = figure(reference.num('pension_age_plan'), setting('pension_planning_age'), plan.pensionAge);
  if (pension && plan.pension > 0 && age !== plan.pensionAge) {
    add('pension', `Pension from ${age}`, `Instead of ${plan.pensionAge}`, other(withColumn(book, tab.name, pension, rows, (_, i) => (ages[i] < Math.min(age, plan.pensionAge) || ages[i] >= Math.max(age, plan.pensionAge) ? null : ages[i] >= age ? inFormula(plan.pension) : '0'))));
    yield;
  }
  return { ages, at: ages[i80], cases, chance: growing && chanceOf(base, growing, volatilityOf(config)) };
}

/** All of it at once. */
export function risksOf(book: Book, part: AppPart, now: Date, more = 0): Risks | null {
  const steps = risksIn(book, part, now, more);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}
