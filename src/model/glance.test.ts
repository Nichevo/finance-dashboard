import { describe, expect, it } from 'vitest';
import type { Financials } from './company';
import type { Holding } from './invest';
import type { PriceHistory } from './price';
import {
  averageCost, beta, buyEvents, holdingSector, dividends, explainMoves, expectDefs, grossUp, homeIndex, impliedGrowth, imputationOf, pastGrowth, peBand,
  perYear, position, range52, rebaseOn, scorecard, totalReturn, trading, valueChecks,
} from './glance';

const hist = (pairs: [string, number][], extra: Partial<PriceHistory> = {}): PriceHistory => ({ symbol: 'X', currency: 'NZD', dates: pairs.map((p) => p[0]), closes: pairs.map((p) => p[1]), ...extra });
const holding = (name: string, platform: string, value: number, units?: number, cost?: number): Holding => ({ name, platform, value, units, cost, date: '2026-11-21', assetClass: 'Shares', currency: 'NZD' });

/** Weekly closes from a start date, `n` weeks, price from f(week). */
function weekly(start: string, n: number, f: (i: number) => number): PriceHistory {
  const s = Date.parse(`${start}T00:00:00Z`);
  const pairs: [string, number][] = [];
  for (let i = 0; i < n; i++) pairs.push([new Date(s + i * 7 * 864e5).toISOString().slice(0, 10), f(i)]);
  return hist(pairs);
}

describe('company at a glance', () => {
  it('places the last close in its 52-week range, with the day move', () => {
    const r = range52(hist([['2025-06-01', 50], ['2025-12-01', 20], ['2026-03-01', 40], ['2026-11-26', 25], ['2026-11-27', 30]]))!;
    expect(r.low).toBe(20); // 2025-06-01 is more than a year before the last close
    expect(r.high).toBe(40);
    expect(r.at).toBeCloseTo(0.5);
    expect(r.day).toBeCloseTo(0.2);
    expect(range52(null)).toBeNull();
  });

  it('adds up your holdings of a company across platforms by ticker or name', () => {
    const hs = [
      holding('Example Co (EXC)', 'Platform A', 600, 100, 500),
      holding('Example Co (EXC) – staff share scheme', 'Platform B', 400, 60, 300),
      holding('Other Co (OTH)', 'Platform A', 9000, 10, 8000),
    ];
    const p = position(hs, 'Example Co', 'EXC.NZ')!;
    expect(p.value).toBe(1000);
    expect(p.cost).toBe(800);
    expect(p.units).toBe(160);
    expect(p.platforms).toBe(2);
    expect(p.share).toBeCloseTo(0.1);
    expect(p.gain).toBe(200);
    expect(p.gainPct).toBeCloseTo(0.25);
    expect(position(hs, 'Missing Co', '')).toBeNull();
    // Cost unknown on one row: no total cost or gain.
    expect(position([holding('Example Co', 'A', 100, 10), holding('Example Co', 'B', 100, 10, 50)], 'Example Co', '')!.gain).toBeNull();
  });

  it('works out average cost in the share currency at the rate implied by value, units and price', () => {
    // 100 US shares at USD 10 worth NZD 1,700 → 1.7 NZD per USD; paid NZD 1,360 → NZD 13.60 → USD 8 a share.
    const p = position([holding('Chip Co (CHP)', 'A', 1700, 100, 1360)], 'Chip Co', 'CHP')!;
    expect(averageCost(p, 10)).toBeCloseTo(8);
    expect(averageCost({ ...p, units: null }, 10)).toBeNull();
  });

  it('scores each area from the checks that could be worked out', () => {
    const rows = scorecard([
      { area: 'past', label: 'a', pass: true, detail: '' }, { area: 'past', label: 'b', pass: false, detail: '' },
      { area: 'health', label: 'c', pass: null, detail: '' }, { area: 'dividends', label: 'd', pass: true, detail: '' },
    ], [{ label: 'v', pass: true }, { label: 'w', pass: null }]);
    expect(rows).toEqual([
      { key: 'value', label: 'Value', pass: 1, known: 1 },
      { key: 'past', label: 'Past', pass: 1, known: 2 },
      { key: 'dividends', label: 'Dividends', pass: 1, known: 1 },
    ]);
  });
});

describe('valuation', () => {
  const fin: Financials = { currency: 'NZD', years: [2020, 2021, 2022, 2023, 2024, 2025].map((year, i) => ({ year, eps: 1 + i * 0.2, revenue: 100 * 1.1 ** i, dps: 0.5 + i * 0.05 })) };

  it('builds weekly P/E from price over the latest reported EPS, with its usual range', () => {
    // Price 20 → 40 over ~4 years from 2022; EPS steps up each April.
    const h = weekly('2022-01-03', 4 * 52 + 40, (i) => 20 + i * 0.08);
    const b = peBand(h, fin)!;
    expect(b.pe[0]).toBeCloseTo(20 / 1); // 2022-01 uses FY2020 EPS (FY2021 counts from 2022-04-01)
    expect(b.low).toBeLessThan(b.median);
    expect(b.median).toBeLessThan(b.high);
    expect(b.now).toBeCloseTo(h.closes.at(-1)! / 2.0);
    expect(b.rank).toBeGreaterThanOrEqual(0);
    expect(b.years).toBeGreaterThan(4);
    expect(peBand({ ...h, currency: 'USD' }, fin)).toBeNull();
    expect(peBand(weekly('2025-01-06', 30, () => 10), fin)).toBeNull(); // under two years
  });

  it('finds the growth today’s price needs, and past growth to compare', () => {
    // 100 × 1.08^10 = EPS 5 × (1+g)^10 × 20 → (1+g)^10 = 2.1589 → g ≈ 8.0%.
    expect(impliedGrowth(100, 5, { years: 10, endPe: 20, want: 0.08 })).toBeCloseTo(0.08, 3);
    expect(impliedGrowth(100, -1, { years: 10, endPe: 20, want: 0.08 })).toBeNull();
    const g = pastGrowth(fin, 'eps')!;
    expect(g.years).toBe(5);
    expect(g.rate).toBeCloseTo((2 / 1) ** (1 / 5) - 1);
    expect(expectDefs({ median: 55 } as never).find((d) => d.key === 'endPe')!.default).toBe(40);
    expect(valueChecks(null, 0.05, { rate: 0.1 })).toEqual([
      { label: 'P/E below its own median', pass: null },
      { label: 'Price expects less growth than the last 5 years', pass: true },
    ]);
  });
});

describe('dividends', () => {
  const h = hist([['2023-01-02', 10], ['2026-11-27', 20]], {
    dividends: [
      { date: '2023-04-01', amount: 0.2 }, { date: '2023-10-01', amount: 0.3 },
      { date: '2024-04-01', amount: 0.22 }, { date: '2024-10-01', amount: 0.33 },
      { date: '2025-04-01', amount: 0.24 }, { date: '2025-10-01', amount: 0.36 },
      { date: '2026-04-01', amount: 0.26 },
    ],
  });
  it('groups by year with yield, gross yield, growth and payout', () => {
    const fin: Financials = { currency: 'NZD', years: [{ year: 2025, eps: 1.2, dps: 0.6 }] };
    const d = dividends(h, fin, 1)!;
    expect(d.years.map((y) => y.year)).toEqual([2023, 2024, 2025, 2026]);
    expect(d.years[0].payments).toEqual([0.2, 0.3]);
    expect(d.last12).toBeCloseTo(0.26); // since 2025-11-27
    expect(d.yield).toBeCloseTo(0.26 / 20);
    expect(d.grossYield).toBeCloseTo((0.26 / 20) / 0.72);
    expect(d.growth).toBeCloseTo((0.6 / 0.5) ** 0.5 - 1);
    expect(d.payout).toBeCloseTo(0.5);
    expect(d.last).toEqual({ date: '2026-04-01', amount: 0.26 });
    expect(dividends(hist([['2026-01-01', 1]]), null, null)).toBeNull();
  });
  it('grosses up for NZ imputation credits and reads the imputed share', () => {
    expect(grossUp(72, 1)).toBeCloseTo(100);
    expect(grossUp(72, 0.5)).toBeCloseTo(86);
    expect(imputationOf([{ metric: 'Imputation', value: 100, period: 'FY2025' }, { metric: 'Imputation', value: 50, period: 'FY2024' }])).toBe(1);
    expect(imputationOf([{ metric: 'Employees', value: 100, period: 'FY2025' }])).toBeNull();
  });
});

describe('price comparisons', () => {
  it('reinvests dividends for total return', () => {
    const tr = totalReturn(hist([['2026-01-01', 10], ['2026-01-02', 10], ['2026-01-05', 11]], { dividends: [{ date: '2026-01-03', amount: 1 }] }));
    expect(tr).toEqual([10, 10, 12]); // the dividend falls on a weekend: counted with the next close
  });
  it('picks a home index and rebases lines onto shared dates', () => {
    expect(homeIndex('ABC.NZ').symbol).toBe('^NZ50');
    expect(homeIndex('XYZ.AX').symbol).toBe('^AXJO');
    expect(homeIndex('NVDA').label).toBe('S&P 500');
    const [a, b] = rebaseOn(['2026-01-01', '2026-01-02', '2026-01-03'], [
      { dates: ['2026-01-01', '2026-01-02', '2026-01-03'], values: [10, 11, 12] },
      { dates: ['2026-01-02', '2026-01-03'], values: [50, 60] },
    ]);
    a.forEach((v, i) => expect(v).toBeCloseTo([100, 110, 120][i]));
    expect(b[0]).toBeNaN();
    expect(b.slice(1)).toEqual([100, 120]);
    expect(perYear(0.21, '2024-01-01', '2026-01-01')).toBeCloseTo(0.1, 2);
    expect(perYear(0.1, '2026-01-01', '2026-06-01')).toBeNull();
  });
});

describe('gap fills', () => {
  it('works out beta from weekly returns against the index', () => {
    const idx = weekly('2024-01-01', 80, (i) => 100 * (1 + 0.02 * Math.sin(i)));
    const twice = weekly('2024-01-01', 80, (i) => 100 * (1 + 0.04 * Math.sin(i)));
    const b = beta(twice, idx)!;
    expect(b.weeks).toBe(79);
    expect(b.beta).toBeGreaterThan(1.8);
    expect(b.beta).toBeLessThan(2.2);
    expect(beta(weekly('2024-01-01', 20, (i) => 1 + i), idx)).toBeNull(); // too few weeks
    expect(beta(null, idx)).toBeNull();
  });
  it('averages daily volume over about three months', () => {
    const h = hist([['2026-01-01', 5], ['2026-10-01', 5], ['2026-11-01', 10]], { volumes: [999, 100, 300] });
    expect(trading(h)).toEqual({ shares: 200, value: 2000 });
    expect(trading(hist([['2026-01-01', 1]]))).toBeNull();
  });
  it('turns holdings with a Bought date into chart events', () => {
    const hs = [
      { ...holding('Sample Health (SMH)', 'Broker A', 5000, 300), bought: '2024-05-02' },
      { ...holding('Sample Health', 'Broker B', 1000), bought: '2025-01-10' },
      holding('Sample Health', 'Broker C', 1000),
      { ...holding('Other Co', 'Broker A', 1000), bought: '2025-01-10' },
    ];
    const ev = buyEvents(hs, 'Sample Health', 'SMH.NZ');
    expect(ev).toHaveLength(2);
    expect(ev[0]).toMatchObject({ date: '2024-05-02', kind: 'buy', title: 'You bought 300 shares', detail: 'on Broker A' });
    expect(ev[1].title).toBe('You bought');
  });
  it('links each big move to the nearest headline', () => {
    const moves = [
      { date: '2026-03-10', kind: 'move' as const, title: 'Up 12% in a day' },
      { date: '2026-06-10', kind: 'move' as const, title: 'Down 9% in a day' },
      { date: '2026-03-10', kind: 'results' as const, title: 'Result' },
    ];
    const news = [
      { title: 'Earlier story', link: 'a', source: 'X', date: '2026-03-07' },
      { title: 'Profit beats forecast', link: 'b', source: 'NZ Herald', date: '2026-03-11' },
      { title: 'Later story', link: 'c', source: '', date: '2026-03-12' },
    ];
    const out = explainMoves(moves, news);
    expect(out[0]).toMatchObject({ url: 'b', detail: 'News: Profit beats forecast (NZ Herald)' });
    expect(out[1].url).toBeUndefined();
    expect(out[2]).toBe(moves[2]);
  });
});

describe('holding sector', () => {
  it('finds the Sector column for a company', () => {
    const hs = [{ ...holding('Sample Health (SMH) – shares', 'Broker', 100), sector: 'Health Care' }, holding('Other', 'Broker', 1)];
    expect(holdingSector(hs, 'Sample Health', 'SMH.NZ')).toBe('Health Care');
    expect(holdingSector(hs, 'Nope', 'NOPE')).toBe('');
  });
});
