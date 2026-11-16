import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { gapsView, readGaps, readSeries } from './invest';
import {
  calendarYears, distanceHistory, fundFit, hedgeCarry, hedgeScenarios, indexCheck, latestSnapshot, planTiles, platformName,
  rangeOf, readPlan, readPlanInputs, readTable, readTopCompanies, returnStats,
} from './portfolio';

const load = () => loadSheet(gridSource(sampleSheet()), () => new Date('2026-10-05T00:00:00Z'), () => gridSource(sampleHoldings()));
const cfgWith = (rows: string[][]) => parseConfig([['Type', 'Key', 'Label', 'Tab', 'Header', 'Occurrence', 'Parent', 'Group', 'Formula', 'Value'], ...rows]);

describe('tables', () => {
  it('drops blank rows and trailing empty columns', () => {
    const t = readTable([['a', 'b', ''], ['1', '2'], ['', ''], ['3']]);
    expect(t.head).toEqual(['a', 'b']);
    expect(t.rows).toEqual([['1', '2'], ['3', '']]);
  });
});

describe('concentration', () => {
  const t = readTable([
    ['Date', 'Total $', 'Top 10 %', 'Biggest', 'Notes', 'Sector distance'],
    ['2026-11-02', '$110', '25.0%', 'Co', 'later', '9.0%'],
    ['2026-07-01', '$100', '24.0%', 'Co', 'first', '10.0%'],
  ]);
  it('compares the latest snapshot with the one before', () => {
    const s = latestSnapshot(t)!;
    expect(s.date).toBe('2026-11-02');
    expect(s.note).toBe('later');
    const top = s.measures.find((m) => m.label === 'Top 10 %')!;
    expect(top.percent).toBe(true);
    expect(top.change).toBeCloseTo(0.01);
    expect(s.measures.find((m) => m.label === 'Total $')!.change).toBe(10);
    expect(s.measures.find((m) => m.label === 'Biggest')!.change).toBeNull();
  });
  it('turns distance columns into % point lines, oldest first', () => {
    const h = distanceHistory(t);
    expect(h.dates).toEqual(['2026-07-01', '2026-11-02']);
    expect(h.lines[0].values[0]).toBeCloseTo(10);
  });
  it('reads top companies by the total and share columns', () => {
    const cos = readTopCompanies(readTable([
      ['Company', 'Sector', 'Country', 'Total $', '% of all investments', 'Cumulative %'],
      ['B', 'Tech', 'US', '$50', '2.0%', '7.0%'],
      ['A', 'Health', 'NZ', '$100', '5.0%', '5.0%'],
    ]));
    expect(cos.map((c) => c.name)).toEqual(['A', 'B']);
    expect(cos[0]).toMatchObject({ detail: 'Health · NZ', total: 100, share: 0.05 });
  });
});

describe('index check', () => {
  it('needs the three columns named in the settings', () => {
    const t = readTable([['Quarter', 'Fund', 'Index', 'Market'], ['2026-06-30', '10%', '11%', '9%'], ['2026-03-31', '', '', '']]);
    expect(indexCheck(t, cfgWith([]))).toBeNull();
    const r = indexCheck(t, cfgWith([['setting', 'idx_check_columns', '', '', '', '', '', '', '', 'fund | index | market']]))!;
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].fundVsIndex).toBeCloseTo(-0.01);
    expect(r.rows[0].indexVsMarket).toBeCloseTo(0.02);
  });
});

describe('fund fit', () => {
  it('ranks funds by how much they close the gaps', async () => {
    const d = await load();
    const rows = gapsView(readGaps(d.datasets.gaps, d.config), true);
    const fits = fundFit(rows, readTable(d.datasets.fundmixes), d.config);
    expect(fits.map((f) => f.closed)).toEqual([...fits.map((f) => f.closed)].sort((a, b) => b - a));
    expect(fits[0].closed).toBeGreaterThan(0);
    const em = fits.find((f) => f.fund === 'Emerging markets fund')!;
    expect(em.fills[0]).toBe('Emerging markets');
    expect(em.closed).toBeGreaterThan(0);
    expect(platformName('Platform A (you hold)')).toBe('Platform A');
  });
});

describe('currency', () => {
  const s = readSeries([
    ['Month end', 'u', 'fx', 'home', 'away'],
    ...Array.from({ length: 25 }, (_, i) => {
      const y = 2024 + Math.floor(i / 12), m = (i % 12) + 1;
      return [`${y}-${String(m).padStart(2, '0')}-28`, String(100 * 1.01 ** i * (i === 5 ? 0.9 : 1)), String(1.5 + i * 0.01), '3', '4'];
    }),
  ]);
  it('works out return statistics', () => {
    const r = returnStats(s, 'u');
    expect(r.total).toBeCloseTo(1.01 ** 24 - 1);
    expect(r.worstMonth).toBeLessThan(-0.08);
    expect(r.biggestFall).toBeLessThan(-0.08);
    expect(r.best12).toBeGreaterThan(r.worst12!);
  });
  it('finds where a rate sits in its range, optionally inverted', () => {
    expect(rangeOf(s, 'fx')!.position).toBe(1);
    expect(rangeOf(s, 'fx', true)!.position).toBe(0);
  });
  it('works out the hedging carry and scenarios', () => {
    const cfg = cfgWith([
      ['setting', 'home_rate_column', '', '', '', '', '', '', '', 'home'],
      ['setting', 'foreign_rate_column', '', '', '', '', '', '', '', 'away'],
    ]);
    const c = hedgeCarry(s, cfg)!;
    expect(c.direct).toBeCloseTo(-0.01);
    expect(c.global).toBeCloseTo(0.65 * -0.01 + 0.35 * 0.01);
    const sc = hedgeScenarios(c.global, cfg);
    const flat = sc.rows.find((r) => r.move === 0)!;
    expect(flat.unhedged).toBeCloseTo(10000 * 1.07 ** 10);
    expect(sc.rows.find((r) => r.move === 0.2)!.unhedged).toBeLessThan(flat.unhedged);
  });
  it('splits calendar years at December', () => {
    const y = calendarYears(s, ['u']);
    expect(y.map((r) => r.year)).toEqual([2024, 2025, 2026]);
    expect(y[0].partial).toBe(false);
    expect(y[2].partial).toBe(true);
  });
});

describe('hedges plan', () => {
  it('reads inputs, plan rows and tiles', () => {
    const ins = readPlanInputs(readTable([['key', 'value', 'label', 'source'], ['a', '0.3', 'Share hedged', 'x'], ['b', '5', 'Years', '']]));
    const plan = readPlan(readTable([['risk', 'kind', 'text'], ['FX', 'Rule', 'one'], ['FX', 'Rule', 'two'], ['Rates', 'Exposed', 'three']]));
    expect(plan).toEqual([{ risk: 'FX', kinds: [{ kind: 'Rule', texts: ['one', 'two'] }] }, { risk: 'Rates', kinds: [{ kind: 'Exposed', texts: ['three'] }] }]);
    const tiles = planTiles(ins, cfgWith([['setting', 'hedge_tiles', '', '', '', '', '', '', '', 'a:%, missing, b']]));
    expect(tiles).toEqual([{ label: 'Share hedged', value: '0.3', kind: '%' }, { label: 'Years', value: '5', kind: '' }]);
  });
});
