import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { retirementPlan, sampleSheet } from '../sample/sampleSheet';
import { outcomeGrid, project, readPlan, whatIfDefs, withFit } from './future';
import { defaultsOf } from './scenario';

const cfg = parseConfig(sampleSheet().AppConfig);
const today = new Date('2026-06-01T00:00:00Z');

describe('retirement plan', () => {
  const plan = readPlan(retirementPlan(), cfg, today)!;
  it('works out the plan settings from its income column', () => {
    expect(plan.years[plan.start].age).toBe(40);
    expect(plan.partAge).toBe(55);
    expect(plan.fullAge).toBe(60);
    expect(plan.partShare).toBeCloseTo(0.3, 3);
    expect(plan.incomeGrowth).toBeCloseTo(0.01, 4);
    expect(plan.pension).toBe(20000);
    expect(plan.pensionAge).toBe(67);
    expect(plan.years.every((y) => Math.abs(y.other) < 2)).toBe(true);
  });

  it('reproduces the sheet when run with its own settings', () => {
    const a = { ...defaultsOf(whatIfDefs(plan)), ret: 0.06, inflation: 0, partAge: 55, fullAge: 60, partShare: plan.partShare, pensionAge: 67 };
    const o = project({ ...plan, fit: [] }, a, cfg);
    for (const age of [50, 58, 60, 62, 70, 80]) {
      const sheet = plan.years.find((y) => y.age === age)!.balance;
      expect(Math.abs(o.path.find((p) => p.age === age)!.balance / sheet - 1)).toBeLessThan(0.0005);
    }
  });

  it('reproduces a sheet that has the balance at the end of each year', () => {
    const years = plan.years.map((y) => ({ ...y }));
    const left = (y: (typeof years)[number]) => y.income + y.pension + y.inheritance - y.expenses + y.other - y.added;
    // What was added in the first year is in its balance already.
    for (let i = plan.start + 1; i < years.length; i++) years[i].balance = years[i - 1].balance * 1.06 + years[i].added + left(years[i - 1]);
    const a = { ...defaultsOf(whatIfDefs(plan)), ret: 0.06, inflation: 0, partAge: 55, fullAge: 60, partShare: plan.partShare, pensionAge: 67 };
    const path = (atYearEnd: boolean) => project({ ...plan, years, atYearEnd, fit: [] }, a, cfg).path;
    // Two years before retirement, it starts to hold a reserve.
    const working = path(true).filter((p) => p.age <= 58);
    expect(working.length).toBeGreaterThan(15);
    working.forEach((p, i) => expect(Math.abs(p.balance / years[plan.start + i].balance - 1)).toBeLessThan(0.0005));
    expect(path(false)[1].balance - path(true)[1].balance).toBeCloseTo(years[plan.start].added - years[plan.start + 1].added, 6);
  });

  /** A plan with things in it that no column tells: a dear year, better years later on, and one that runs out. */
  const odd = (spend: number) => {
    const years = plan.years.map((y) => ({ ...y }));
    for (let i = plan.start + 1; i < years.length; i++) {
      const [y, k] = [years[i - 1], i - plan.start];
      years[i].balance = y.balance * (k > 20 ? 1.07 : 1.05) + y.income + y.pension + y.inheritance - y.expenses * spend + y.other - (k === 3 ? 9000 : 0);
    }
    return withFit({ ...plan, years }, cfg);
  };

  it('has the plan’s own balances as long as nothing is changed', () => {
    for (const p of [plan, odd(1), odd(2.2)]) {
      const o = project(p, defaultsOf(whatIfDefs(p)), cfg);
      o.path.forEach((x, i) => expect(x.balance).toBeCloseTo(p.years[p.start + i].balance, 4));
      expect(o.runsOut).toBe(p.years.slice(p.start).find((y) => y.balance < 0)?.age ?? null);
    }
    expect(project(odd(2.2), defaultsOf(whatIfDefs(plan)), cfg).runsOut).not.toBeNull();
  });

  it('finds the return that the plan goes by', () => {
    expect([plan.ret, odd(1).ret]).toEqual([0.06, 0.05]);
    expect(plan.fit.every((n) => Math.abs(n) < 100)).toBe(true);
    // Without a year to go by, it is the setting.
    const one = { ...plan, start: plan.years.length - 1 };
    expect(withFit(one, { ...cfg, settings: { ...cfg.settings, plan_return: '0.055' } }).ret).toBe(0.055);
  });

  it('keeps what only the plan knows under every what-if', () => {
    const p = odd(1);
    const at = (q: typeof p, over: object) => project(q, { ...defaultsOf(whatIfDefs(q)), ...over }, cfg).path[4].balance;
    const without = { ...p, fit: p.fit.map((n, i) => (i === 2 ? n + 9000 : n)) };
    expect(at(without, {}) - at(p, {})).toBeCloseTo(9000 * 1.05, 4);
    expect(at(without, { ret: 0.08 }) - at(p, { ret: 0.08 })).toBeCloseTo(9000 * 1.08, 4);
  });

  it('responds to the what-if inputs', () => {
    const base = defaultsOf(whatIfDefs(plan));
    const at = (over: object) => project(plan, { ...base, ...over }, cfg).atEnd;
    expect(at({ ret: 0.1 })).toBeGreaterThan(at({ ret: 0.06 }));
    expect(at({ inflation: 0.03 })).toBeLessThan(at({}));
    expect(at({ fullAge: 65 })).toBeGreaterThan(at({ fullAge: 58 }));
    expect(at({ spend: 0.2 })).toBeLessThan(at({ spend: 0 }));
    expect(at({ fall: 0.4 })).toBeLessThan(at({ fall: 0 }));
    expect(at({ inherit: 0 })).toBeLessThan(at({ inherit: 1 }));
    expect(at({ pensionAge: 70 })).toBeLessThan(at({ pensionAge: 65 }));
  });

  it('reports when the money runs out', () => {
    const o = project(plan, { ...defaultsOf(whatIfDefs(plan)), ret: 0.03, spend: 0.3, partAge: 45, fullAge: 46 }, cfg);
    expect(o.runsOut).not.toBeNull();
    expect(o.atEnd).toBeLessThan(0);
  });

  it('builds a grid and skips impossible pairs', () => {
    const g = outcomeGrid(plan, defaultsOf(whatIfDefs(plan)), cfg, 'partAge', [50, 58], 'fullAge', [55, 60]);
    expect(g[1][0].skip).toBe(true);
    expect(g[0][1].atEnd).toBeGreaterThan(g[0][0].atEnd);
  });

  it('needs the age, expenses and investments columns', () => {
    expect(readPlan([['x'], ['1']], cfg, today)).toBeNull();
  });
});
