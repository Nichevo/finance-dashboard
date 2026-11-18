/**
 * "Can I afford it?": a one-off purchase and/or a new regular cost run through
 * the Future what-if, compared with the same settings without it.
 * All amounts are in today's dollars.
 */
import type { AppConfig } from '../config/appConfig';
import type { Outcome, Plan, SimOptions } from './future';
import { project } from './future';
import type { Assumptions } from './scenario';

export interface Purchase {
  /** Paid now, out of investments. */
  oneOff: number;
  /** A new cost each month. */
  monthly: number;
  /** For how many years the monthly cost lasts; 0 = for good. */
  years: number;
}

export interface Affordability {
  before: Outcome;
  after: Outcome;
  /** How much less there is at the end of the plan. */
  costAtEnd: number;
  /** Earliest full-retirement age at which the money still lasts, without and with the purchase. */
  earliest: { before: number | null; after: number | null };
  /** The plan's own full-retirement age (the what-if setting) still works with the purchase. */
  stillWorks: boolean;
}

export function purchaseOptions(plan: Plan, p: Purchase): SimOptions {
  const now = plan.years[plan.start].age;
  return {
    extraSpend: (_y, t) => (p.years > 0 && t >= p.years ? 0 : Math.max(0, p.monthly) * 12),
    lump: (age) => (age === now ? -Math.max(0, p.oneOff) : 0),
  };
}

/** Earliest full-retirement age (part-time no later than it) where the money lasts to the end of the plan. */
export function earliestRetirement(plan: Plan, a: Assumptions, cfg: AppConfig, opts: SimOptions = {}): number | null {
  const now = plan.years[plan.start].age;
  const last = plan.years[plan.years.length - 1].age;
  for (let age = now + 1; age <= Math.min(72, last); age++) {
    const o = project(plan, { ...a, fullAge: age, partAge: Math.min(a.partAge, age) }, cfg, opts);
    if (o.runsOut == null) return age;
  }
  return null;
}

export function affordability(plan: Plan, a: Assumptions, cfg: AppConfig, p: Purchase): Affordability {
  const opts = purchaseOptions(plan, p);
  const before = project(plan, a, cfg);
  const after = project(plan, a, cfg, opts);
  return {
    before, after,
    costAtEnd: before.atEnd - after.atEnd,
    earliest: { before: earliestRetirement(plan, a, cfg), after: earliestRetirement(plan, a, cfg, opts) },
    stillWorks: after.runsOut == null,
  };
}
