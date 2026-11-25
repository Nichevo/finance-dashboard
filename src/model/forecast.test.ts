import { describe, expect, it } from 'vitest';
import type { Financials } from './company';
import { forecast, forecastDefs, history, LONG_RUN_GROWTH } from './forecast';
import { defaultsOf } from './scenario';

// FAKE company: revenue doubles over 5 years, 20% profit margin, 15% free cash flow margin, 100 shares falling 2% a year.
const fin: Financials = {
  currency: 'USD',
  years: [0, 1, 2, 3, 4, 5].map((t) => {
    const revenue = 1000 * 2 ** (t / 5);
    const shares = 100 * 0.98 ** t;
    return { year: 2020 + t, revenue, netIncome: revenue * 0.2, freeCashFlow: revenue * 0.15, eps: (revenue * 0.2) / shares };
  }),
};

describe('company forecast', () => {
  it('starts the sliders from the company history', () => {
    const h = history(fin, 40);
    expect(h.growth).toBeCloseTo(2 ** 0.2 - 1, 6);
    expect(h.netMargin).toBeCloseTo(0.2);
    expect(h.fcfMargin).toBeCloseTo(0.15);
    expect(h.shareChange).toBeCloseTo(-0.02, 6);
    expect(h.pe).toBeCloseTo(40 / fin.years[5].eps!);
    const d = defaultsOf(forecastDefs(h));
    expect(d.growth).toBeCloseTo(0.15);
    expect(d.shareChange).toBeCloseTo(-0.02);
  });
  it('grows revenue, keeps margins and works out EPS and a price', () => {
    const fc = forecast(fin, { years: 2, growth: 0.1, fade: 0, netMargin: 0.2, fcfMargin: 0.1, shareChange: 0, pe: 20 }, 50)!;
    expect(fc.years.map((y) => y.year)).toEqual([2026, 2027]);
    expect(fc.years[1].revenue).toBeCloseTo(2000 * 1.21);
    expect(fc.years[1].netIncome).toBeCloseTo(2000 * 1.21 * 0.2);
    const shares = 100 * 0.98 ** 5;
    expect(fc.years[1].eps).toBeCloseTo((2000 * 1.21 * 0.2) / shares);
    expect(fc.price).toBeCloseTo(fc.years[1].eps! * 20);
    expect(fc.yearly).toBeCloseTo((fc.price! / 50) ** 0.5 - 1);
  });
  it('slows growth to long-run growth by the last year when asked', () => {
    const fc = forecast(fin, { years: 5, growth: 0.2, fade: 1, netMargin: 0.2, fcfMargin: 0.1, shareChange: 0, pe: 20 })!;
    expect(fc.years[0].growth).toBeCloseTo(0.2);
    expect(fc.years[4].growth).toBeCloseTo(LONG_RUN_GROWTH);
    expect(fc.yearly).toBeNull();
  });
  it('gives no price without positive earnings per share', () => {
    const fc = forecast(fin, { years: 3, growth: 0.05, fade: 0, netMargin: -0.1, fcfMargin: 0, shareChange: 0, pe: 20 }, 50)!;
    expect(fc.price).toBeNull();
    expect(forecast({ currency: 'USD', years: [] }, defaultsOf(forecastDefs(history({ currency: 'USD', years: [] }))))).toBeNull();
  });
});
