import { describe, expect, it } from 'vitest';
import type { PriceHistory } from './price';
import { basket, closeness, outOfStep, pairsOutOfStep, sectorFund, step, stepText, together } from './comove';

/** Weekly closes from 2025-01-06 (a Monday), built from weekly returns. */
function line(returns: number[], symbol = 'X'): PriceHistory {
  const s = Date.UTC(2025, 0, 6), dates: string[] = [], closes: number[] = [100];
  dates.push('2025-01-06');
  returns.forEach((r, i) => { dates.push(new Date(s + (i + 1) * 7 * 864e5).toISOString().slice(0, 10)); closes.push(closes[i] * (1 + r)); });
  return { symbol, currency: 'NZD', dates, closes };
}
const wave = (n: number, k = 1) => Array.from({ length: n }, (_, i) => 0.02 * Math.sin(i * 1.7) * k);

describe('moving together', () => {
  it('measures correlation and beta from weekly returns', () => {
    const m = wave(80), tg = together(line(m.map((x, i) => 2 * x + 0.001 * Math.cos(i))), line(m))!;
    expect(tg.weeks).toBe(80);
    expect(tg.corr).toBeGreaterThan(0.95);
    expect(tg.beta).toBeCloseTo(2, 1);
    expect(together(line(wave(20)), line(wave(20)))).toBeNull();
  });
  it('flags an unusual latest gap only for lines that usually move together', () => {
    const m = wave(80);
    const a = m.map((x, i) => x + 0.002 * Math.cos(i * 3));
    a[79] = m[79] - 0.08; // the share fell 8% more than the market explains in the last week
    const s = outOfStep(together(line(a), line(m)), 1)!;
    expect(s.unusual).toBe(true);
    expect(s.gap).toBeLessThan(-0.07);
    expect(s.rank).toBe(1);
    const calm = outOfStep(together(line(m.map((x, i) => x + 0.002 * Math.cos(i * 3))), line(m)), 4)!;
    expect(calm.unusual).toBe(false);
    const unrelated = together(line(wave(80).map((_, i) => 0.02 * Math.cos(i * 2.9))), line(m));
    expect(outOfStep(unrelated, 1)).toBeNull();
  });
  it('builds a sector basket, names closeness and finds sector funds', () => {
    const b = basket([line([0.1, 0.1, ...wave(30)]), line([0, 0, ...wave(30)]), null])!;
    expect(b.closes[0]).toBe(100);
    expect(b.closes[1]).toBeCloseTo(105);
    expect(basket([line(wave(30))])).toBeNull();
    expect(closeness(0.85)).toBe('very closely');
    expect(closeness(0.3)).toBe('hardly');
    expect(sectorFund('Health care')).toBe('XLV');
    expect(sectorFund('Information technology')).toBe('XLK');
    expect(sectorFund('Utilities')).toBe('XLU');
    expect(sectorFund('Unknown')).toBe('');
  });
});

describe('out-of-step wording', () => {
  it('describes the most unusual period', () => {
    const m = wave(80);
    const a = m.map((x, i) => x + 0.002 * Math.cos(i * 3));
    a[79] = m[79] - 0.08;
    const s = step('Health care peers', together(line(a), line(m)))!;
    const txt = stepText(s)!;
    expect(txt.span).toBe('month'); // both are the biggest ever: the month wins a tie
    expect(txt.text).toMatch(/^Out of step this month: (down|up) \d+\.\d% while Health care peers (rose|fell) \d+\.\d%\. It usually moves very closely with them; its biggest gap/);
    expect(stepText(step('x', together(line(m.map((x, i) => x + 0.002 * Math.cos(i * 3))), line(m))))).toBeNull();
    expect(stepText(null)).toBeNull();
  });
});

describe('sector pairs', () => {
  it('lists close pairs that split', () => {
    const m = wave(60);
    const fin = m.map((x, i) => x + 0.002 * Math.cos(i * 3)), ind = m.map((x, i) => x + 0.002 * Math.sin(i * 5));
    fin[59] = 0.02; ind[59] = -0.02;
    const other = m.map((_, i) => 0.02 * Math.cos(i * 2.9));
    const p = pairsOutOfStep([{ label: 'Financials', h: line(fin) }, { label: 'Industrials', h: line(ind) }, { label: 'Energy', h: line(other) }], 2);
    expect(p).toHaveLength(1);
    expect(p[0].text).toMatch(/^Financials and industrials usually move very closely together \(0\.\d\d\) but split this (week|month): \+/);
  });
});
