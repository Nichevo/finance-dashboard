import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import {
  annualised, currencySplit, distance, gapSteps, gapsView, joinSeries, last12, readGaps, readHoldings, readReturns,
  readSeries, readSubjects, rollingGap, subjectStats,
} from './invest';

const load = () => loadSheet(gridSource(sampleSheet()), () => new Date('2026-10-05T00:00:00Z'), () => gridSource(sampleHoldings()));

describe('datasets', () => {
  it('loads datasets from the other workbook', async () => {
    const d = await load();
    expect(Object.keys(d.datasets).sort()).toEqual(['assets', 'companyfigures', 'companynotes', 'fundmixes', 'funds', 'fundupdates', 'gaps', 'hedgechoices', 'hedgeinputs', 'hedgeplan', 'holdings', 'plan', 'platformfees', 'reference', 'returns12m', 'scenario_inputs', 'series', 'snapshots', 'spend_grid', 'spend_track', 'subjects', 'tax', 'topcos', 'watchlist', 'yearlyreturns']);
    expect(d.missing).toEqual([]);
  });
  it('reports datasets it cannot read', async () => {
    const d = await loadSheet(gridSource(sampleSheet()), () => new Date(), undefined);
    expect(d.missing.filter((m) => m.key === 'series')).toHaveLength(1);
    const cfg = parseConfig([['Type', 'Key', 'Label', 'Tab', 'Header'], ['dataset', 'x', '', 'Tab', 'nonsense']]);
    expect(cfg.problems).toHaveLength(1);
  });
});

describe('investment maths', () => {
  const s = readSeries([
    ['Month end', 'a', 'b'],
    ['2023-01-31', '100', '100'],
    ['2024-01-31', '110', '121'],
    ['2025-01-31', '121', '133.1'],
  ]);
  it('works out yearly growth and the last 12 months', () => {
    expect(annualised(s, 'a')).toBeCloseTo(0.1, 2);
    expect(last12(s, 'b')).toBeCloseTo(0.1, 5);
    expect(rollingGap(s, 'a', 'b').map((r) => +r.gap.toFixed(3))).toEqual([-0.11, 0]);
  });
  it('joins two tables on their dates', () => {
    const t = readSeries([['Month end', 'c'], ['2024-01-31', '5'], ['2025-01-31', '6']]);
    const j = joinSeries(s, t);
    expect(j.dates).toEqual(['2024-01-31', '2025-01-31']);
    expect(j.cols.c).toEqual([5, 6]);
  });
});

describe('investments on the sample', () => {
  it('ranks subjects against benchmarks and explains the gap step by step', async () => {
    const d = await load();
    const series = joinSeries(readSeries(d.datasets.series), readSeries(d.datasets.funds));
    const subjects = readSubjects(d.datasets.subjects, series);
    expect(subjects.map((x) => x.id)).toEqual(['total_all', 'fund_growth', 'fund_world', 'fund_us']);
    const stats = subjectStats(series, subjects, ['idx_world']);
    expect(stats[0].gaps.idx_world).toBeCloseTo(stats[0].yearly! - annualised(series, 'idx_world')!);
    const g = gapSteps(d.config, series)!;
    expect(g.from.value + g.steps.reduce((a, x) => a + x.value, 0)).toBeCloseTo(g.to.value, 10);
  });
  it('splits holdings and currency, and reads returns and gaps', async () => {
    const d = await load();
    const hs = readHoldings(d.datasets.holdings);
    expect(hs).toHaveLength(13);
    const withDate = readHoldings([['Platform', 'Holding', 'Value', 'Date', 'Class', 'Currency', 'Units', 'Bought'], ['B', 'Sample Health', '100', '2026-11-21', 'Shares', 'NZD', '10', '2/05/2024'], ['B', 'Other', '50', '2026-11-21', 'Shares', 'NZD', '1', '']]);
    expect(withDate.map((h) => h.bought)).toEqual(['2024-05-02', undefined]);
    const c = currencySplit(hs, d.config);
    expect(c.hedged).toBe(41000);
    expect(c.unhedged).toBe(41000 + 25000 + 7000 + 2400 + 1500);
    const r = readReturns(d.datasets.returns12m);
    expect(r.rows[0].holding).toBe('US index fund');
    expect(r.note).toMatch(/benchmark/);
    const gaps = readGaps(d.datasets.gaps, d.config);
    expect(gaps.adjustment?.amount).toBe(12000);
    const withIt = gapsView(gaps, true), without = gapsView(gaps, false);
    const hc = (rows: typeof withIt) => rows.find((x) => x.category === 'Health Care')!;
    expect(hc(withIt).yours).toBeCloseTo(30000 / 150000);
    expect(hc(without).yours).toBeCloseTo(18000 / 138000);
    expect(distance(without, 'Region')).toBeLessThan(distance(withIt, 'Region'));
  });
});
