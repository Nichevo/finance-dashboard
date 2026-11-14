import { describe, expect, it } from 'vitest';
import { sampleWorkbook } from '../sample/sampleData';
import { actualNetWorth, NET_WORTH_ASSUMPTIONS, projectNetWorth } from './netWorth';
import { defaultsOf, overridesFromTable, sanitise } from './scenario';
import { toNumber, toTable } from '../data/types';

describe('toNumber', () => {
  it('parses money, brackets and percentages', () => {
    expect(toNumber('$1,234.50')).toBe(1234.5);
    expect(toNumber('(250)')).toBe(-250);
    expect(toNumber('5%')).toBeCloseTo(0.05);
    expect(toNumber('')).toBeNaN();
    expect(toNumber('n/a')).toBeNaN();
  });
});

describe('net worth', () => {
  const wb = sampleWorkbook();
  const actual = actualNetWorth(wb.Accounts);

  it('reads one point per sample month', () => {
    expect(actual).toHaveLength(24);
    expect(actual[0].month).toBe('2025-01');
  });

  it('with zero return, zero inflation and zero saving the projection is flat', () => {
    const a = { monthlySaving: 0, annualReturn: 0, inflation: 0, years: 2 };
    const p = projectNetWorth(actual, a);
    expect(p).toHaveLength(25);
    expect(p.at(-1)!.value).toBeCloseTo(actual.at(-1)!.value);
  });

  it('saving adds linearly when return and inflation are zero', () => {
    const a = { monthlySaving: 100, annualReturn: 0, inflation: 0, years: 1 };
    const p = projectNetWorth(actual, a);
    expect(p.at(-1)!.value - actual.at(-1)!.value).toBeCloseTo(1200);
  });

  it('a higher return scenario ends higher', () => {
    const base = defaultsOf(NET_WORTH_ASSUMPTIONS);
    const low = projectNetWorth(actual, { ...base, annualReturn: 0.02 });
    const high = projectNetWorth(actual, { ...base, annualReturn: 0.08 });
    expect(high.at(-1)!.value).toBeGreaterThan(low.at(-1)!.value);
  });
});

describe('scenario inputs', () => {
  it('reads defaults from an Assumptions tab and clamps to range', () => {
    const t = toTable('Assumptions', [['Key', 'Value'], ['annualReturn', '7%'], ['monthlySaving', '999999']]);
    const merged = sanitise(NET_WORTH_ASSUMPTIONS, { ...defaultsOf(NET_WORTH_ASSUMPTIONS), ...overridesFromTable(t) });
    expect(merged.annualReturn).toBeCloseTo(0.07);
    expect(merged.monthlySaving).toBe(5000);
  });
});
