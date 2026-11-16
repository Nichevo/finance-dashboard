import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { sampleHoldings } from '../sample/sampleHoldings';
import { retirementPlan, sampleSheet } from '../sample/sampleSheet';
import { project, readPlan, whatIfDefs } from './future';
import type { JobContext } from './jobloss';
import { jobLoss, jobLossDefs, jobLossGrid, readInputs, redundancy, safePoint, tierCut } from './jobloss';
import { defaultsOf } from './scenario';

const cfg = parseConfig(sampleSheet().AppConfig);
const plan = readPlan(retirementPlan(), cfg, new Date('2026-06-01T00:00:00Z'))!;
const inputs = readInputs(sampleHoldings()['Scenario inputs']);
const ctx: JobContext = { grossAnnual: 120000, locked: 100000, lockedUntil: 65, inputs };
const base = defaultsOf(jobLossDefs(plan, cfg));

describe('job loss inputs', () => {
  it('reads the key/value rows', () => {
    expect(inputs).toMatchObject({ rd_years: 8, rd_cap: 20, rd_tax: 0.33, lean_food: 0.8 });
  });
  it('works out redundancy, capped, with notice and leave', () => {
    const r = redundancy(inputs, 52000);
    expect(r.weeks).toBe(4 + 2 * 7 + 4 + 2);
    expect(r.gross).toBe(1000 * 24);
    expect(r.net).toBeCloseTo(24000 * 0.67);
    expect(redundancy(inputs, 52000, 20).weeks).toBe(20 + 6);
  });
  it('cuts spending more under lean than the cheaper option', () => {
    const y = plan.years[plan.start + 12];
    expect(tierCut(y, 0, inputs)).toBe(0);
    expect(tierCut(y, 1, inputs)).toBeGreaterThan(0);
    expect(tierCut(y, 2, inputs)).toBeGreaterThan(tierCut(y, 1, inputs));
  });
});

describe('job loss scenarios', () => {
  it('is worse with no more work than going back after 6 months', () => {
    const none = jobLoss(plan, { ...base, lossAge: 45, then: 3 }, cfg, ctx).atEnd;
    const back = jobLoss(plan, { ...base, lossAge: 45, then: 0 }, cfg, ctx).atEnd;
    const year = jobLoss(plan, { ...base, lossAge: 45, then: 1 }, cfg, ctx).atEnd;
    const part = jobLoss(plan, { ...base, lossAge: 45, then: 2 }, cfg, ctx).atEnd;
    expect(back).toBeGreaterThan(year);
    expect(year).toBeGreaterThan(part);
    expect(part).toBeGreaterThan(none);
  });
  it('lean spending helps', () => {
    const at = (tier: number) => jobLoss(plan, { ...base, lossAge: 45, then: 3, tier }, cfg, ctx).atEnd;
    expect(at(2)).toBeGreaterThan(at(1));
    expect(at(1)).toBeGreaterThan(at(0));
  });
  it('flags running short while savings are locked', () => {
    const o = jobLoss(plan, { ...base, lossAge: 41, then: 3, tier: 0, ret: 0.03 }, cfg, { ...ctx, locked: 240000 });
    expect(o.shortBefore).not.toBeNull();
    expect(o.shortBefore!).toBeLessThan(65);
  });
  it('finds the safe point and builds the grid', () => {
    const ages = [42, 45, 48, 50, 52, 54];
    const safe = safePoint(plan, base, cfg, ctx, 3, ages);
    if (safe != null) {
      for (const a of ages.filter((x) => x >= safe)) {
        const o = jobLoss(plan, { ...base, lossAge: a, then: 3 }, cfg, ctx);
        expect(o.runsOut).toBeNull();
      }
    }
    const g = jobLossGrid(plan, base, cfg, ctx, ages);
    expect(g).toHaveLength(6);
    expect(g[0]).toHaveLength(4);
  });
});

describe('partner income switch', () => {
  it('adds the partner income back to spending when switched off', () => {
    const grid = retirementPlan().map((r, i) => [...r, i === 0 ? 'Partner income' : '5000']);
    const c = parseConfig([...sampleSheet().AppConfig, ['setting', 'plan_columns', '', '', '', '', '', '', '', `${cfg.settings.plan_columns}; partner_income=Partner income`]]);
    const p = readPlan(grid, c, new Date('2026-06-01T00:00:00Z'))!;
    const defs = whatIfDefs(p, c);
    expect(defs.some((d) => d.key === 'partner')).toBe(true);
    const a = defaultsOf(defs);
    expect(project(p, { ...a, partner: 0 }, c).atEnd).toBeLessThan(project(p, a, c).atEnd);
  });
});
