/**
 * Future: re-runs a yearly retirement plan (a tab with one row per year of age)
 * with your own return, inflation, retirement ages and spending.
 *
 * Read from dataset "plan"; setting plan_columns maps names to headers:
 *   age, year, income (after tax), pension, investments (balance), added
 *   (money added that year), inheritance, expenses, leftover
 * and optionally, for the job-loss spending options and the partner switch:
 *   food, travel, misc, fun (the plan's spending model), low_food, low_travel
 *   (its cheaper option), partner_income, partner_food, partner_travel,
 *   partner_misc, partner_fun
 * e.g. "age=Age; year=Year; income=Total Income; low_food=Food#4; ...".
 * "#n" picks the nth column with that header.
 *
 * How the plan grows (the same rule as the sheet's own model): each year the
 * balance grows at the return, plus what was added and left over. When the plan
 * has the balance at the end of each year, that is what was added in the year
 * itself and left over in the one before (`atYearEnd`, see planOf.ts). From two
 * years before full retirement, `reserve_years` of
 * spending are held at `reserve_rate` instead.
 *
 * The what-if starts from the plan: with nothing changed it has the plan's own
 * balances, so there is one answer about retirement, the same as in the Finance
 * Tool. `ownReturn` finds the return the plan goes by, and `withFit` what else
 * its formulas do that isn't in the columns above, which is then the same money
 * in or out under every what-if. Amounts are in the plan's own dollars.
 *
 * Inflation is what comes on top of the plan. With some, the results are in
 * today's dollars: the plan's income, pension and spending keep up with it, and
 * the balance and fixed amounts (inheritances, loan and other flows) don't.
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import { quantile } from './range';
import { defaultsOf, type AssumptionDef, type Assumptions } from './scenario';

type Grid = string[][];

export interface PlanYear {
  age: number;
  year: number;
  income: number;
  pension: number;
  expenses: number;
  inheritance: number;
  /** Everything else that moves the balance (loans, house, extras), so the plan's own flows add up. */
  other: number;
  /** The part of all that which the plan pays into investments. The rest is what is left over. */
  added: number;
  balance: number;
  /** Optional spending-model parts (0 when not mapped). */
  parts: Record<(typeof PARTS)[number], number>;
}

export const PARTS = ['food', 'travel', 'misc', 'fun', 'low_food', 'low_travel', 'partner_income', 'partner_food', 'partner_travel', 'partner_misc', 'partner_fun', 'model', 'interest'] as const;

export interface Plan {
  years: PlanYear[];
  /** Whether the balance of a year is what there is at the end of it, with that year's own `added` in it already. Else it is at the start. */
  atYearEnd: boolean;
  /** Row of the current year. */
  start: number;
  partAge: number;
  fullAge: number;
  partShare: number;
  incomeGrowth: number;
  pension: number;
  pensionAge: number;
  /** The return a year that the plan goes by. */
  ret: number;
  /** For each year from `start`, what the plan has the year after and `project` would miss. */
  fit: number[];
}

const z = (n: number) => (Number.isFinite(n) ? n : 0);

/** The headers that `plan_columns` names, in small letters: { age: 'age', investments: 'balance#2' }. */
export function planHeaders(cfg: AppConfig): Record<string, string> {
  return Object.fromEntries(
    (cfg.settings.plan_columns ?? '')
      .split(';')
      .map((p) => p.split('=').map((x) => x.trim()))
      .filter(([k, v]) => k && v)
      .map(([k, v]) => [k.toLowerCase(), v.toLowerCase()]),
  );
}

/** Reads the plan tab and works out its own settings (ages, part-time share) from the income column. */
export function readPlan(grid: Grid | undefined, cfg: AppConfig, today = new Date()): Plan | null {
  if (!grid?.length) return null;
  const map = planHeaders(cfg);
  const head = grid[0].map((h) => (h ?? '').trim().toLowerCase());
  const at = (k: string) => {
    const [name, nth] = (map[k] ?? k).split('#');
    let seen = 0;
    return head.findIndex((h) => h === name.trim() && ++seen === (Number(nth) || 1));
  };
  const idx = Object.fromEntries(['age', 'year', 'income', 'pension', 'investments', 'added', 'inheritance', 'expenses', 'leftover', ...PARTS].map((k) => [k, map[k] || ['age', 'year', 'income', 'pension', 'investments', 'added', 'inheritance', 'expenses', 'leftover'].includes(k) ? at(k) : -1]));
  if (idx.age < 0 || idx.expenses < 0 || idx.investments < 0) return null;
  const cell = (r: string[], k: string) => (idx[k] >= 0 ? toNumber(r[idx[k]]) : NaN);
  const rows = grid.slice(1).filter((r) => Number.isFinite(cell(r, 'age')));
  if (!rows.length) return null;
  const years: PlanYear[] = rows.map((r) => {
    const income = z(cell(r, 'income')), pension = z(cell(r, 'pension')), expenses = z(cell(r, 'expenses'));
    const inheritance = z(cell(r, 'inheritance'));
    // Money that reaches investments in the year = what was added + what was left over.
    const added = z(cell(r, 'added'));
    const flow = z(cell(r, 'leftover')) + added;
    return {
      age: cell(r, 'age'),
      year: Number.isFinite(cell(r, 'year')) ? cell(r, 'year') : NaN,
      income, pension, expenses, inheritance,
      other: flow - income - pension - inheritance + expenses,
      added,
      balance: cell(r, 'investments'),
      parts: Object.fromEntries(PARTS.map((k) => [k, z(cell(r, k))])) as PlanYear['parts'],
    };
  });
  const thisYear = today.getFullYear();
  let start = years.findIndex((y) => y.year === thisYear);
  if (start < 0) start = years.findIndex((y) => Number.isFinite(y.balance) && y.balance > 0);
  if (start < 0) return null;

  // Ages: part-time starts where income drops sharply, full retirement where it stops.
  let partAge = NaN, fullAge = NaN, partShare = 0.3, incomeGrowth = 0.01;
  for (let i = start + 1; i < years.length; i++) {
    const prev = years[i - 1].income, cur = years[i].income;
    if (Number.isNaN(fullAge) && prev > 0 && cur <= 0) fullAge = years[i].age;
    if (Number.isNaN(partAge) && prev > 0 && cur > 0 && cur < prev * 0.6) {
      partAge = years[i].age;
      const before = years[i - 2]?.income;
      if (before > 0) incomeGrowth = prev / before - 1;
      partShare = cur / (prev * (1 + incomeGrowth));
    }
  }
  const s = cfg.settings;
  if (Number.isFinite(toNumber(s.part_time_age))) partAge = toNumber(s.part_time_age);
  if (Number.isFinite(toNumber(s.full_retirement_age))) fullAge = toNumber(s.full_retirement_age);
  if (Number.isNaN(fullAge)) fullAge = 65;
  if (Number.isNaN(partAge)) partAge = fullAge;
  const firstPension = years.find((y) => y.pension > 0);
  const pension = Number.isFinite(toNumber(s.pension_amount)) ? toNumber(s.pension_amount) : firstPension?.pension ?? 0;
  const pensionAge = Number.isFinite(toNumber(s.pension_age)) ? toNumber(s.pension_age) : firstPension?.age ?? 67;
  return withFit({ years, atYearEnd: false, start, partAge, fullAge, partShare, incomeGrowth, pension, pensionAge, ret: 0, fit: [] }, cfg);
}

/** What was added in a year is in the balance at the end of it, so that needs what the next year adds. */
const addedLater = (plan: Plan, i: number) => (plan.atYearEnd && i + 1 < plan.years.length ? plan.years[i + 1].added - plan.years[i].added : 0);

/** The return that takes the plan from one balance to the next, in the middle one of its years. */
export function ownReturn(plan: Plan, cfg: AppConfig): number {
  // What comes in during a year can have no return in that year, half of it, or all of it.
  const each = plan.years.slice(plan.start, -1).flatMap((y, k) => {
    const next = plan.years[plan.start + k + 1].balance;
    const flow = y.income + y.pension + y.inheritance + y.other - y.expenses + addedLater(plan, plan.start + k);
    const r = [0, 0.5, 1].map((part) => (next - y.balance - flow) / (y.balance + part * flow));
    return y.balance > 0 && y.balance + flow > 0 && Number.isFinite(next) ? [{ age: y.age, r }] : [];
  });
  // Later on, a part of the money can be held at a lower rate.
  const working = each.filter((e) => e.age + 2 < plan.fullAge);
  const found = [0, 1, 2].map((way) => {
    const all = (working.length ? working : each).map((e) => e.r[way]).sort((a, b) => a - b);
    return { mid: quantile(all, 0.5), spread: quantile(all, 0.75) - quantile(all, 0.25) };
  });
  // The way in which the years are most alike is the plan's.
  const mid = Math.round(found.reduce((a, b) => (b.spread < a.spread ? b : a)).mid * 1000) / 1000;
  if (mid >= 0 && mid <= 0.12) return mid;
  const set = toNumber(cfg.settings.plan_return);
  return Number.isFinite(set) ? set : 0.06;
}

/** The plan with its own return, and with what makes `project` come to its own balances when nothing is changed. */
export function withFit(plan: Plan, cfg: AppConfig): Plan {
  const own = { ...plan, ret: ownReturn(plan, cfg), fit: [] as number[] };
  const fit: number[] = [];
  walk(own, defaultsOf(whatIfDefs(own)), cfg, {}, (i, next) => {
    const has = plan.years[i + 1]?.balance;
    if (!Number.isFinite(has)) return next;
    fit[i - plan.start] = has - next;
    return has;
  });
  return { ...own, fit };
}

/** What tax takes off a return in a year: `fif_drag`. */
export function taxDrag(cfg: AppConfig): number {
  const set = toNumber(cfg.settings.fif_drag);
  return Number.isFinite(set) ? set : 0.014;
}

/** What the money does, for every what-if. Both open at what the plan goes by. */
export const growthDefs = (plan: Plan): AssumptionDef[] => [
  { key: 'ret', label: 'Return a year, after tax', min: 0, max: 0.12, step: 0.005, default: plan.ret, format: 'percent' },
  { key: 'inflation', label: 'Inflation on top of the plan', min: 0, max: 0.06, step: 0.005, default: 0, format: 'percent' },
];

export function whatIfDefs(plan: Plan): AssumptionDef[] {
  const now = plan.years[plan.start].age;
  const last = plan.years[plan.years.length - 1].age;
  return [
    ...growthDefs(plan),
    { key: 'partAge', label: 'Part-time from age', min: now + 1, max: Math.min(70, last), step: 1, default: plan.partAge, format: 'number' },
    { key: 'fullAge', label: 'Fully retire at', min: now + 1, max: Math.min(72, last), step: 1, default: plan.fullAge, format: 'number' },
    { key: 'partShare', label: 'Part-time pay (share of full)', min: 0, max: 1, step: 0.05, default: plan.partShare, format: 'percent' },
    { key: 'pensionAge', label: 'Pension from age', min: 60, max: Math.max(80, last), step: 1, default: plan.pensionAge, format: 'number' },
    { key: 'spend', label: 'Spending, more (+) or less (−)', min: -0.3, max: 0.3, step: 0.05, default: 0, format: 'percent' },
    { key: 'costRise', label: 'Costs rise faster than planned, a year', min: 0, max: 0.03, step: 0.005, default: 0, format: 'percent' },
    { key: 'fall', label: 'Market fall in the part-time year', min: 0, max: 0.5, step: 0.05, default: 0, format: 'percent' },
    { key: 'inherit', label: 'Include inheritances', min: 0, max: 1, step: 1, default: 1, format: 'toggle' },
    ...(hasPartnerIncome(plan) ? [{ key: 'partner', label: "Include your partner's income", min: 0, max: 1, step: 1, default: 1, format: 'toggle' as const }] : []),
  ];
}

export const hasPartnerIncome = (plan: Plan) => plan.years.some((y) => y.parts.partner_income > 0);

export interface PathPoint {
  age: number;
  balance: number;
  /** Balance outside the locked part (e.g. retirement savings you can't touch yet). */
  outside: number;
  income: number;
  spending: number;
}

export interface Outcome {
  path: PathPoint[];
  /** First age the money is gone, or null if it lasts. */
  runsOut: number | null;
  /** First age the money you can reach runs out while the rest is still locked. */
  shortBefore: number | null;
  atEnd: number;
  endAge: number;
}

/** Hooks the job-loss scenarios use to change the plan's income and spending. */
export interface SimOptions {
  /** Income from work this year, given the plan's own full-time pay and its usual income under `a`. */
  income?: (age: number, fullPay: number, usual: number) => number;
  /** Extra spending this year (today's dollars, may be negative). */
  extraSpend?: (y: PlanYear, t: number) => number;
  /** A one-off amount received at this age (today's dollars). */
  lump?: (age: number) => number;
  /** Part of the balance that can't be used before an age; it gets no new money. */
  locked?: { amount: number; untilAge: number };
  /** Return before tax for year t (0 = this year), instead of the fixed `a.ret` (for the range of outcomes). */
  returns?: (t: number) => number;
}

/** Projects the balance from the current year to the last row of the plan. With nothing changed, it is the plan's own. */
export function project(plan: Plan, a: Assumptions, cfg: AppConfig, opts: SimOptions = {}): Outcome {
  return walk(plan, a, cfg, opts, (_i, next) => next);
}

/** Goes through the plan year by year. `then` has the last word on the balance that the year `i` leads to. */
function walk(plan: Plan, a: Assumptions, cfg: AppConfig, opts: SimOptions, then: (i: number, next: number) => number): Outcome {
  const n = (k: string, fb: number) => (Number.isFinite(toNumber(cfg.settings[k])) ? toNumber(cfg.settings[k]) : fb);
  const reserveYears = n('reserve_years', 2), reserveRate = n('reserve_rate', 0.03);
  const real = (r: number) => (1 + r) / (1 + a.inflation) - 1;
  const r = real(a.ret), rr = real(reserveRate);
  const full = Math.max(a.fullAge, a.partAge), part = a.partAge;
  const { years, start } = plan;
  // Full-time income: the plan's own figure while it is still full time, then grown on.
  let fullPay = years[start].income;
  let balance = years[start].balance;
  let locked = Math.min(Math.max(0, opts.locked?.amount ?? 0), Math.max(0, balance));
  const until = opts.locked?.untilAge ?? 0;
  const path: PathPoint[] = [];
  let runsOut: number | null = null, shortBefore: number | null = null;
  for (let i = start; i < years.length; i++) {
    const y = years[i], t = i - start;
    if (i > start) fullPay = y.age < plan.partAge && y.income > 0 ? y.income : fullPay * (1 + plan.incomeGrowth);
    const usual = y.age < part ? fullPay : y.age < full ? fullPay * a.partShare : 0;
    const income = opts.income ? opts.income(y.age, fullPay, usual) : usual;
    const pension = y.age >= a.pensionAge ? plan.pension : 0;
    const partnerOff = a.partner === 0 ? y.parts.partner_income : 0;
    const spending = (y.expenses + partnerOff + (opts.extraSpend?.(y, t) ?? 0)) * (1 + (a.spend ?? 0)) * (1 + (a.costRise ?? 0)) ** t;
    const deflate = (1 + a.inflation) ** t;
    const flow = income + pension - spending + (a.inherit ? y.inheritance : 0) / deflate + y.other / deflate + addedLater(plan, i) + (plan.fit[t] ?? 0) / deflate + (opts.lump?.(y.age) ?? 0);
    if (locked > 0 && y.age >= until) locked = 0;
    path.push({ age: y.age, balance, outside: balance - locked, income: income + pension, spending });
    if (runsOut == null && balance < 0) runsOut = y.age;
    if (shortBefore == null && locked > 0 && balance - locked < 0) shortBefore = y.age;
    if (y.age === part && a.fall > 0) {
      const hit = Math.max(0, balance) * a.fall;
      locked -= locked > 0 ? (locked / Math.max(balance, 1)) * hit : 0;
      balance -= hit;
    }
    const held = y.age + 2 >= full ? Math.min(Math.max(0, balance - locked), reserveYears * spending) : 0;
    const ry = opts.returns ? real(opts.returns(t)) : r;
    const grownLocked = locked * (1 + ry);
    balance = then(i, (balance - held) * (1 + ry) + held * (1 + rr) + flow);
    locked = grownLocked;
  }
  const last = path[path.length - 1];
  return { path, runsOut, shortBefore, atEnd: last.balance, endAge: last.age };
}

/** Amount at the end for each pair of values of two assumptions. */
export function outcomeGrid(plan: Plan, a: Assumptions, cfg: AppConfig, rowKey: string, rows: number[], colKey: string, cols: number[]) {
  return rows.map((rv) => cols.map((cv) => {
    const o = project(plan, { ...a, [rowKey]: rv, [colKey]: cv }, cfg);
    return { row: rv, col: cv, atEnd: o.atEnd, runsOut: o.runsOut, skip: rowKey === 'partAge' && colKey === 'fullAge' && cv < rv };
  }));
}
