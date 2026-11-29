import { describe, expect, it } from 'vitest';
import type { PriceHistory } from './price';
import { DEFAULT_WEIGHTS, SECTORS, SECTOR_INFO, canonicalSector, leaders, reacts, readWeights, sectorNote, weightsFor, yourSectors } from './sectors';

/** Weekly closes from 2021-01-04 (a Monday), from weekly returns. */
function line(returns: number[], start = 100): PriceHistory {
  const s = Date.UTC(2021, 0, 4), dates = ['2021-01-04'], closes = [start];
  returns.forEach((r, i) => { dates.push(new Date(s + (i + 1) * 7 * 864e5).toISOString().slice(0, 10)); closes.push(closes[i] * (1 + r)); });
  return { symbol: 'X', currency: 'USD', dates, closes };
}

describe('sectors', () => {
  it('names sectors and has an explainer and fund for each', () => {
    expect(canonicalSector('Health Care')).toBe('Health care');
    expect(canonicalSector('Tech')).toBe('Information technology');
    expect(canonicalSector('REIT')).toBe('Real estate');
    expect(canonicalSector('Banks')).toBe('Financials');
    expect(canonicalSector('')).toBeNull();
    for (const s of SECTORS) expect(SECTOR_INFO[s].fund).toMatch(/^XL/);
    for (const w of Object.values(DEFAULT_WEIGHTS)) expect(Object.values(w).reduce((t, x) => t + (x ?? 0), 0)).toBeGreaterThan(95);
  });
  it('reads weights from a setting', () => {
    expect(readWeights('Health care 25; Utilities 21%; Nonsense 3')).toEqual({ 'Health care': 25, Utilities: 21 });
    expect(weightsFor('^NZ50', { 'sector_weights:^NZ50': 'Utilities 100' })).toEqual({ Utilities: 100 });
    expect(weightsFor('XXX', {})).toEqual({});
  });
  it('spreads your money by sector, funds by their index', () => {
    const y = yourSectors([
      { name: 'Sample Health', value: 100, sector: 'Health Care', assetClass: 'NZ shares' },
      { name: 'Home fund', value: 200, sector: '', assetClass: 'NZ shares' },
      { name: 'Term deposit', value: 500, sector: '', assetClass: 'Cash / term deposit' },
      { name: 'Mystery', value: 50, sector: '', assetClass: 'Other' },
    ], (h) => (/nz/i.test(h.assetClass) ? '^NZ50' : ''), { 'sector_weights:^NZ50': 'Health care 50; Utilities 50' });
    expect(y.value).toEqual({ 'Health care': 200, Utilities: 100 });
    expect(y.placed).toBe(300);
    expect(y.left).toBe(550);
    expect(y.share['Health care']).toBeCloseTo(2 / 3);
  });
  it('ranks leaders and laggards against the index', () => {
    const up = Array.from({ length: 60 }, (_, i) => (i < 47 ? -0.004 : 0.01)); // weak year, strong last 3 months
    const flat = Array.from({ length: 60 }, () => 0.001);
    const l = leaders([{ label: 'Health care', symbol: 'XLV', h: line(up) }, { label: 'Utilities', symbol: 'XLU', h: line(flat) }], line(flat));
    expect(l[0]).toMatchObject({ label: 'Health care', trend: 'turning up' });
    expect(l[0].m3!).toBeGreaterThan(0.08);
    expect(l[0].m12!).toBeLessThan(0);
    expect(l[1].m3).toBeCloseTo(0, 5);
  });
  it('measures what a sector does when rates, oil or the dollar jump', () => {
    const n = 120;
    const rateMoves = Array.from({ length: n }, (_, i) => (i % 10 === 0 ? 0.2 : -0.02));
    const rates: PriceHistory = (() => { const h = line(Array(n).fill(0), 4); let lvl = 4; h.closes = [4, ...rateMoves.map((d) => (lvl += d))]; return h; })();
    const market = Array.from({ length: n }, (_, i) => 0.01 * Math.sin(i));
    // week i (from close i to i+1) has rate change rateMoves[i]; the sector falls 3% in those weeks
    const r = reacts(line(market.map((m, i) => (i % 10 === 0 ? 0.5 * m - 0.03 : 0.5 * m))), { market: line(market), rates, oil: null, usd: null })!;
    expect(r.rates!.weeks).toBe(12);
    expect(r.rates!.move).toBeLessThan(-0.02);
    expect(r.oil).toBeNull();
    expect(r.beta!).toBeGreaterThan(0.3);
    expect(r.beta!).toBeLessThan(0.7);
  });
  it('finds the latest sector note', () => {
    const notes = [{ company: 'Utilities', kind: 'Sector', date: '2026-10-01', title: 'old' }, { company: 'Utilities', kind: 'Sector', date: '2026-11-01', title: 'new' }, { company: 'Utilities', kind: 'Summary', date: '2026-11-20', title: 'x' }];
    expect(sectorNote(notes, 'Utilities')?.title).toBe('new');
    expect(sectorNote(notes, 'Energy')).toBeNull();
  });
});
