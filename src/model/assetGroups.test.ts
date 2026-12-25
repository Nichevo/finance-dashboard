import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { purchasesTab, sampleSheet } from '../sample/sampleSheet';
import {
  ASSET_DEFS, costNow, firstYear, groupLives, groupOf, groupRules, roomRules, groupSummaries, itemValueAt, lifeOf, replacements, replacementsByYear,
  sinkingFund, skippedGroups, valueCurves, valueShare,
} from './assetGroups';
import type { Asset } from './extras';
import { readAssets, readEndedAssets } from './extras';
import { defaultsOf } from './scenario';

const today = new Date('2026-10-05T00:00:00Z');
const cfg = parseConfig(sampleSheet().AppConfig);
const withSettings = (...rows: [string, string][]) =>
  parseConfig([...sampleSheet().AppConfig, ...rows.map(([k, v]) => ['setting', k, '', '', '', '', '', '', '', v, ''])]);
const x = defaultsOf(ASSET_DEFS);
const item = (o: Partial<Asset>): Asset => ({
  row: 0, room: 'Kitchen', item: 'Thing', brand: '', group: 'Kitchen appliances', bought: '', age: 0, life: 10, lifeGuessed: false, used: 0,
  status: '', price: NaN, paid: NaN, value: NaN, deprYear: NaN, ...o,
});

describe('asset groups', () => {
  const rules = groupRules(cfg);

  it('puts related things together from words in their names', () => {
    expect(groupOf('Fridge', rules)).toBe('Kitchen appliances');
    expect(groupOf('Coffee Table', rules)).toBe('Furniture');
    expect(groupOf('Coffee Machine', rules)).toBe('Kitchen appliances');
    expect(groupOf('Hairdrier', rules)).toBe('Personal care');
    expect(groupOf('Drier', rules)).toBe('Laundry & cleaning');
    expect(groupOf('Montior', rules)).toBe('Computers & IT');
    expect(groupOf('Fan/Heater/Purifier', rules)).toBe('Heating & air');
    expect(groupOf('Air purifier', rules)).toBe('Heating & air');
    expect(groupOf('Office Chair', rules)).toBe('Furniture');
    expect(groupOf('Tablet - 10 inch', rules)).toBe('Computers & IT');
    expect(groupOf('Car', rules)).toBe('Vehicles');
    expect(groupOf('Mystery box', rules)).toBe('Other');
  });

  it('falls back to the room when the name matches nothing', () => {
    const rooms = roomRules(cfg);
    expect(groupOf('Mystery box', rules, 'Kitchen', rooms)).toBe('Kitchen appliances');
    expect(groupOf('Mystery box', rules, 'Auto', rooms)).toBe('Vehicles');
    expect(groupOf('Mystery box', rules, 'Attic', rooms)).toBe('Other');
    // The name wins over the room.
    expect(groupOf('Fan', rules, 'Living Room', rooms)).toBe('Heating & air');
    const own = roomRules(withSettings(['asset_room_groups', 'Extras=Phones & wearables']));
    expect(groupOf('Gadget', rules, 'Extras', own)).toBe('Phones & wearables');
  });

  it('lets the settings add groups and change default lives', () => {
    const c = withSettings(['asset_groups', 'Bikes=bike, helmet'], ['asset_life', 'Computers & IT=4; Bikes=6']);
    expect(groupOf('Mountain bike', groupRules(c))).toBe('Bikes');
    const lives = groupLives(c);
    expect(lifeOf(lives, 'computers & it')).toBe(4);
    expect(lifeOf(lives, 'Bikes')).toBe(6);
    expect(lifeOf(lives, 'Unknown group')).toBe(8);
    expect(skippedGroups(cfg).has('property')).toBe(true);
    expect(skippedGroups(withSettings(['asset_skip_groups', ''])).size).toBe(0);
  });

  it('reads a Category column first and fills a blank expected life from the group', () => {
    const grid = [['Room', 'Item', 'Category', 'Years', 'Expected Life'], ['Office', 'Laptop', '', '2', ''], ['Garage', 'Thing', 'Tools', '1', '7']];
    const a = readAssets(grid, cfg, today);
    expect(a.find((i) => i.item === 'Laptop')).toMatchObject({ group: 'Computers & IT', life: 5, lifeGuessed: true });
    expect(a.find((i) => i.item === 'Thing')).toMatchObject({ group: 'Tools', life: 7, lifeGuessed: false });
  });

  it('works out how long past things lasted', () => {
    const ended = readEndedAssets(purchasesTab(), cfg);
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ group: 'Laundry & cleaning', room: 'Laundry' });
    expect(ended[0].lasted).toBeCloseTo((Date.UTC(2020, 4, 20) - Date.UTC(2012, 2, 1)) / (365.25 * 864e5), 6);
  });
});

describe('depreciation', () => {
  it('falls evenly, or faster at first, reaching nothing at the end of its life', () => {
    expect(valueShare(5, 10, 0)).toBe(0.5);
    expect(valueShare(5, 10, 1)).toBe(0.25);
    expect(valueShare(12, 10, 0)).toBe(0);
    expect(valueShare(-1, 10, 0)).toBe(0);
  });

  it('values an item over time, with replacements bought at the higher price', () => {
    const a = item({ age: 4, life: 10, paid: 1000, price: 1200 });
    expect(itemValueAt(a, 0, x)).toBeCloseTo(600);
    expect(itemValueAt(a, -4, x)).toBeCloseTo(1000);
    expect(itemValueAt(a, -5, x)).toBe(0);
    expect(itemValueAt(a, 6, { ...x, replace: 0 })).toBe(0);
    // Replaced 6 years from now at 1200 × 1.025^6, one year old 7 years from now.
    expect(itemValueAt(a, 7, x)).toBeCloseTo(1200 * 1.025 ** 6 * 0.9, 6);
    // Lasting longer keeps more value.
    expect(itemValueAt(a, 0, { ...x, lifeScale: 2 })).toBeCloseTo(800);
  });

  it('uses what was paid when there is no replacement price', () => {
    expect(costNow(item({ paid: 500 }))).toBe(500);
    expect(costNow(item({ paid: 500, price: 700 }))).toBe(700);
    expect(costNow(item({}))).toBeNaN();
  });
});

describe('things without a purchase date', () => {
  it('cost something to replace, but nobody knows when', () => {
    const all = [item({ age: NaN, used: NaN, paid: 400 }), item({ age: 9, used: 0.9, paid: 100 })];
    const [g] = groupSummaries(all, x, today);
    expect(g).toMatchObject({ count: 2, replaceAll: 500, setAside: 50 });
    expect(g.value).toBeCloseTo(10, 6);
    expect(replacements(all, x, today).map((r) => r.item.age)).toEqual([9]);
    expect(valueCurves(all, x, today).total.every(Number.isFinite)).toBe(true);
  });
});

describe('replacement estimates', () => {
  const items = readAssets(purchasesTab(), cfg, today);

  it('lists things past their life as due now, then later ones with price rises, and repeats', () => {
    const r = replacements(items, x, today);
    const tv = r.find((p) => p.item.item === 'TV')!;
    expect(tv).toMatchObject({ t: 0, overdue: true, year: 2026 });
    expect(r.some((p) => p.item.item === 'Bed')).toBe(false); // due in 2037, past ten years
    const bed = replacements(items, { ...x, years: 15 }, today).find((p) => p.item.item === 'Bed')!;
    expect(bed.overdue).toBe(false);
    expect(bed.t).toBeCloseTo(15 - bed.item.age, 6);
    expect(bed.cost).toBeCloseTo(1800 * 1.025 ** bed.t, 6);
    // A five-year laptop due now comes round again in five and ten years.
    const laptops = r.filter((p) => p.item.item === 'Laptop');
    expect(laptops.map((p) => p.t)).toEqual([0, 5, 10]);
    expect(laptops[1].repeat).toBe(true);
    expect(r.map((p) => p.t)).toEqual([...r.map((p) => p.t)].sort((a, b) => a - b));
  });

  it('adds up each year, and running totals against setting money aside', () => {
    const r = replacements(items, x, today);
    const by = replacementsByYear(r, x, today);
    expect(by).toHaveLength(11);
    expect(by[0].year).toBe(2026);
    expect(by.reduce((s, y) => s + y.count, 0)).toBe(r.length);
    expect(by.reduce((s, y) => s + y.cost, 0)).toBeCloseTo(r.reduce((s, p) => s + p.cost, 0), 6);
    const f = sinkingFund(by, 100);
    expect(f.saved.at(-1)).toBe(1100);
    expect(f.spent.at(-1)).toBeCloseTo(by.reduce((s, y) => s + y.cost, 0), 6);
  });

  it('sums each group, largest value first', () => {
    const g = groupSummaries(items, x, today, readEndedAssets(purchasesTab(), cfg));
    expect(g.map((s) => s.group).sort()).toEqual(['Computers & IT', 'Furniture', 'Garden & tools', 'Kitchen appliances', 'Laundry & cleaning', 'TV & audio']);
    expect(g[0].value).toBeGreaterThanOrEqual(g[1].value);
    const kitchen = g.find((s) => s.group === 'Kitchen appliances')!;
    expect(kitchen.count).toBe(2);
    expect(kitchen.paid).toBe(2750);
    expect(kitchen.replaceAll).toBe(2300 + 1100);
    expect(kitchen.setAside).toBeCloseTo(2300 / 12 + 1100 / 10, 6);
    expect(kitchen.next!.item.item).toBe('Fridge');
    expect(g.find((s) => s.group === 'Laundry & cleaning')!.lasted!.count).toBe(1);
    expect(g.reduce((s, x) => s + x.count, 0)).toBe(items.length);
  });
});

describe('value curves', () => {
  const items = readAssets(purchasesTab(), cfg, today);

  it('runs from the oldest purchase (up to 15 years back) to the years ahead, with a total', () => {
    const c = valueCurves(items, x, today);
    expect(c.t[0]).toBe(-13);
    expect(firstYear(items, today)).toBe(2013);
    expect(c.t.at(-1)).toBe(10);
    expect(c.year[c.now]).toBe(2026);
    const nowTotal = groupSummaries(items, x, today).reduce((s, g) => s + g.value, 0);
    expect(c.total[c.now]).toBeCloseTo(nowTotal, 6);
    c.total.forEach((v, i) => expect(v).toBeCloseTo(c.lines.reduce((s, l) => s + l.values[i], 0), 6));
  });

  it('starts from a chosen year', () => {
    const c = valueCurves(items, x, today, 5, 2020);
    expect(c.year[0]).toBe(2020);
    expect(c.year[c.now]).toBe(2026);
    expect(valueCurves(items, x, today, 5, 2030).year[0]).toBe(2026);
  });

  it('merges small groups into "Other groups"', () => {
    const c = valueCurves(items, x, today, 2);
    expect(c.lines.map((l) => l.group)).toHaveLength(3);
    expect(c.lines.at(-1)!.group).toBe('Other groups');
  });

  it('falls to nothing without replacements', () => {
    const c = valueCurves(items, { ...x, replace: 0, years: 25 }, today);
    expect(c.total.at(-1)).toBe(0);
  });
});
