/**
 * NZ Super (the state pension): today's rates from the Reference tab, what the
 * yearly plan assumes, and the Future what-if re-run with other pension ages
 * and amounts. All amounts are yearly, after tax, in today's dollars.
 *
 * Reference keys (all optional; percentages as usual, amounts as numbers):
 *   nzs_age             age it starts by law (default 65)
 *   nzs_single_alone    yearly after tax, single living alone
 *   nzs_single_sharing  yearly after tax, single sharing
 *   nzs_couple          yearly after tax for a couple who both qualify (combined)
 *   nzs_couple_each     yearly after tax for each partner (also the rate when only one qualifies)
 *   nzs_residency       text, e.g. "10 years since age 20, rising to 20 by 2042"
 * Each row's "As at" is shown with it.
 */
import type { AppConfig } from '../config/appConfig';
import type { Outcome, Plan } from './future';
import { project } from './future';
import type { Reference } from './reference';
import type { Assumptions } from './scenario';

export interface PensionRate {
  key: string;
  label: string;
  yearly: number;
  fortnightly: number;
  asAt: string;
}

export interface PensionCase {
  key: string;
  label: string;
  /** Yearly pension in this case. */
  yearly: number;
  age: number;
  outcome: Outcome;
}

export interface PensionView {
  lawAge: number;
  /** Age the what-if starts the pension. */
  age: number;
  /** Year that age is reached, from the plan. */
  year: number | null;
  /** What the plan assumes a year. */
  planYearly: number;
  rates: PensionRate[];
  /** The rate closest to what the plan assumes. */
  closest: PensionRate | null;
  /** Years of pension to the end of the plan, and their total. */
  years: number;
  total: number;
  cases: PensionCase[];
  residency: string;
}

const RATES: [string, string][] = [
  ['nzs_single_alone', 'Single, living alone'],
  ['nzs_single_sharing', 'Single, sharing'],
  ['nzs_couple', 'Couple, both qualify (together)'],
  ['nzs_couple_each', 'Couple, each (or only one qualifies)'],
];

export function readRates(ref: Reference): PensionRate[] {
  return RATES.flatMap(([key, label]) => {
    const yearly = ref.num(key);
    if (!Number.isFinite(yearly) || yearly <= 0) return [];
    const row = ref.rows.find((r) => r.key.toLowerCase() === key);
    return [{ key, label, yearly, fortnightly: yearly / 26, asAt: row?.asAt ?? '' }];
  });
}

export function pensionView(plan: Plan, a: Assumptions, cfg: AppConfig, ref: Reference): PensionView {
  const law = ref.num('nzs_age');
  const lawAge = Number.isFinite(law) ? law : 65;
  const rates = readRates(ref);
  const planYearly = plan.pension;
  const closest = rates.length
    ? [...rates].sort((x, y) => Math.abs(x.yearly - planYearly) - Math.abs(y.yearly - planYearly))[0]
    : null;
  const age = a.pensionAge;
  const last = plan.years[plan.years.length - 1].age;
  const years = Math.max(0, last - age + 1);
  const yearRow = plan.years.find((y) => y.age === age);

  const run = (key: string, label: string, yearly: number, at: number): PensionCase => ({
    key, label, yearly, age: at, outcome: project({ ...plan, pension: yearly }, { ...a, pensionAge: at }, cfg),
  });
  const cases: PensionCase[] = [run('plan', 'As the plan assumes', planYearly, age)];
  for (const later of [67, 68]) if (later > age && later <= last) cases.push(run(`age${later}`, `Starting at ${later} instead`, planYearly, later));
  for (const r of rates) if (Math.abs(r.yearly - planYearly) > 1) cases.push(run(r.key, `Today's rate: ${r.label.toLowerCase()}`, r.yearly, age));
  cases.push(run('cut', '20% less (rules tightened)', planYearly * 0.8, age));
  cases.push(run('none', 'No pension at all', 0, age));

  return {
    lawAge, age, year: yearRow && Number.isFinite(yearRow.year) ? yearRow.year : null,
    planYearly, rates, closest, years, total: years * planYearly, cases,
    residency: ref.text('nzs_residency'),
  };
}
