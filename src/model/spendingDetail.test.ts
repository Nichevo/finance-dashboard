import { describe, expect, it } from 'vitest';
import { buildLedger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { buildFlow, spendingOnly } from './flow';
import { childFields, partKeys, targetDetail, targets } from './budget';
import { bucketColumnTrends, bucketTrends, monthlyTrends, needsWantsByYear } from './spending';

const today = new Date('2026-10-05T00:00:00Z');
const load = async () => buildLedger(await loadSheet(gridSource(sampleSheet()), () => today, () => gridSource(sampleHoldings())));

describe('needs and wants parts', () => {
  it('gives each bucket per year, matching the needs and wants totals', async () => {
    const l = await load();
    const lines = bucketTrends(l);
    expect(lines.map((x) => x.id)).toEqual(['bkt:nc', 'bkt:no', 'bkt:wc', 'bkt:wo', 'bkt:wp']);
    const nw = needsWantsByYear(l).find((y) => y.year === 2025)!;
    const need = lines.filter((x) => x.id.startsWith('bkt:n')).reduce((s, x) => s + x.byYear[2025], 0);
    expect(need).toBeCloseTo(nw.needs, 6);
  });

  it('opens a bucket into the columns with its group code, plus whatever is left', async () => {
    const l = await load();
    const cols = bucketColumnTrends(l, 'wc');
    expect(cols.filter((c) => c.id).map((c) => c.id)).toEqual(['col:lunches', 'col:streaming', 'col:hobbies']);
    const total = bucketTrends(l).find((x) => x.id === 'bkt:wc')!.byYear[2025];
    expect(cols.reduce((s, c) => s + (c.byYear[2025] ?? 0), 0)).toBeCloseTo(total, 6);
    expect(bucketColumnTrends(l, 'nope')).toEqual([]);
  });
});

describe('target detail', () => {
  it('finds the detail columns under a field', async () => {
    const l = await load();
    const cfg = l.data.config;
    expect(childFields(cfg, 'car').map((f) => f.key)).toEqual(['fuel', 'car_insurance']);
    expect(partKeys(cfg, 'car').map((p) => p.key)).toEqual(['fuel', 'car_insurance']);
    // A formula of several fields lists each, signed, when they have no detail columns.
    expect(partKeys(cfg, 'housing - principal - housing_share')).toEqual([
      { key: 'housing', sign: 1 }, { key: 'principal', sign: -1 }, { key: 'housing_share', sign: -1 },
    ]);
    expect(partKeys(cfg, 'travel')).toEqual([]);
  });

  it('adds up to the target line, month by month and by column', async () => {
    const l = await load();
    const line = targets(l, 2026)!.lines.find((x) => x.key === 'car')!;
    const d = targetDetail(l, 2026, 'car');
    expect(d.months).toHaveLength(12);
    expect(d.months.filter((m) => m.actual)).toHaveLength(9);
    expect(d.months.reduce((s, m) => s + m.value, 0)).toBeCloseTo(line.outlook, 6);
    expect(d.months.filter((m) => m.actual).reduce((s, m) => s + m.value, 0)).toBeCloseTo(line.actual, 6);
    expect(d.parts.reduce((s, p) => s + p.outlook, 0)).toBeCloseTo(line.outlook, 6);
    expect(d.lastYear).toBeCloseTo(l.num('car', l.yearRow(2025)!.row), 6);
  });

  it('signs deducted columns so the parts still add up', async () => {
    const l = await load();
    const line = targets(l, 2026)!.lines.find((x) => x.key === 'housing')!;
    const d = targetDetail(l, 2026, 'housing - principal - housing_share');
    expect(d.parts.find((p) => p.key === 'principal')!.goal).toBe(-16000);
    expect(d.parts.reduce((s, p) => s + p.outlook, 0)).toBeCloseTo(line.outlook, 6);
  });
});

describe('monthly trends', () => {
  it('gives the last 36 months for any level, matching the month rows', async () => {
    const l = await load();
    const m = monthlyTrends(l, '', []);
    expect(m.dates).toHaveLength(36);
    expect(m.dates[35]).toBe('2026-09');
    const car = m.lines.find((x) => x.label === 'Car')!;
    expect(car.values[35]).toBeCloseTo(l.num('car', l.monthRow(2026, 9)!.row), 6);
    const parts = monthlyTrends(l, 'bkt:wc', []);
    expect(parts.lines.map((x) => x.label)).toContain('Lunches');
  });

  it('adds up merchants per month for a column, biggest first', () => {
    const t = (merchant: string, month: number, amount: number) => ({ table: 'card', year: 2026, month, column: 'fuel', category: 'car', merchant, amount, description: '' });
    const l = { lastActual: { year: 2026, month: 3 } } as never;
    const m = monthlyTrends(l, 'col:fuel', [t('A', 1, 10), t('B', 2, 50), t('A', 3, 5), { ...t('C', 3, 99), column: 'other' }], 3);
    expect(m.dates).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(m.lines).toEqual([{ label: 'B', values: [0, 50, 0] }, { label: 'A', values: [10, 0, 5] }]);
  });
});

describe('spending flow by merchant', () => {
  it('splits each category into its biggest merchants and the rest, and can show spending only', async () => {
    const l = await load();
    const cfg = l.data.config;
    const get = (k: string) => l.num(k, l.yearRow(2025)!.row);
    const t = (merchant: string, amount: number) => ({ table: 'card', year: 2025, month: 1, column: 'fuel', category: 'car', merchant, amount, description: '' });
    const flow = buildFlow(cfg, get, { details: 'merchants', txns: [t('A', 100), t('B', 300), t('A', 50), { ...t('C', 999), year: 2024 }], inPeriod: (x) => x.year === 2025, top: 1 });
    const car = flow.nodes.find((n) => n.id === 'cat:car')!;
    const kids = flow.nodes.filter((n) => n.col === 4 && n.category === 'car');
    expect(kids.map((n) => n.label)).toEqual(['B', 'Other car']);
    expect(kids.reduce((s, n) => s + n.value, 0)).toBeCloseTo(car.value, 6);
    const only = spendingOnly(flow);
    expect(Math.min(...only.nodes.map((n) => n.col))).toBe(2);
    expect(only.links.every((x) => only.nodes.some((n) => n.id === x.from) && only.nodes.some((n) => n.id === x.to))).toBe(true);
  });
});
