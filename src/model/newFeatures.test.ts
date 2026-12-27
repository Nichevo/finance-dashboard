import { describe, expect, it } from 'vitest';
import { buildLedger, type Ledger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { hideMoney, makeFmt } from '../format';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { affordability, earliestRetirement } from './afford';
import { drift, readTargetMix } from './drift';
import { project, whatIfDefs, type Plan } from './future';
import { homeAlerts } from './insights';
import { readHoldings } from './invest';
import type { Txn } from './merchants';
import { bankTransactions } from './merchants';
import { expectedYears, keepPlan, onTrack, readKept, writeKept } from './onTrack';
import { isAtYearEnd, planOf } from './planOf';
import { outcomeRange, quantile, rng } from './range';
import { defaultsOf } from './scenario';
import { findSubscriptions } from './subscriptions';

const today = new Date('2026-10-05T00:00:00Z');
const setup = async () => {
  const data = await loadSheet(gridSource(sampleSheet()), () => today, () => gridSource(sampleHoldings()));
  const ledger = buildLedger(data);
  const plan = planOf(ledger, today)!;
  return { data, ledger, plan, cfg: data.config, a: defaultsOf(whatIfDefs(plan)) };
};

describe('on track against the plan', () => {
  it('compares investments with the plan moved evenly through the year', async () => {
    const { ledger, plan } = await setup();
    const t = onTrack(ledger, plan)!;
    const y = plan.years.find((x) => x.year === t.year)!;
    const next = plan.years[plan.years.indexOf(y) + 1];
    expect(t.month).toBe(ledger.lastActual!.month);
    expect(t.expected).toBeCloseTo(y.balance + ((next.balance - y.balance) * t.month) / 12, 6);
    expect(t.gap).toBeCloseTo(t.actual - t.expected, 6);
    expect(t.points).toHaveLength(13);
    expect(t.points.filter((p) => p.actual != null)).toHaveLength(t.month + 1);
  });

  it('can count only some balances', async () => {
    const { ledger, plan, cfg } = await setup();
    const all = onTrack(ledger, plan)!;
    cfg.settings.track_balances = 'fund_a';
    const one = onTrack(ledger, plan)!;
    delete cfg.settings.track_balances;
    expect(one.actual).toBeLessThan(all.actual);
  });

  /** The same plan for a sheet that writes down what there is at the end of each year. */
  const atEnds = (ledger: Ledger, plan: Plan): Plan => {
    const [now, next] = [2026, 2027].map((year) => ['fund_a', 'fund_b', 'retirement'].reduce((n, k) => n + ledger.num(k, ledger.monthRow(year, 12)!.row), 0));
    const ends = { ...plan, years: plan.years.map((y, i) => ({ ...y, balance: i === 0 ? now : i === 1 ? next : y.balance })) };
    return { ...ends, atYearEnd: isAtYearEnd(ledger, ends) };
  };

  it('knows a plan that has what there is at the end of each year', async () => {
    const { ledger, plan } = await setup();
    expect(expectedYears(plan)[0]).toMatchObject({ year: 2025, worth: plan.years[0].balance });
    const ends = atEnds(ledger, plan);
    expect([plan.atYearEnd, ends.atYearEnd]).toEqual([false, true]);
    const [first, second] = expectedYears(ends);
    expect(first).toMatchObject({ year: 2026, age: plan.years[0].age, worth: ends.years[0].balance });
    const { income, pension, inheritance, expenses, other, added } = plan.years[0];
    expect(second.added).toBeCloseTo(ends.years[1].added + income + pension + inheritance - expenses + other - added, 6);
    const t = onTrack(ledger, ends)!;
    expect(t.points[12].plan).toBeCloseTo(ends.years[0].balance, 6);
    // Nothing in the plan is about the year before, so it starts at what there was.
    expect(t.startGap).toBe(0);
  });

  it('goes by a plan that was kept, from the day that it was', async () => {
    const { ledger, plan } = await setup();
    const kept = keepPlan(ledger, plan, '2026-10-05')!;
    const now = onTrack(ledger, plan)!;
    expect(kept.from).toEqual({ year: 2026, month: now.month, worth: now.actual });
    expect(readKept(writeKept(kept))!.years).toHaveLength(kept.years.length);
    const t = onTrack(ledger, plan, readKept(writeKept(kept)))!;
    expect([t.kept, t.from, t.startGap]).toEqual(['2026-10-05', now.month, null]);
    expect(t.gap).toBeCloseTo(0, 1);
    expect(t.points[now.month - 1].plan).toBeNull();
    expect(t.points[12].plan).toBeCloseTo(now.points[12].plan!, 1);

    // A plan that changes later on makes no difference to it.
    const richer = { ...plan, years: plan.years.map((y) => ({ ...y, balance: y.balance * 1.5 })) };
    const earlier = { ...kept, from: { year: 2026, month: 3, worth: kept.from.worth - 9000 } };
    const later = onTrack(ledger, richer, earlier)!;
    expect(later.expected).toBeCloseTo(earlier.from.worth + ((t.points[12].plan! - earlier.from.worth) * (now.month - 3)) / 9, 1);
    expect(later.growth!.actual + later.added.actual).toBeCloseTo(9000, 1);
  });

  it('goes by the kept plan in the years after it, and by the sheet for the time before', async () => {
    const { ledger, plan } = await setup();
    const kept = keepPlan(ledger, plan, '2026-10-05')!;
    const last = { ...kept, from: { year: 2025, month: 8, worth: 1 }, years: [{ year: 2025, age: 39, worth: 200000, added: 0 }, ...kept.years] };
    expect(onTrack(ledger, plan, last)!.points[0].plan).toBe(200000);
    expect(onTrack(ledger, plan, { ...last, from: { year: 2025, month: 12, worth: 210000 } })!.points[0].plan).toBe(210000);
    expect(onTrack(ledger, plan, { ...kept, from: { ...kept.from, month: 12 } })).toEqual(onTrack(ledger, plan));
    expect(readKept(undefined)).toBeNull();
    expect(readKept([['Age'], ['40'], ['41']])).toBeNull();
  });
});

describe('can I afford it', () => {
  it('a one-off now costs more than its price by the end, through lost growth', async () => {
    const { plan, cfg, a } = await setup();
    const r = affordability(plan, a, cfg, { oneOff: 30000, monthly: 0, years: 0 });
    expect(r.costAtEnd).toBeGreaterThan(30000);
    expect(r.after.atEnd).toBeLessThan(r.before.atEnd);
  });

  it('a big enough monthly cost pushes the earliest retirement age later', async () => {
    const { plan, cfg, a } = await setup();
    const r = affordability(plan, a, cfg, { oneOff: 0, monthly: 1500, years: 0 });
    expect(r.earliest.before).not.toBeNull();
    expect(r.earliest.after == null || r.earliest.after > r.earliest.before!).toBe(true);
  });

  it('a cost for a few years costs less than one for good', async () => {
    const { plan, cfg, a } = await setup();
    const few = affordability(plan, a, cfg, { oneOff: 0, monthly: 500, years: 3 });
    const always = affordability(plan, a, cfg, { oneOff: 0, monthly: 500, years: 0 });
    expect(few.costAtEnd).toBeLessThan(always.costAtEnd);
  });

  it('the earliest age is one where the money lasts and the year before it does not', async () => {
    const { plan, cfg, a } = await setup();
    const e = earliestRetirement(plan, a, cfg)!;
    const at = (age: number) => project(plan, { ...a, fullAge: age, partAge: Math.min(a.partAge, age) }, cfg);
    expect(at(e).runsOut).toBeNull();
    if (e - 1 > plan.years[plan.start].age) expect(at(e - 1).runsOut).not.toBeNull();
  });
});

describe('range of outcomes', () => {
  it('is the same every time and orders its bands', async () => {
    const { plan, cfg, a } = await setup();
    const r1 = outcomeRange(plan, a, cfg, 200);
    const r2 = outcomeRange(plan, a, cfg, 200);
    expect(r1).toEqual(r2);
    expect(r1.success).toBeGreaterThan(0);
    expect(r1.success).toBeLessThanOrEqual(1);
    for (const b of r1.bands) expect(b.low).toBeLessThanOrEqual(b.mid);
    for (const b of r1.bands) expect(b.mid).toBeLessThanOrEqual(b.high);
  });

  it('with no spread it matches the steady projection', async () => {
    const { plan, cfg, a } = await setup();
    cfg.settings.whatif_volatility = '0';
    const r = outcomeRange(plan, a, cfg, 20);
    delete cfg.settings.whatif_volatility;
    const steady = project(plan, a, cfg);
    expect(r.atEnd.mid).toBeCloseTo(steady.atEnd, 2);
    expect(r.success).toBe(steady.runsOut == null ? 1 : 0);
  });

  it('a lower return makes it less likely to last', async () => {
    const { plan, cfg, a } = await setup();
    expect(outcomeRange(plan, { ...a, ret: 0.04 }, cfg, 200).success).toBeLessThan(outcomeRange(plan, a, cfg, 200).success);
  });

  it('helpers', () => {
    const r = rng(1);
    const xs = Array.from({ length: 1000 }, r);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });
});

const tx = (merchant: string, year: number, month: number, amount: number, column = 'streaming'): Txn =>
  ({ table: 't', year, month, column, category: 'fun', merchant, amount, description: '' });

describe('subscriptions', () => {
  const months = (from: [number, number], n: number) => Array.from({ length: n }, (_, i) => {
    const k = from[0] * 12 + from[1] - 1 + i;
    return [Math.floor(k / 12), (k % 12) + 1] as const;
  });

  it('finds a fixed monthly price, its rise, and leaves irregular shopping out', () => {
    const txns = [
      ...months([2025, 1], 21).map(([y, m]) => tx('Streamy', y, m, y === 2026 ? 24 : 22)),
      ...months([2025, 1], 21).flatMap(([y, m]) => [tx('Shop', y, m, 50 + m * 7), tx('Shop', y, m, 20), tx('Shop', y, m, 90)]),
    ];
    const s = findSubscriptions(txns)!;
    expect(s.items.map((x) => x.merchant)).toEqual(['Streamy']);
    const x = s.items[0];
    expect(x).toMatchObject({ kind: 'subscription', cadence: 'monthly', amount: 24, was: 22, yearly: 288, stopped: false });
    expect(s.rises.map((r) => r.merchant)).toEqual(['Streamy']);
  });

  it('flags one that stopped, finds yearly ones and skips ignored names and payments to people', () => {
    const txns = [
      ...months([2025, 1], 12).map(([y, m]) => tx('Gym', y, m, 60)),
      ...months([2025, 1], 21).map(([y, m]) => tx('Payment to a person or account', y, m, 100)),
      ...months([2025, 1], 21).map(([y, m]) => tx('Cloudy', y, m, 3)),
      tx('Insurer', 2024, 3, 400), tx('Insurer', 2025, 3, 410), tx('Insurer', 2026, 3, 440),
      tx('Latest', 2026, 9, 5),
    ];
    const s = findSubscriptions(txns, { ignore: ['cloudy'] })!;
    expect(s.items.find((x) => x.merchant === 'Gym')!.stopped).toBe(true);
    expect(s.stopped.map((x) => x.merchant)).toEqual(['Gym']);
    expect(s.items.find((x) => x.merchant === 'Insurer')).toMatchObject({ cadence: 'yearly', amount: 440, was: 410 });
    expect(s.items.some((x) => x.merchant === 'Cloudy' || x.merchant.startsWith('Payment'))).toBe(false);
  });

  it('finds the sample streaming subscription and its rise, and Home mentions it', async () => {
    const { ledger } = await setup();
    const s = findSubscriptions(bankTransactions(ledger))!;
    const st = s.items.find((x) => x.merchant === 'Streamflix')!;
    expect(st.kind).toBe('subscription');
    expect(st.rise).toBeCloseTo(0.08, 1);
    expect(homeAlerts(ledger, today, null, null).some((x) => /Streamflix went up/.test(x.title))).toBe(true);
  });
});

describe('mix against target', () => {
  it('reads the target mix in percent or fractions and scales it to 100%', async () => {
    const { cfg } = await setup();
    const t = readTargetMix({ ...cfg, settings: { ...cfg.settings, target_mix: 'A=60%; B=0.2; C=40' } });
    expect([...t.values()].reduce((s, x) => s + x, 0)).toBeCloseTo(1, 9);
    expect(t.get('a')).toBeCloseTo(0.6 / 1.2, 9);
  });

  it('works out the drift, the trades and the new money that needs no selling', async () => {
    const { data, cfg } = await setup();
    const d = drift(readHoldings(data.datasets.holdings), cfg)!;
    expect(d.lines.reduce((s, l) => s + l.share, 0)).toBeCloseTo(1, 9);
    expect(d.lines.reduce((s, l) => s + l.trade, 0)).toBeCloseTo(0, 6);
    expect(d.drifted.length).toBeGreaterThan(0);
    // After putting the new money in as suggested, every class is on target.
    const after = d.total + d.newMoney;
    for (const l of d.lines) expect((l.value + l.fromNewMoney) / after).toBeCloseTo(l.target, 6);
  });

  it('flags drift on Home and is quiet without a target', async () => {
    const { ledger, cfg } = await setup();
    expect(homeAlerts(ledger, today, null, null).some((x) => x.tab === 'investments' && /target mix/.test(x.title))).toBe(true);
    const saved = cfg.settings.target_mix;
    delete cfg.settings.target_mix;
    expect(homeAlerts(ledger, today, null, null).some((x) => /target mix/.test(x.title))).toBe(false);
    cfg.settings.target_mix = saved;
  });
});

describe('privacy mode', () => {
  it('hides dollar amounts in text and keeps percentages', () => {
    expect(hideMoney('Spent $1,234 (12% more), −$5k then NZ$1.2m, and $300.')).toBe('Spent $••• (12% more), $••• then $•••, and $•••.');
  });

  it('formats every amount as hidden', async () => {
    const { cfg } = await setup();
    const f = makeFmt(cfg, { hidden: true });
    expect(f.money(1234)).toBe('$•••');
    expect(f.short(-56000)).toBe('$•••');
    expect(f.pct(0.12)).toBe('12%');
    expect(makeFmt(cfg).money(1234)).toBe('$1,234');
  });
});

describe('inflation history', () => {
  it('reads cpi_YYYY reference rows, oldest first, at most the last 20 years', async () => {
    const { readReference, inflationHistory } = await import('./reference');
    const { data } = await setup();
    const h = inflationHistory(readReference(data.datasets.reference));
    expect(h.length).toBe(20);
    expect(h[0].year).toBeLessThan(h[h.length - 1].year);
    expect(h[h.length - 1].year).toBe(2025);
    expect(h[h.length - 1].value).toBeCloseTo(0.028, 9);
    expect(inflationHistory(readReference(data.datasets.reference), 3).map((x) => x.year)).toEqual([2023, 2024, 2025]);
  });
});

describe('NZ Super', () => {
  it('reads the rates, compares with the plan and re-runs other ages and amounts', async () => {
    const { readReference } = await import('./reference');
    const { pensionView } = await import('./pension');
    const { data, plan, cfg, a: own } = await setup();
    const a = { ...own, pensionAge: 65 };
    const v = pensionView(plan, a, cfg, readReference(data.datasets.reference));
    expect(v.rates.map((r) => r.key)).toEqual(['nzs_single_alone', 'nzs_single_sharing', 'nzs_couple', 'nzs_couple_each']);
    expect(v.rates[0].fortnightly).toBeCloseTo(28000 / 26, 6);
    expect(v.lawAge).toBe(65);
    expect(v.cases[0].outcome).toEqual(project(plan, a, cfg));
    const none = v.cases.find((c) => c.key === 'none')!;
    const later = v.cases.find((c) => c.key === 'age67')!;
    expect(none.outcome.atEnd).toBeLessThan(later.outcome.atEnd);
    expect(later.outcome.atEnd).toBeLessThan(v.cases[0].outcome.atEnd);
    expect(v.total).toBeCloseTo(v.years * v.planYearly, 6);
  });
});
