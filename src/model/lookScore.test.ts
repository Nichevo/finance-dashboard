import { describe, expect, it } from 'vitest';
import type { Analysts } from './analysts';
import type { Check } from './company';
import type { PeBand } from './glance';
import type { PriceHistory } from './price';
import type { LookParts, LookRecord } from './lookScore';
import { LOOK_DEFS, direction, fresh, lookRef, lookUniverse, lookParts, lookTotal, monthChange, outlookPart, qualityPart, ranked, sectorLooks, trendPart, valuePart, yearChange } from './lookScore';

/** Daily closes from 2025-01-01 growing by `daily` each day. */
function line(days: number, daily: number, start = 100): PriceHistory {
  const s = Date.UTC(2025, 0, 1), dates: string[] = [], closes: number[] = [];
  for (let i = 0; i < days; i++) { dates.push(new Date(s + i * 864e5).toISOString().slice(0, 10)); closes.push(start * (1 + daily) ** i); }
  return { symbol: 'X', currency: 'NZD', dates, closes };
}
const band = (rank: number, now = 20): PeBand => ({ dates: [], pe: [], now, median: 22, low: 16, high: 30, rank, years: 10 });
const chk = (pass: (boolean | null)[]): Check[] => pass.map((p, i) => ({ area: 'health', label: `c${i}`, pass: p, detail: '' }));
const an = (mean: number | null, surprises: number[] = [], count = 6): Analysts => ({
  low: null, mean, high: null, count, currency: 'NZD', rating: null, ratingKey: '', trend: null, source: 'Company figures',
  beats: surprises.map((s, i) => ({ period: `Q${i}`, actual: 1 + s, estimate: 1, surprise: s })),
});

describe('look score parts', () => {
  it('scores value from where the P/E sits in its own range', () => {
    expect(valuePart(null)).toBeNull();
    expect(valuePart(band(0))!.score).toBe(25);
    expect(valuePart(band(1))!.score).toBe(0);
    expect(valuePart(band(0.3))!.score).toBe(17.5);
    expect(valuePart(band(0.3))!.why).toBe('P/E 20.0, low in its usual 16–30');
    expect(valuePart(band(0.05, 14))!.why).toContain('below its usual');
  });
  it('scores quality from the checks passed, needing three', () => {
    expect(qualityPart(chk([true, null, null]))).toBeNull();
    const q = qualityPart(chk([true, true, false, true, null]))!;
    expect(q.score).toBe(18.8);
    expect(q.why).toBe('Passes 3 of 4 checks');
  });
  it('scores trend from the 200-day average and the year against the market', () => {
    expect(trendPart(line(200, 0.001))).toBeNull();
    const up = line(400, 0.001), down = line(400, -0.001), flat = line(400, 0);
    expect(trendPart(up)!.score).toBeGreaterThan(20);
    expect(trendPart(down)!.score).toBeLessThan(5);
    // Rising 44% a year but the market rose more: still above its average, but behind.
    const vs = trendPart(up, { label: 'NZX 50', h: line(400, 0.0015) })!;
    expect(vs.why).toMatch(/^Above its 200-day average; −\d+ points vs NZX 50 over 12 months$/);
    expect(vs.score).toBeLessThan(trendPart(up)!.score);
    expect(yearChange(flat)).toBe(0);
    expect(yearChange(line(100, 0))).toBeNull();
    expect(monthChange(up)).toBeCloseTo(1.001 ** 30 - 1, 3);
  });
  it('scores outlook from target room and forecast beats', () => {
    expect(outlookPart(null, 10)).toBeNull();
    expect(outlookPart(an(12.5), 10)!.score).toBe(25);
    expect(outlookPart(an(10), 10)!.score).toBe(12.5);
    expect(outlookPart(an(7.5), 10)!.score).toBe(0);
    expect(outlookPart(an(40), 10)).toBeNull(); // 300% away: a currency mix-up
    const o = outlookPart(an(11, [0.1, -0.05, 0.02, 0.03]), 10)!;
    expect(o.why).toBe('Average target 10% above the price (6 analysts); beat the forecast 3 of 4 times');
    expect(o.score).toBeCloseTo(25 * (0.7 * 0.7 + 0.3 * 0.75), 0);
    expect(outlookPart(an(null, [0.1, 0.1]), null)!.score).toBe(25);
  });
});

describe('look score total', () => {
  const parts: LookParts = { value: { score: 25, why: '' }, quality: { score: 12.5, why: '' }, trend: { score: 0, why: '' }, outlook: null };
  it('averages the parts it has, weighted', () => {
    expect(lookTotal(parts)).toEqual({ score: 50, partial: true });
    expect(lookTotal(parts, { value: 2, quality: 1, trend: 1 }).score).toBe(63);
    expect(lookTotal(parts, { value: 0, quality: 0, trend: 0 }).score).toBeNull();
    expect(lookTotal({ value: parts.value, quality: null, trend: null, outlook: null }).score).toBeNull();
    expect(LOOK_DEFS.map((d) => d.default)).toEqual([1, 1, 1, 1]);
  });
  it('builds parts from inputs', () => {
    const p = lookParts({ band: band(0.5), checks: chk([true, false, true]), h: line(400, 0.001), analysts: an(110) });
    expect(Object.values(p).every(Boolean)).toBe(true);
    expect(direction(p.trend)).toBe('rising');
    expect(direction(null)).toBeNull();
  });
  it('ranks companies and rolls them up by sector', () => {
    const rec = (name: string, sector: string, v: number, q: number): LookRecord => ({
      symbol: name, name, sector, month: null, year: null, asOf: '2026-12-10',
      parts: { value: { score: v, why: '' }, quality: { score: q, why: '' }, trend: null, outlook: null },
    });
    const r = ranked([rec('A', 'Health Care', 25, 25), rec('B', 'Utilities', 10, 10), rec('C', 'Health care', 15, 5), rec('D', '', 20, 20),
      { ...rec('E', 'Utilities', 0, 0), parts: { value: null, quality: null, trend: null, outlook: null } }]);
    expect(r.map((x) => [x.name, x.score])).toEqual([['A', 100], ['D', 80], ['B', 40], ['C', 40]]);
    const s = sectorLooks(r);
    expect(s.map((x) => [x.sector, x.count, x.average, x.best.name])).toEqual([['Health care', 2, 70, 'A'], ['Utilities', 1, 40, 'B']]);
  });
});

describe('look universe', () => {
  it('lists followed companies first, then index members, each once', () => {
    const u = lookUniverse(
      [{ name: 'Sample Health', symbol: 'fph.nz', tag: 'Held' }, { name: 'Example Co', symbol: 'EXC', sector: 'Tech', tag: 'Watching' }, { name: 'No ticker', symbol: '', tag: 'Held' }],
      [{ tag: 'NZX 50', members: [{ name: 'Fisher & Paykel Healthcare', ticker: 'FPH.NZ', sector: 'Health care' }, { name: 'Power company F', ticker: 'PCF.NZ', sector: 'Utilities' }] }],
    );
    expect(u).toEqual([
      { symbol: 'FPH.NZ', name: 'Sample Health', sector: 'Health care', tags: ['Held', 'NZX 50'] },
      { symbol: 'EXC', name: 'Example Co', sector: 'Tech', tags: ['Watching'] },
      { symbol: 'PCF.NZ', name: 'Power company F', sector: 'Utilities', tags: ['NZX 50'] },
    ]);
  });
  it('compares with the home index or the US sector fund', () => {
    expect(lookRef('FPH.NZ', '', {})).toEqual({ label: 'NZX 50', symbol: '^NZ50' });
    expect(lookRef('CSL.AX', '', {})).toEqual({ label: 'ASX 200', symbol: '^AXJO' });
    expect(lookRef('EXC', 'Tech', { 'Information technology': 'XLK' })).toEqual({ label: 'US information technology', symbol: 'XLK' });
    expect(lookRef('EXC', '', {})).toEqual({ label: 'S&P 500', symbol: '^GSPC' });
  });
  it('keeps saved scores for three days', () => {
    const r = { asOf: '2026-12-08' } as LookRecord;
    expect(fresh(r, '2026-12-10')).toBe(true);
    expect(fresh(r, '2026-12-11')).toBe(false);
    expect(fresh(undefined, '2026-12-10')).toBe(false);
  });
});
