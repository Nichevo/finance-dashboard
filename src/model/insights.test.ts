import { describe, expect, it } from 'vitest';
import { buildLedger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { readPlan } from './future';
import { homeAlerts, safeAges, short, worthALook } from './insights';
import { readReference } from './reference';

const today = new Date('2026-10-05T00:00:00Z');
const setup = async () => {
  const data = await loadSheet(gridSource(sampleSheet()), () => today, () => gridSource(sampleHoldings()));
  const ledger = buildLedger(data);
  return { ledger, plan: readPlan(data.datasets.plan, data.config, today)!, ref: readReference(data.datasets.reference) };
};

describe('home alerts', () => {
  it('names targets heading the wrong way', async () => {
    const { ledger } = await setup();
    const a = homeAlerts(ledger, today, null, null);
    expect(a.some((x) => x.tab === 'spending' && /Car is heading \$\d+ over/.test(x.title))).toBe(true);
  });

  it('points out a change in the safe job-loss ages', async () => {
    const { ledger } = await setup();
    const a = homeAlerts(ledger, today, { none: 52, part: 48 }, { none: 51, part: 48 });
    const moved = a.filter((x) => x.tab === 'future');
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ level: 'warn', title: 'Earliest safe job-loss age (no more work) moved from 51 to 52' });
    expect(homeAlerts(ledger, today, { none: 50, part: 48 }, { none: 51, part: 48 }).find((x) => x.tab === 'future')!.level).toBe('info');
  });

  it('flags holdings that are out of date', async () => {
    const { ledger } = await setup();
    const later = new Date('2027-06-01T00:00:00Z');
    expect(homeAlerts(ledger, later, null, null).some((x) => x.tab === 'investments')).toBe(true);
  });

  it('works out the safe ages from the job-loss defaults', async () => {
    const { ledger, plan } = await setup();
    const s = safeAges(ledger, plan)!;
    expect(s).toHaveProperty('none');
    expect(s).toHaveProperty('part');
  });
});

describe('worth a look', () => {
  it('gives at most three, including the bridge and the cost stress', async () => {
    const { ledger, plan, ref } = await setup();
    const w = worthALook(ledger, plan, ref);
    expect(w.length).toBeGreaterThan(0);
    expect(w.length).toBeLessThanOrEqual(3);
    const bridge = w.find((x) => x.title === 'The bridge to 65')!;
    expect(bridge.text).toMatch(/From part-time at 55 there are 10 years/);
    expect(w.find((x) => x.title === 'Pension and cost stress')!.text).toMatch(/costs rising 1.5% a year faster/);
  });

  it('formats short amounts', () => {
    expect(short(1234)).toBe('$1,234');
    expect(short(45600)).toBe('$46k');
    expect(short(-2_160_000)).toBe('−$2.2m');
  });
});
