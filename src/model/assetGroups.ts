/**
 * Home assets by group: which related things belong together (kitchen
 * appliances, computers, furniture…), how their value falls over time, and
 * when each will need replacing and roughly what that will cost.
 *
 * Groups come from an optional Category column, else from words in the item's
 * name (built-in list, extended by setting `asset_groups`). Each group has a
 * default useful life, used when an item has no Expected Life (setting
 * `asset_life` overrides it). Pure functions of (items, assumptions).
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Asset } from './extras';
import type { AssumptionDef, Assumptions } from './scenario';

export interface GroupRule {
  group: string;
  words: string[];
}

/** Built-in groups in match order (Computers before Furniture so a Tablet isn't a table): name, default useful life in years, words that start a word in the item's name. */
const DEFAULT_GROUPS: [string, number, string[]][] = [
  ['Property', 50, ['house', 'flat', 'apartment', 'unit', 'property', 'section', 'roof']],
  ['Vehicles', 12, ['car', 'ute', 'van', 'truck', 'motorbike', 'motorcycle', 'scooter', 'bike', 'bicycle', 'ebike', 'boat', 'trailer', 'caravan']],
  ['Computers & IT', 5, ['computer', 'pc', 'laptop', 'notebook', 'macbook', 'imac', 'monitor', 'montior', 'screen', 'nas', 'synology', 'server', 'router', 'modem', 'mesh', 'switch', 'hard', 'harddrive', 'ssd', 'drive', 'printer', 'tablet', 'ipad', 'kindle', 'e-reader', 'pencil', 'keyboard', 'mouse', 'webcam']],
  ['Furniture', 15, ['bed', 'mattress', 'couch', 'sofa', 'chair', 'stool', 'table', 'desk', 'bookshel', 'bookcase', 'shelf', 'shelv', 'draw', 'dresser', 'wardrobe', 'cabinet', 'cupboard', 'light', 'lamp', 'rug', 'ottoman']],
  ['Phones & wearables', 3, ['phone', 'iphone', 'mobile', 'smartphone', 'watch', 'ring', 'headphone', 'earphone', 'earbud', 'airpod', 'vr', 'headset']],
  ['Personal care', 5, ['glasses', 'sunglasses', 'reading glasses', 'toothbrush', 'oral', 'waterpik', 'hair', 'shaver', 'razor', 'trimmer', 'epilator']],
  ['TV & audio', 8, ['tv', 'television', 'chrome', 'chromecast', 'homepod', 'speaker', 'soundbar', 'sonos', 'stereo', 'amplifier', 'projector', 'console', 'playstation', 'xbox', 'camera', 'security']],
  ['Kitchen appliances', 8, ['fridge', 'freezer', 'refrigerator', 'oven', 'stove', 'cooktop', 'hob', 'rangehood', 'microwave', 'dishwasher', 'kettle', 'toaster', 'coffee', 'espresso', 'grinder', 'grider', 'frother', 'milk', 'rice', 'waffle', 'sandwich', 'ice', 'blender', 'mixer', 'food processor', 'scale', 'fryer', 'slow cooker', 'pressure cooker']],
  ['Laundry & cleaning', 10, ['washing', 'washer', 'drier', 'dryer', 'vacuum', 'vaccum', 'vacum', 'robot vac', 'iron', 'steam', 'mop']],
  ['Heating & air', 12, ['heat', 'heater', 'heatpump', 'fan', 'purifier', 'humidifier', 'dehumidifier', 'cooler', 'air', 'aircon', 'blanket', 'filter', 'water', 'fire', 'fireplace']],
  ['Garden & tools', 8, ['mower', 'lawn', 'blower', 'weed', 'whipper', 'chainsaw', 'saw', 'drill', 'driver', 'tool', 'ladder', 'bbq', 'barbecue', 'hose', 'blaster', 'waterblaster', 'compressor']],
  ['Fitness', 10, ['treadmill', 'rowing', 'rower', 'exercise', 'gym', 'weights', 'dumbbell', 'kettlebell', 'elliptical', 'spin']],
];

export const OTHER_GROUP = 'Other';
const OTHER_LIFE = 8;

function pairs(s: string | undefined): [string, string][] {
  return (s ?? '')
    .split(';')
    .map((p) => p.split('=').map((x) => x.trim()) as [string, string])
    .filter(([k, v]) => k && v);
}

/** Group rules: setting `asset_groups` (e.g. `Bikes=bike, helmet; Camping=tent`) first, then the built-in list. */
export function groupRules(cfg: AppConfig): GroupRule[] {
  const own = pairs(cfg.settings.asset_groups).map(([group, words]) => ({
    group,
    words: words.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean),
  }));
  return [...own, ...DEFAULT_GROUPS.map(([group, , words]) => ({ group, words }))];
}

/** Default useful life of each group (lower-case name -> years): built-in, then setting `asset_life` (e.g. `Computers & IT=4; Bikes=6`). */
export function groupLives(cfg: AppConfig): Map<string, number> {
  const m = new Map<string, number>(DEFAULT_GROUPS.map(([g, life]) => [g.toLowerCase(), life]));
  m.set(OTHER_GROUP.toLowerCase(), OTHER_LIFE);
  for (const [g, v] of pairs(cfg.settings.asset_life)) {
    const n = toNumber(v);
    if (Number.isFinite(n) && n > 0) m.set(g.toLowerCase(), n);
  }
  return m;
}

/** Default life for a group (the "Other" life when the group has none). */
export const lifeOf = (lives: Map<string, number>, group: string) => lives.get(group.toLowerCase()) ?? lives.get(OTHER_GROUP.toLowerCase()) ?? OTHER_LIFE;

/** Built-in group for things whose name matches nothing, by words in their room. */
const ROOM_GROUPS: [string, string[]][] = [
  ['Kitchen appliances', ['kitchen', 'pantry', 'scullery']],
  ['Laundry & cleaning', ['laundry']],
  ['Vehicles', ['auto', 'car', 'cars', 'vehicle', 'carport']],
  ['Garden & tools', ['garden', 'garage', 'outside', 'deck', 'yard', 'shed', 'patio']],
  ['Computers & IT', ['office', 'study']],
  ['Personal care', ['bathroom', 'ensuite']],
  ['Furniture', ['bedroom', 'living', 'lounge', 'dining', 'hallway', 'hall', 'family']],
];

/** Room fallback rules: setting `asset_room_groups` (e.g. `Extras=Phones & wearables; Garage=Fitness`) first, then the built-in list. */
export function roomRules(cfg: AppConfig): GroupRule[] {
  const own = pairs(cfg.settings.asset_room_groups).map(([room, group]) => ({ group, words: [room.toLowerCase()] }));
  return [...own, ...ROOM_GROUPS.map(([group, words]) => ({ group, words }))];
}

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
const firstMatch = (text: string, rules: GroupRule[]) => {
  const t = words(text);
  return rules.find((r) => r.words.some((w) => t.includes(words(w))))?.group;
};

/**
 * The first group with a word that starts a word in the item's name (so "Coffee Table" is
 * furniture, "Hairdrier" isn't laundry); when the name matches nothing, a group from its room.
 */
export function groupOf(item: string, rules: GroupRule[], room = '', rooms: GroupRule[] = []): string {
  return firstMatch(item, rules) ?? (room ? firstMatch(room, rooms) : undefined) ?? OTHER_GROUP;
}

/** Groups left out of the curves and replacement plan (setting `asset_skip_groups`, default Property). */
export function skippedGroups(cfg: AppConfig): Set<string> {
  const s = cfg.settings.asset_skip_groups;
  const list = s == null ? ['Property'] : s.split(',').map((x) => x.trim()).filter(Boolean);
  return new Set(list.map((x) => x.toLowerCase()));
}

// ---------------------------------------------------------------------------
// Assumptions

export const ASSET_DEFS: AssumptionDef[] = [
  { key: 'method', label: 'How value falls', min: 0, max: 1, step: 1, default: 0, format: 'choice', options: ['Evenly over its life', 'Faster at first'] },
  { key: 'lifeScale', label: 'Things last, against expected life', min: 0.5, max: 2, step: 0.05, default: 1, format: 'percent' },
  { key: 'priceRise', label: 'Replacement prices rise a year', min: 0, max: 0.1, step: 0.005, default: 0.025, format: 'percent' },
  { key: 'years', label: 'Years ahead', min: 3, max: 25, step: 1, default: 10, format: 'number' },
  { key: 'replace', label: 'Count replacements in the value', min: 0, max: 1, step: 1, default: 1, format: 'toggle' },
];

/** Cost to buy again today: replacement cost or market price, else what was paid (NaN if none). */
export const costNow = (a: Pick<Asset, 'price' | 'paid'>) => (Number.isFinite(a.price) && a.price > 0 ? a.price : Number.isFinite(a.paid) && a.paid > 0 ? a.paid : NaN);

/** Share of the original value left after `age` years of a `life`-year life. */
export function valueShare(age: number, life: number, method: number): number {
  if (age < 0) return 0;
  const left = Math.max(0, 1 - age / life);
  return method === 1 ? left * left : left;
}

const scaledLife = (a: Asset, x: Assumptions) => Math.max(0.25, a.life * (x.lifeScale ?? 1));

/** One item's value `t` years from now (negative t is the past), 0 when nobody knows how old it is. Replacements bought along the way count when `replace` is on. */
export function itemValueAt(a: Asset, t: number, x: Assumptions): number {
  if (!Number.isFinite(a.age)) return 0;
  const basis = Number.isFinite(a.paid) && a.paid > 0 ? a.paid : costNow(a);
  if (!Number.isFinite(basis)) return 0;
  const life = scaledLife(a, x);
  const age = a.age + t;
  if (age < 0) return 0;
  const end = Math.max(life, a.age); // an item already past its life is replaced now
  if (!x.replace || age < end || t <= 0) return basis * valueShare(age, life, x.method ?? 0);
  // Replaced at `end` (years of age), then every `life` years after.
  const since = age - end;
  const k = Math.floor(since / life);
  const boughtAt = end - a.age + k * life; // years from now
  const price = costNow(a);
  if (!Number.isFinite(price)) return 0;
  return price * (1 + (x.priceRise ?? 0)) ** boughtAt * valueShare(since - k * life, life, x.method ?? 0);
}

// ---------------------------------------------------------------------------
// Replacements

export interface Replacement {
  /** Years from now (0 = due now). */
  t: number;
  year: number;
  item: Asset;
  /** Estimated cost then, with the yearly price rise (NaN if the item has no price). */
  cost: number;
  /** Past its (scaled) life already. */
  overdue: boolean;
  /** A second or later replacement of the same thing within the horizon. */
  repeat: boolean;
}

/** Every replacement within `years` years, soonest first. Something already past its life is due now, and what has no age is left out. */
export function replacements(items: Asset[], x: Assumptions, today: Date): Replacement[] {
  const horizon = x.years ?? 10;
  const out: Replacement[] = [];
  const y0 = today.getUTCFullYear() + today.getUTCMonth() / 12 + today.getUTCDate() / 365.25;
  for (const a of items) {
    const life = scaledLife(a, x);
    const first = life - a.age;
    const price = costNow(a);
    let n = 0;
    for (let t = Math.max(0, first); t <= horizon; t += life, n++) {
      out.push({ t, year: Math.floor(y0 + t), item: a, cost: price * (1 + (x.priceRise ?? 0)) ** t, overdue: first <= 0 && n === 0, repeat: n > 0 });
    }
  }
  return out.sort((p, q) => p.t - q.t || q.item.used - p.item.used);
}

export interface YearCost {
  year: number;
  cost: number;
  count: number;
  /** Items with no price, so the cost is low by their amount. */
  unpriced: number;
}

/** Replacement cost in each calendar year from this one, `years` years ahead (empty years included). */
export function replacementsByYear(list: Replacement[], x: Assumptions, today: Date): YearCost[] {
  const y = today.getUTCFullYear();
  const out: YearCost[] = Array.from({ length: (x.years ?? 10) + 1 }, (_, i) => ({ year: y + i, cost: 0, count: 0, unpriced: 0 }));
  for (const r of list) {
    const row = out[r.year - y];
    if (!row) continue;
    row.count += 1;
    if (Number.isFinite(r.cost)) row.cost += r.cost;
    else row.unpriced += 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Groups

export interface GroupSummary {
  group: string;
  count: number;
  paid: number;
  /** Value now under the chosen method and life. */
  value: number;
  /** Value lost over the next year. */
  lossYear: number;
  /** Cost to replace everything today. */
  replaceAll: number;
  /** Today's cost spread over each item's life: what to set aside a year to replace things as they wear out. */
  setAside: number;
  /** Replacement cost within the next five years (with price rises). */
  soon: number;
  next: Replacement | null;
  /** Items with no price at all. */
  unpriced: number;
  /** How long things in this group that have ended actually lasted. */
  lasted: { years: number; count: number } | null;
}

export interface EndedItem {
  group: string;
  room: string;
  /** Years it was in use. */
  lasted: number;
  /** Its expected life, if known. */
  life: number;
}

/** Groups, largest value first; `ended` gives how long past items lasted. */
export function groupSummaries(items: Asset[], x: Assumptions, today: Date, ended: EndedItem[] = []): GroupSummary[] {
  const reps = replacements(items, { ...x, years: Math.max(5, x.years ?? 10) }, today);
  const by = new Map<string, Asset[]>();
  for (const a of items) by.set(a.group, [...(by.get(a.group) ?? []), a]);
  const out: GroupSummary[] = [];
  for (const [group, list] of by) {
    const n = (v: number) => (Number.isFinite(v) ? v : 0);
    const value = list.reduce((s, a) => s + itemValueAt(a, 0, x), 0);
    // Without replacements, so a replacement bought next year doesn't hide the fall.
    const later = list.reduce((s, a) => s + itemValueAt(a, 1, { ...x, replace: 0 }), 0);
    const mine = reps.filter((r) => r.item.group === group);
    const past = ended.filter((e) => e.group === group && e.lasted > 0);
    out.push({
      group,
      count: list.length,
      paid: list.reduce((s, a) => s + n(a.paid), 0),
      value,
      lossYear: value - later,
      replaceAll: list.reduce((s, a) => s + n(costNow(a)), 0),
      setAside: list.reduce((s, a) => s + n(costNow(a)) / scaledLife(a, x), 0),
      soon: mine.filter((r) => r.t < 5).reduce((s, r) => s + n(r.cost), 0),
      next: mine[0] ?? null,
      unpriced: list.filter((a) => !Number.isFinite(costNow(a))).length,
      lasted: past.length ? { years: past.reduce((s, e) => s + e.lasted, 0) / past.length, count: past.length } : null,
    });
  }
  return out.sort((p, q) => q.value - p.value || q.replaceAll - p.replaceAll || p.group.localeCompare(q.group));
}

export interface Curve {
  /** Years from now, e.g. -10 … 10. */
  t: number[];
  year: number[];
  /** Index of today in t. */
  now: number;
  lines: { group: string; values: number[] }[];
  total: number[];
}

/** Year of the oldest purchase among the items (this year if none). */
export const firstYear = (items: Asset[], today: Date) => today.getUTCFullYear() - Math.ceil(Math.max(0, ...items.map((a) => a.age).filter(Number.isFinite)));

/**
 * Value of each group's things over time, a year apart, from `fromYear` (default the
 * oldest purchase, at most 15 years back; never later than this year) to the assumptions'
 * years ahead. Groups after the `top` largest are merged into "Other groups".
 */
export function valueCurves(items: Asset[], x: Assumptions, today: Date, top = 5, fromYear?: number): Curve {
  const y0 = today.getUTCFullYear();
  const from = fromYear ?? Math.max(y0 - 15, firstYear(items, today));
  const start = Math.min(0, Math.round(from) - y0);
  const t = Array.from({ length: (x.years ?? 10) - start + 1 }, (_, i) => start + i);
  const y = today.getUTCFullYear();
  const groups = groupSummaries(items, x, today).map((g) => g.group);
  const keep = groups.slice(0, groups.length > top + 1 ? top : top + 1);
  const name = (g: string) => (keep.includes(g) ? g : 'Other groups');
  const by = new Map<string, number[]>();
  for (const g of [...keep, ...(keep.length < groups.length ? ['Other groups'] : [])]) by.set(g, t.map(() => 0));
  for (const a of items) {
    const row = by.get(name(a.group))!;
    t.forEach((tt, i) => (row[i] += itemValueAt(a, tt, x)));
  }
  const lines = [...by].map(([group, values]) => ({ group, values }));
  return { t, year: t.map((tt) => y + tt), now: t.indexOf(0), lines, total: t.map((_, i) => lines.reduce((s, l) => s + l.values[i], 0)) };
}

/** Running totals of replacement spending against setting aside `perYear` each year. */
export function sinkingFund(byYear: YearCost[], perYear: number): { spent: number[]; saved: number[] } {
  let s = 0, k = 0;
  const spent: number[] = [], saved: number[] = [];
  for (const r of byYear) {
    s += r.cost;
    k += perYear;
    spent.push(s);
    saved.push(k);
  }
  return { spent, saved };
}
