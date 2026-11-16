import { describe, expect, it } from 'vitest';
import { buildLedger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { referenceTab, sampleSheet } from '../sample/sampleSheet';
import { readReference } from './reference';
import { annualise, chain, investReturns } from './returns';

const load = () => loadSheet(gridSource(sampleSheet()), () => new Date('2026-10-05T00:00:00Z'), () => gridSource(sampleHoldings()));

describe('reference figures', () => {
  it('reads key rows, percentages as fractions', () => {
    const ref = readReference(referenceTab());
    expect(ref.num('ks_payroll_rate')).toBeCloseTo(0.05);
    expect(ref.num('severe_fall')).toBeCloseTo(-0.4);
    expect(ref.num('CPI_2024')).toBeCloseTo(0.025);
    expect(ref.text('pension_age_plan')).toBe('67');
    expect(Number.isNaN(ref.num('nope'))).toBe(true);
    expect(ref.rows[0]).toMatchObject({ figure: 'Pension age (law)', group: 'Retirement' });
  });
});

describe('returns over time', () => {
  it('chains and annualises', () => {
    expect(chain([0.1, -0.1])).toBeCloseTo(-0.01);
    expect(annualise(0.21, 24)).toBeCloseTo(0.1);
  });

  it('works out monthly returns on last month plus half of what was added', async () => {
    const data = await load();
    const l = buildLedger(data);
    const r = investReturns(l, readReference(data.datasets.reference))!;
    const m = r.months[5];
    const i = l.months.findIndex((x) => x.year === m.year && x.month === m.month);
    const row = l.months[i].row, prev = l.months[i - 1].row;
    const base = l.num('fund_a', prev) + l.num('fund_b', prev) + l.num('retirement', prev) + l.num('invest_addition', row) / 2;
    expect(m.raw).toBeCloseTo(l.num('invest_growth', row) / base);
    expect(m.adjusted).toBeCloseTo((l.num('invest_growth', row) - l.num('gross_pay', row) * 0.05) / base);
    // The last month is the last actual one.
    expect(r.months[r.months.length - 1]).toMatchObject({ year: 2026, month: 9 });
  });

  it('takes payroll contributions out, so adjusted is below raw', async () => {
    const data = await load();
    const r = investReturns(buildLedger(data), readReference(data.datasets.reference))!;
    expect(r.payrollRate).toBeCloseTo(0.05);
    expect(r.annualAdjusted).toBeLessThan(r.annualRaw);
  });

  it('chains years, takes off inflation and finds the worst fall', async () => {
    const data = await load();
    const r = investReturns(buildLedger(data), readReference(data.datasets.reference))!;
    const y2024 = r.years.find((y) => y.year === 2024)!;
    expect(y2024.months).toBe(12);
    expect(y2024.inflation).toBeCloseTo(0.025);
    expect(y2024.real).toBeCloseTo((1 + y2024.adjusted) / 1.025 - 1);
    const y2026 = r.years.find((y) => y.year === 2026)!;
    expect(y2026.months).toBe(9);
    expect(y2026.inflation).toBeCloseTo(1.03 ** 0.75 - 1);
    expect(r.growth.length).toBe(r.months.length);
    if (r.worst) {
      expect(r.worst.depth).toBeLessThan(0);
      expect(r.worst.trough > r.worst.peak).toBe(true);
    }
    expect(r.volatility).toBeGreaterThan(0);
  });

  it('gives each platform with an added column its own return', async () => {
    const data = await load();
    const r = investReturns(buildLedger(data), readReference(data.datasets.reference))!;
    expect(r.platforms.map((p) => p.key).sort()).toEqual(['fund_a', 'fund_b', 'retirement']);
    const ret = r.platforms.find((p) => p.key === 'retirement')!;
    // The retirement fund grows by its payroll contributions plus about 0.4% a month of other growth.
    expect(ret.annual).toBeGreaterThan(0);
    expect(ret.months).toBeGreaterThanOrEqual(30);
  });
});
