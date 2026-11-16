/**
 * Plan check: the yearly plan re-run on its own terms (its own return, no
 * inflation adjustment, its own pension age), then with one assumption
 * changed at a time, to show which ones the plan leans on.
 *
 * Pure function of the plan, settings, the reference figures and the recent
 * gap between what you spend and the plan's spending model.
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Outcome, Plan } from './future';
import { hasPartnerIncome, project } from './future';
import type { Reference } from './reference';
import type { Assumptions } from './scenario';

export interface CheckCase {
  key: string;
  label: string;
  detail: string;
  outcome: Outcome;
}

export interface PlanCheck {
  /** The plan's own return, used as it is. */
  planReturn: number;
  base: Assumptions;
  cases: CheckCase[];
  /** Average yearly growth of the plan's spending over the years after now. */
  spendGrowth: number;
  /** Years between part-time and the locked-savings age (bridge years), or 0. */
  bridgeYears: number;
  lockedAge: number;
}

export interface CheckInputs {
  /** Average yearly overspend against the plan's model in recent years (may be negative), or null. */
  spendGap: number | null;
  /** First year the plan's spending is its own model rather than your sheet's forecast. */
  modelFrom: number;
}

export function planCheck(plan: Plan, cfg: AppConfig, ref: Reference, inp: CheckInputs): PlanCheck {
  const s = (k: string) => toNumber(cfg.settings[k]);
  const pick = (...xs: number[]) => xs.find((x) => Number.isFinite(x)) as number;
  const drag = pick(s('fif_drag'), 0.014);
  const planReturn = pick(ref.num('plan_return'), s('plan_return'), 0.06);
  const yourReturn = pick(s('whatif_return'), 0.08);
  const planningPension = pick(ref.num('pension_age_plan'), s('pension_planning_age'), plan.pensionAge);
  const stress = pick(ref.num('cost_stress'), 0.015);
  const fall = Math.abs(pick(ref.num('severe_fall'), -0.4));
  const lockedAge = pick(s('locked_until_age'), ref.num('ks_age'), 65);

  // The plan's own terms: its own return as it is, nothing taken off for tax drag or inflation.
  const own: AppConfig = { ...cfg, settings: { ...cfg.settings, fif_drag: '0' } };
  const base: Assumptions = {
    ret: planReturn, inflation: 0, partAge: plan.partAge, fullAge: plan.fullAge, partShare: plan.partShare,
    pensionAge: plan.pensionAge, spend: 0, costRise: 0, fall: 0, inherit: 1, ...(hasPartnerIncome(plan) ? { partner: 1 } : {}),
  };
  const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
  const run = (over: Partial<Assumptions>, opts = {}) => project(plan, { ...base, ...over } as Assumptions, own, opts);
  const cases: CheckCase[] = [
    { key: 'asis', label: 'As the plan has it', detail: `${pct(planReturn)} return, pension from ${plan.pensionAge}`, outcome: run({}) },
    { key: 'noinherit', label: 'No inheritances', detail: 'Leave out every inheritance', outcome: run({ inherit: 0 }) },
  ];
  if (inp.spendGap != null && Math.abs(inp.spendGap) >= 500) {
    const gap = inp.spendGap;
    cases.push({
      key: 'gap',
      label: gap > 0 ? 'Spending as you do now' : 'Spending as you do now (less)',
      detail: `${gap > 0 ? '+' : '−'}$${Math.round(Math.abs(gap) / 100) * 100} a year on the model, your recent gap`,
      outcome: run({}, { extraSpend: (y: { year: number }) => (y.year >= inp.modelFrom ? gap : 0) }),
    });
  }
  if (planningPension !== plan.pensionAge) {
    cases.push({ key: 'pension', label: `Pension from ${planningPension}`, detail: `Instead of ${plan.pensionAge}`, outcome: run({ pensionAge: planningPension }) });
  }
  cases.push(
    { key: 'costs', label: 'Costs rise faster', detail: `Spending grows ${pct(stress)} a year faster`, outcome: run({ costRise: stress }) },
    { key: 'fall', label: 'Market fall at part-time', detail: `${pct(fall)} fall the year you go part-time`, outcome: run({ fall }) },
  );
  if (yourReturn - drag > planReturn) {
    cases.push({ key: 'return', label: `Your usual ${pct(yourReturn)} return`, detail: `Less ${pct(drag)} tax drag, instead of the plan's ${pct(planReturn)}`, outcome: run({ ret: yourReturn - drag }) });
  }

  const ahead = plan.years.slice(plan.start).filter((y) => y.expenses > 0 && y.year >= inp.modelFrom);
  const spendGrowth = ahead.length > 1 ? (ahead[ahead.length - 1].expenses / ahead[0].expenses) ** (1 / (ahead.length - 1)) - 1 : NaN;
  return { planReturn, base, cases, spendGrowth, bridgeYears: Math.max(0, lockedAge - plan.partAge), lockedAge };
}
