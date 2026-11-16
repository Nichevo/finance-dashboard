import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { buildLedger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { modelCompare, spendVsIncome, targetDefs, targets } from './budget';
import { readPlan } from './future';

const today = new Date('2026-10-05T00:00:00Z');
const load = () => loadSheet(gridSource(sampleSheet()), () => today, () => gridSource(sampleHoldings()));

describe('targets', () => {
  it('finds goal rows after the goals marker and stops at the next heading', async () => {
    const l = buildLedger(await load());
    expect(l.goals.map((g) => g.year)).toEqual([2025, 2026]);
    expect(l.goalRow(2027)).toBeUndefined();
  });

  it('compares the goal row with actual months, pace and the year outlook', async () => {
    const l = buildLedger(await load());
    const t = targets(l, 2026)!;
    expect(t.months).toBe(9);
    // Travel has a target row but no goal set, so it is left out.
    expect(t.lines.map((x) => x.key)).toEqual(['income_total', 'expenses_total', 'invest_net', 'housing', 'food', 'utilities', 'car', 'fun', 'life']);
    const spend = t.lines.find((x) => x.key === 'expenses_total')!;
    expect(spend.target).toBe(52000);
    expect(spend.pace).toBe(52000 * 0.75);
    const yr = l.yearRow(2026)!;
    expect(spend.outlook).toBe(l.num('expenses_total', yr.row));
    expect(spend.diff).toBe(spend.outlook - 52000);
    const housing = t.lines.find((x) => x.key === 'housing')!;
    expect(housing.target).toBe(44000 - 16000 - 7200);
  });

  it('flags only misses over both the share and the amount, the right way round', async () => {
    const l = buildLedger(await load());
    for (const x of targets(l, 2026)!.lines) {
      expect(x.off).toBe(Math.abs(x.diff) > 0.15 * Math.abs(x.target) && Math.abs(x.diff) > 500);
      expect(x.bad).toBe(x.more ? x.diff < 0 : x.diff > 0);
    }
  });

  it('falls back to totals and categories without target rows', () => {
    const cfg = parseConfig(sampleSheet().AppConfig.filter((r) => r[0] !== 'target'));
    const keys = targetDefs(cfg).map((d) => d.key);
    expect(keys.slice(0, 3)).toEqual(['income_total', 'expenses_total', 'invest_net']);
    expect(keys).toContain('housing');
  });

  it('has nothing to show without a goal row for the year', async () => {
    const l = buildLedger(await load());
    expect(targets(l, 2030)).toBeNull();
  });
});

describe('spending against the plan model', () => {
  it('pairs plan-tab years with the model, marking part and forecast years', async () => {
    const data = await load();
    const l = buildLedger(data);
    const plan = readPlan(data.datasets.plan, data.config, today);
    const m = modelCompare(l, plan)!;
    expect(m.years.map((y) => [y.year, y.kind])).toEqual([[2026, 'part'], [2027, 'forecast']]);
    const y = m.years[0];
    expect(y.gap).toBeCloseTo(y.actual - y.model);
    expect(m.recentGap).toBeNull();
  });
});

describe('spending against investment income', () => {
  it('reads the track and grid up to the last actual month', async () => {
    const data = await load();
    const l = buildLedger(data);
    const s = spendVsIncome(data.datasets.spend_track, data.datasets.spend_grid, data.config, l.lastActual)!;
    expect(s.latest).toMatchObject({ year: 2026, month: 9 });
    expect(s.months.every((m) => m.spend > 0 && m.income > 0)).toBe(true);
    expect(s.target).toBe(4800);
    expect(s.byAge.map((a) => a.age)).toEqual([45, 50, 55, 60]);
    expect(s.byAge[0].income).toBe(700);
    const y2026 = s.months.filter((m) => m.year === 2026);
    expect(s.thisYear!.average).toBeCloseTo(y2026.reduce((a, m) => a + m.spend, 0) / y2026.length);
    expect(s.thisYear!.months).toBe(9);
    expect(s.lowest!.months).toBe(12);
    expect(s.covered).toBeCloseTo(s.latest.income / s.latest.avg12);
    expect(s.needed).toBeCloseTo((s.latest.avg12 * 12) / 0.04);
  });

  it('works out the 12-month average where it is blank', () => {
    const cfg = parseConfig(sampleSheet().AppConfig);
    const rows = [['', 'Spending'], ...Array.from({ length: 13 }, (_, i) => [`${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i % 12]}/${2025 + Math.floor(i / 12)}`, `-${1000 + i * 100}`])];
    const s = spendVsIncome(rows, undefined, cfg)!;
    expect(s.latest.avg12).toBeCloseTo((1100 + 2200) / 2);
    expect(s.target).toBeNull();
  });
});
