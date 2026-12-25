import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { buildLedger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { purchasesTab, sampleSheet } from '../sample/sampleSheet';
import { assetRooms, assetRows, roomTotals, dueShare, filterAssets, parseDay, partnerView, readAssets, readEndedAssets, upcoming, yearsLeft } from './extras';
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
    expect(a.map((x) => x.item)).toEqual(['TV', 'Laptop', 'Fridge', 'Dishwasher', 'Dryer', 'Bed', 'Ladder']);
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

describe('home assets with gaps in the list', () => {
  const grid = [
    ['Room', 'Item', 'Brand', 'Purchase Date', 'End Date', 'Years', 'Expected Life', 'Status', 'Paid (NZD)'],
    ['Hall', 'Mirror', 'Brand A', '', '', '126.8', '10', '', '$90'],
    ['Hall', 'Clock', 'Brand B', '01/Oct/2016', '', '10', '8', '', '$60'],
    ['Hall', '', 'Coat stand', '01/Oct/2024', '', '2', '20', '', '$120'],
    ['Hall', 'Lamp', 'Brand C', '', '', '3', '10', '', ''],
    ['Hall', 'Rug', 'Brand D', '01/Oct/2020', '', '6', '10', 'Gave it away', '$200'],
    ['Hall', 'Umbrella', 'Brand E', '', '01/Oct/2019', '119.8', '5', '', ''],
    [],
    ['Room', 'Item', 'Brand', 'Purchase Date', '', 'Years', 'Expected Life', 'Status', 'Paid (NZD)'],
    ['Hall', 'Bench', '', '', '', '', '15', '', '$300'],
  ];
  const a = readAssets(grid, cfg, today);

  it('doesn\'t take a missing purchase date for 1899', () => {
    expect(a.map((x) => [x.item, x.age])).toEqual([['Clock', 10], ['Lamp', 3], ['Coat stand', 2], ['Mirror', NaN]]);
    expect(filterAssets(a, { show: 'due' }, 0.8).map((x) => x.item)).toEqual(['Clock']);
    expect(filterAssets(a, { show: 'over' }, 0.8).map((x) => x.item)).toEqual(['Clock']);
    expect(filterAssets(a, { show: 'undated' }, 0.8).map((x) => x.item)).toEqual(['Mirror']);
    for (const sort of ['used', 'left', 'age', 'value'] as const) expect(filterAssets(a, { sort }, 0.8).at(-1)!.age, sort).toBeNaN();
    expect(roomTotals(a, 0.8).at(-1)).toMatchObject({ count: 4, due: 1, paid: 270 });
    expect(readEndedAssets(grid, cfg)).toEqual([expect.objectContaining({ lasted: 6 })]);
  });

  it('keeps what you mean to buy apart, and knows the row of each thing', () => {
    expect(assetRows(grid, cfg).filter((r) => r.planned)).toEqual([expect.objectContaining({ row: 9, item: 'Bench', paid: 300, life: 15 })]);
    expect(grid[a[0].row][1]).toBe('Clock');
  });
});

describe('filtering and sorting home assets', () => {
  const a = readAssets(purchasesTab(), cfg, today);
  const share = dueShare(cfg);

  it('lists rooms A to Z', () => {
    const rooms = assetRooms(a);
    expect(rooms).toEqual([...rooms].sort((x, y) => x.localeCompare(y)));
    expect(rooms.length).toBeGreaterThan(1);
  });

  it('filters by room, search text and how worn', () => {
    const room = a[0].room;
    expect(filterAssets(a, { room }, share).every((x) => x.room === room)).toBe(true);
    expect(filterAssets(a, { q: 'FRIDGE' }, share).map((x) => x.item)).toEqual(['Fridge']);
    expect(filterAssets(a, { show: 'due' }, share).length).toBe(4);
    expect(filterAssets(a, { show: 'over' }, share).every((x) => x.used >= 1)).toBe(true);
    expect(filterAssets(a, {}, share)).toEqual(a);
  });

  it('works out straight-line value and totals by room', () => {
    const f = a.find((x) => x.item === 'Fridge')!;
    expect(f.price).toBe(2300);
    expect(f.deprYear).toBe(150);
    expect(f.value).toBeCloseTo(1800 * Math.max(0, 1 - f.used), 6);
    expect(a.find((x) => x.item === 'TV')!.value).toBe(0);
    const t = roomTotals(a, share);
    const all = t[t.length - 1];
    expect(all.room).toBe('All rooms');
    expect(all.count).toBe(a.length);
    expect(all.paid).toBe(1000 + 1800 + 950 + 1500 + 1600 + 2200 + 129);
    const kitchen = t.find((x) => x.room === 'Kitchen')!;
    expect(kitchen.paid).toBe(2750);
    expect(t[0].paid).toBeGreaterThanOrEqual(t[1].paid);
  });

  it('sorts by years left, age, price and name', () => {
    const left = filterAssets(a, { sort: 'left' }, share).map(yearsLeft);
    expect(left).toEqual([...left].sort((x, y) => x - y));
    const ages = filterAssets(a, { sort: 'age' }, share).map((x) => x.age);
    expect(ages).toEqual([...ages].sort((x, y) => y - x));
    expect(filterAssets(a, { sort: 'price' }, share)[0].item).toBe('Laptop');
    const names = filterAssets(a, { sort: 'item' }, share).map((x) => x.item);
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y)));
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
