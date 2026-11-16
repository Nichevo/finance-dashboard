import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { buildLedger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { purchasesTab, sampleSheet } from '../sample/sampleSheet';
import { dueShare, parseDay, partnerView, readAssets, upcoming } from './extras';
import { readPlan } from './future';
import { readReference } from './reference';

const today = new Date('2026-10-05T00:00:00Z');
const cfg = parseConfig(sampleSheet().AppConfig);
const load = async () => {
  const data = await loadSheet(gridSource(sampleSheet()), () => today, () => gridSource(sampleHoldings()));
  return { data, ledger: buildLedger(data) };
};

describe('home assets', () => {
  it('reads dates in the shapes sheets use', () => {
    expect(parseDay('01/Mar/2008')).toBe(Date.UTC(2008, 2, 1));
    expect(parseDay('26/09/2014 14:36')).toBe(Date.UTC(2014, 8, 26));
    expect(parseDay('2020-05-20')).toBe(Date.UTC(2020, 4, 20));
  });

  it('keeps items still in use, most worn first', () => {
    const a = readAssets(purchasesTab(), cfg, today);
    expect(a.map((x) => x.item)).toEqual(['TV', 'Laptop', 'Fridge', 'Dishwasher', 'Dryer', 'Bed']);
    expect(a.find((x) => x.item === 'Fridge')!.used).toBeCloseTo((today.getTime() - Date.UTC(2015, 5, 1)) / (365.25 * 864e5) / 12, 3);
    expect(a.filter((x) => x.used >= dueShare(cfg)).length).toBe(4);
    expect(a.find((x) => x.item === 'Laptop')!.price).toBe(2400);
  });

  it('uses a Years column when there is one, and a renamed item column from the settings', () => {
    const grid = [['Room', 'Appliance', 'Years', 'Expected Life'], ['Kitchen', 'Oven', '9', '10']];
    const c = parseConfig([...sampleSheet().AppConfig, ['setting', 'asset_columns', '', '', '', '', '', '', '', 'item=Appliance', '']]);
    expect(readAssets(grid, c, today)[0]).toMatchObject({ item: 'Oven', age: 9, used: 0.9 });
  });
});

describe('coming up and partner', () => {
  it('lists planned one-offs after the last actual month', async () => {
    const { ledger } = await load();
    const u = upcoming(ledger);
    expect(u.length).toBeGreaterThan(0);
    expect(u.every((x) => x.year * 12 + x.month > 2026 * 12 + 9)).toBe(true);
    expect(u[0].kind).toBe('Planned');
  });

  it('compares food before and after two people start, and lists the partner reference rows', async () => {
    const { data, ledger } = await load();
    const p = partnerView(ledger, readPlan(data.datasets.plan, data.config, today), readReference(data.datasets.reference))!;
    expect(p.from).toEqual({ year: 2027, month: 3 });
    expect(p.food!.after - p.food!.before).toBeGreaterThan(200);
    expect(p.reference.map((r) => r.key)).toEqual(['visa_fee']);
    expect(p.plan).toBeNull();
  });
});
