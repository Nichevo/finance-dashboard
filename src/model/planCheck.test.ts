import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { referenceTab, retirementPlan, sampleSheet } from '../sample/sampleSheet';
import { readPlan } from './future';
import { planCheck } from './planCheck';
import { readReference } from './reference';

const cfg = parseConfig(sampleSheet().AppConfig);
const plan = readPlan(retirementPlan(), cfg, new Date('2026-06-01T00:00:00Z'))!;
const ref = readReference(referenceTab());

describe('plan check', () => {
  const check = planCheck(plan, cfg, ref, { spendGap: 8000, modelFrom: 2028 });
  const at = (k: string) => check.cases.find((c) => c.key === k)!.outcome;

  it("reproduces the plan's own balance column first", () => {
    for (const age of [50, 60, 70, 80]) {
      const sheet = plan.years.find((y) => y.age === age)!.balance;
      expect(Math.abs(at('asis').path.find((p) => p.age === age)!.balance / sheet - 1)).toBeLessThan(0.0005);
    }
  });

  it('changes one thing at a time, each the right way', () => {
    const base = at('asis').atEnd;
    expect(at('noinherit').atEnd).toBeLessThan(base);
    expect(at('gap').atEnd).toBeLessThan(base);
    expect(at('costs').atEnd).toBeLessThan(base);
    expect(at('fall').atEnd).toBeLessThan(base);
    expect(at('return').atEnd).toBeGreaterThan(base);
    expect(at('inflation').atEnd).toBeLessThan(at('return').atEnd);
    // The pension age matches the plan here, so there is no pension case.
    expect(check.cases.some((c) => c.key === 'pension')).toBe(false);
  });

  it('adds the spending gap only from the year the model takes over', () => {
    const asis = at('asis').path, gap = at('gap').path;
    const i = asis.findIndex((p) => p.age === 41); // 2027
    expect(gap[i].spending).toBe(asis[i].spending);
    expect(gap[i + 1].spending - asis[i + 1].spending).toBeCloseTo(8000);
  });

  it('leaves out a small gap and adds a pension case when the planning age differs', () => {
    const other = parseConfig([...sampleSheet().AppConfig, ['setting', 'pension_age', '', '', '', '', '', '', '', '70']]);
    const p2 = readPlan(retirementPlan(), other, new Date('2026-06-01T00:00:00Z'))!;
    const c = planCheck(p2, other, ref, { spendGap: 200, modelFrom: 2028 });
    expect(c.cases.some((x) => x.key === 'gap')).toBe(false);
    expect(c.cases.find((x) => x.key === 'pension')!.label).toBe('Pension from 67');
    expect(c.spendGrowth).toBeCloseTo(0.005, 4);
    expect(c.bridgeYears).toBe(10);
  });
});
