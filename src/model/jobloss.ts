/**
 * If you lost your job: redundancy pay, then the yearly plan re-run with no
 * pay (or a return to work, or part-time only) from a chosen age, a choice of
 * spending, and locked retirement savings kept apart until they can be used.
 *
 * Inputs come from dataset "scenario_inputs": rows with a Key column
 * (rd_years, rd_first, rd_per_year, rd_cap, rd_notice, rd_leave, rd_tax,
 * lean_food, lean_travel, lean_misc, lean_fun) and a Value column.
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Outcome, Plan, PlanYear } from './future';
import { project } from './future';
import type { Ledger } from '../data/ledger';
import { balanceAt } from './home';
import type { AssumptionDef, Assumptions } from './scenario';

type Grid = string[][];

export type Inputs = Record<string, number>;

const DEFAULTS: Inputs = {
  rd_years: 0, rd_first: 4, rd_per_year: 2, rd_cap: 26, rd_notice: 4, rd_leave: 2, rd_tax: 0.39,
  lean_food: 0.8, lean_travel: 0.4, lean_misc: 0.6, lean_fun: 0.3,
};

/** Reads key/value rows: the Key column is found by its header, the value is the column headed "Value". */
export function readInputs(grid: Grid | undefined): Inputs {
  const out: Inputs = { ...DEFAULTS };
  if (!grid?.length) return out;
  const hi = grid.findIndex((r) => r.some((c) => /^key$/i.test((c ?? '').trim())));
  if (hi < 0) return out;
  const head = grid[hi].map((h) => (h ?? '').trim().toLowerCase());
  const k = head.indexOf('key'), v = head.indexOf('value');
  for (const r of grid.slice(hi + 1)) {
    const key = (r[k] ?? '').trim();
    const n = toNumber(r[v]);
    if (key && Number.isFinite(n)) out[key] = n;
  }
  return out;
}

export interface Redundancy {
  years: number;
  weeks: number;
  gross: number;
  net: number;
}

/** Redundancy, notice and leave paid out, taxed at the lump-sum rate. `later` adds years of service. */
export function redundancy(inp: Inputs, grossAnnual: number, later = 0): Redundancy {
  const years = inp.rd_years + later;
  const red = years > 0 ? Math.min(inp.rd_cap, inp.rd_first + inp.rd_per_year * Math.max(0, years - 1)) : 0;
  const weeks = red + inp.rd_notice + inp.rd_leave;
  const gross = (grossAnnual / 52) * weeks;
  return { years, weeks, gross, net: gross * (1 - inp.rd_tax) };
}

export type Tier = 0 | 1 | 2;
export const TIERS = ['As planned', 'Cheaper option', 'Lean'] as const;

/** How much less a year costs under each spending option (0 for as planned). */
export function tierCut(y: PlanYear, tier: Tier, inp: Inputs): number {
  const p = y.parts;
  if (tier === 0 || !(p.low_food || p.low_travel)) return 0;
  const low = Math.max(0, p.food - p.low_food) + Math.max(0, p.travel - p.low_travel);
  if (tier === 1) return low;
  return (
    Math.max(0, p.food - p.low_food * inp.lean_food) + Math.max(0, p.travel - p.low_travel * inp.lean_travel)
    + p.misc * (1 - inp.lean_misc) + p.fun * (1 - inp.lean_fun)
    + p.partner_food * (1 - inp.lean_food) + p.partner_travel * (1 - inp.lean_travel)
    + p.partner_misc * (1 - inp.lean_misc) + p.partner_fun * (1 - inp.lean_fun)
  );
}

export const hasTiers = (plan: Plan) => plan.years.some((y) => y.parts.low_food > 0 || y.parts.low_travel > 0);

export type Then = 0 | 1 | 2 | 3;
export const THEN = ['Work again in 6 months', 'Work again in 12 months', 'Part-time only', 'No more paid work'] as const;

export function jobLossDefs(plan: Plan, cfg: AppConfig): AssumptionDef[] {
  const n = (k: string, fb: number) => (Number.isFinite(toNumber(cfg.settings[k])) ? toNumber(cfg.settings[k]) : fb);
  const now = plan.years[plan.start].age;
  const lastLoss = Math.max(now + 1, Math.min(plan.partAge - 1, n('jobloss_last_age', 58)));
  return [
    { key: 'lossAge', label: 'Job lost at age', min: now + 1, max: lastLoss, step: 1, default: Math.min(lastLoss, Math.max(now + 1, n('jobloss_age', 50))), format: 'number' },
    { key: 'then', label: 'Then', min: 0, max: 3, step: 1, default: 3, format: 'choice', options: [...THEN] },
    ...(hasTiers(plan) ? [{ key: 'tier', label: 'Spending from then on', min: 0, max: 2, step: 1, default: 1, format: 'choice' as const, options: [...TIERS] }] : []),
    { key: 'ret', label: 'Return before tax', min: 0.03, max: 0.12, step: 0.005, default: n('whatif_return', 0.08), format: 'percent' },
    { key: 'inflation', label: 'Inflation', min: 0.01, max: 0.06, step: 0.001, default: n('whatif_inflation', 0.03), format: 'percent' },
    { key: 'inherit', label: 'Include inheritances', min: 0, max: 1, step: 1, default: 1, format: 'toggle' },
    ...(plan.years.some((y) => y.parts.partner_income > 0) ? [{ key: 'partner', label: "Include your partner's income", min: 0, max: 1, step: 1, default: 1, format: 'toggle' as const }] : []),
  ];
}

export interface JobContext {
  grossAnnual: number;
  /** Locked savings now (e.g. retirement savings) and the age they open. */
  locked: number;
  lockedUntil: number;
  inputs: Inputs;
}

/** The plan with the job lost at `a.lossAge`. Uses the plan's own ages, pension and part-time share. */
export function jobLoss(plan: Plan, a: Assumptions, cfg: AppConfig, ctx: JobContext): Outcome {
  const now = plan.years[plan.start].age;
  const L = a.lossAge, then = a.then as Then, tier = (a.tier ?? 0) as Tier;
  const base = { ...a, partAge: plan.partAge, fullAge: plan.fullAge, partShare: plan.partShare, pensionAge: num(cfg, 'pension_planning_age', plan.pensionAge), spend: 0, costRise: 0, fall: 0 };
  const lump = redundancy(ctx.inputs, ctx.grossAnnual, L - now).net;
  return project(plan, base, cfg, {
    income: (age, fullPay, usual) => {
      if (age < L) return usual;
      if (then === 3) return 0;
      if (then === 2) return age < plan.fullAge ? fullPay * plan.partShare : 0;
      if (age === L) return then === 0 ? usual * 0.5 : 0;
      return usual;
    },
    extraSpend: (y) => (y.age >= L ? -tierCut(y, tier, ctx.inputs) : 0),
    lump: (age) => (age === L ? lump : 0),
    locked: { amount: ctx.locked, untilAge: ctx.lockedUntil },
  });
}

const num = (cfg: AppConfig, k: string, fb: number) => (Number.isFinite(toNumber(cfg.settings[k])) ? toNumber(cfg.settings[k]) : fb);

export interface JobCell {
  age: number;
  then: Then;
  atEnd: number;
  runsOut: number | null;
  shortBefore: number | null;
}

export function jobLossGrid(plan: Plan, a: Assumptions, cfg: AppConfig, ctx: JobContext, ages: number[]): JobCell[][] {
  return ages.map((age) => ([0, 1, 2, 3] as Then[]).map((then) => {
    const o = jobLoss(plan, { ...a, lossAge: age, then }, cfg, ctx);
    return { age, then, atEnd: o.atEnd, runsOut: o.runsOut, shortBefore: o.shortBefore };
  }));
}

/** Earliest job-loss age from which every later age still lasts to the end without running short before the locked money opens. */
export function safePoint(plan: Plan, a: Assumptions, cfg: AppConfig, ctx: JobContext, then: Then, ages: number[]): number | null {
  let safe: number | null = null;
  for (const age of [...ages].reverse()) {
    const o = jobLoss(plan, { ...a, lossAge: age, then }, cfg, ctx);
    if (o.runsOut != null || o.shortBefore != null) break;
    safe = age;
  }
  return safe;
}

/** Yearly pay before tax: the average of the last three actual months of field gross_pay × 12, else setting gross_annual_pay. */
export function grossAnnualPay(ledger: Ledger): number {
  const last = ledger.lastActual;
  if (last && ledger.has('gross_pay')) {
    const vals: number[] = [];
    for (let k = 0; k < 3; k++) {
      const i = last.year * 12 + last.month - 1 - k;
      const r = ledger.monthRow(Math.floor(i / 12), (i % 12) + 1);
      const v = r ? ledger.num('gross_pay', r.row) : NaN;
      if (Number.isFinite(v) && v > 0) vals.push(v);
    }
    if (vals.length) return (vals.reduce((a, b) => a + b, 0) / vals.length) * 12;
  }
  return num(ledger.data.config, 'gross_annual_pay', 0);
}

/** Locked savings at the last actual month (balance rows in group "locked"). */
export function lockedNow(ledger: Ledger): number {
  const last = ledger.lastActual;
  return last ? balanceAt(ledger, last)?.locked ?? 0 : 0;
}
