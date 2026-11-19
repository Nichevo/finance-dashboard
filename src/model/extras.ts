/**
 * The extra sections in More: home assets (things you own and how far through
 * their expected life they are), a partner section (when two people start
 * being modelled, food before and after, the plan's partner block and
 * reference rows), and planned one-offs coming up.
 *
 * Pure functions of the ledger, datasets and reference figures.
 */
import type { AppConfig } from '../config/appConfig';
import { listSetting } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { fromMonthIndex, monthIndex, monthRows, parseMonthLabel } from '../data/ledger';
import { toNumber } from '../data/types';
import type { EndedItem } from './assetGroups';
import { groupLives, groupOf, groupRules, lifeOf, roomRules } from './assetGroups';
import { evalFormula } from './formula';
import type { Plan } from './future';
import type { RefRow, Reference } from './reference';

type Grid = string[][];

function columnMap(cfg: AppConfig, key: string, defaults: Record<string, string>): Record<string, string> {
  const map = { ...defaults };
  for (const p of (cfg.settings[key] ?? '').split(';')) {
    const [k, v] = p.split('=').map((x) => x.trim());
    if (k && v) map[k.toLowerCase()] = v;
  }
  return map;
}

// ---------------------------------------------------------------------------
// Home assets

export interface Asset {
  room: string;
  item: string;
  brand: string;
  /** Related things it belongs with, e.g. Kitchen appliances (Category column, else from its name). */
  group: string;
  bought: string;
  /** Years in use. */
  age: number;
  life: number;
  /** No Expected Life in the sheet, so the group's default life is used. */
  lifeGuessed: boolean;
  /** age ÷ life. */
  used: number;
  status: string;
  /** Today's price to buy again: Replacement Cost if given, else Market Price (NaN if neither). */
  price: number;
  /** What was paid (NaN if not recorded). */
  paid: number;
  /** Straight-line value now: paid × (1 − used), never below 0. */
  value: number;
  /** Straight-line depreciation a year: paid ÷ expected life. */
  deprYear: number;
}

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "01/Mar/2008", "26/09/2014 14:36" or "2008-03-01" -> a UTC time, or NaN. */
export function parseDay(s: string): number {
  const t = s.trim().toLowerCase();
  let m = t.match(/^(\d{1,2})[/\- ]([a-z]{3})[a-z]*[/\- ](\d{4})/);
  if (m && MON.includes(m[2])) return Date.UTC(+m[3], MON.indexOf(m[2]), +m[1]);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
}

interface AssetRow {
  item: string;
  group: string;
  room: string;
  brand: string;
  boughtText: string;
  bought: number;
  ended: number;
  /** An end date or a died/replaced/sold status. */
  gone: boolean;
  /** Years column (NaN if blank). */
  years: number;
  life: number;
  lifeGuessed: boolean;
  status: string;
  price: number;
  paid: number;
}

function assetRows(grid: Grid | undefined, cfg: AppConfig): AssetRow[] {
  if (!grid?.length) return [];
  const map = columnMap(cfg, 'asset_columns', { room: 'Room', item: 'Item', brand: 'Brand', bought: 'Purchase Date', ended: 'End Date', age: 'Years', life: 'Expected Life', status: 'Status', price: 'Market Price', replace: 'Replacement Cost (NZD)', paid: 'Paid (NZD)', group: 'Category' });
  const hi = grid.findIndex((r) => r.some((c) => (c ?? '').trim().toLowerCase() === map.item.toLowerCase()));
  if (hi < 0) return [];
  const head = grid[hi].map((h) => (h ?? '').trim().toLowerCase());
  const col = (k: string) => head.indexOf((map[k] ?? '').toLowerCase());
  const c = Object.fromEntries(Object.keys(map).map((k) => [k, col(k)]));
  const get = (r: string[], k: string) => (c[k] >= 0 ? (r[c[k]] ?? '').trim() : '');
  const goneWords = /died|replaced|sold|gone|given|broken|dead/i;
  const rules = groupRules(cfg);
  const rooms = roomRules(cfg);
  const lives = groupLives(cfg);
  const out: AssetRow[] = [];
  for (const r of grid.slice(hi + 1)) {
    const item = get(r, 'item');
    if (!item || item.toLowerCase() === map.item.toLowerCase()) continue;
    const group = get(r, 'group') || groupOf(item, rules, get(r, 'room'), rooms);
    const given = toNumber(get(r, 'life'));
    const lifeGuessed = !(Number.isFinite(given) && given > 0);
    const replace = toNumber(get(r, 'replace'));
    out.push({
      item, group, room: get(r, 'room'), brand: get(r, 'brand'),
      boughtText: get(r, 'bought').split(' ')[0], bought: parseDay(get(r, 'bought')),
      ended: parseDay(get(r, 'ended')),
      gone: !!get(r, 'ended') || goneWords.test(get(r, 'status')),
      years: toNumber(get(r, 'age')),
      life: lifeGuessed ? lifeOf(lives, group) : given,
      lifeGuessed,
      status: get(r, 'status'),
      price: Number.isFinite(replace) && replace > 0 ? replace : toNumber(get(r, 'price')),
      paid: toNumber(get(r, 'paid')),
    });
  }
  return out;
}

const YEAR_MS = 365.25 * 864e5;

/**
 * Items still in use (no end date, and a status that isn't died, replaced, sold or gone).
 * A blank Expected Life takes its group's default life (see assetGroups).
 */
export function readAssets(grid: Grid | undefined, cfg: AppConfig, today: Date): Asset[] {
  const out: Asset[] = [];
  for (const r of assetRows(grid, cfg)) {
    if (r.gone) continue;
    let age = r.years;
    if (!Number.isFinite(age) && Number.isFinite(r.bought)) age = (today.getTime() - r.bought) / YEAR_MS;
    if (!Number.isFinite(age) || age < 0) continue;
    const { life, paid } = r;
    const used = age / life;
    out.push({
      room: r.room, item: r.item, brand: r.brand, group: r.group, bought: r.boughtText, age, life, lifeGuessed: r.lifeGuessed, used, status: r.status,
      price: r.price,
      paid,
      value: Number.isFinite(paid) ? paid * Math.max(0, 1 - used) : NaN,
      deprYear: Number.isFinite(paid) ? paid / life : NaN,
    });
  }
  return out.sort((a, b) => b.used - a.used);
}

/** Things no longer in use, with how long they lasted (end date − purchase date, else the Years column). */
export function readEndedAssets(grid: Grid | undefined, cfg: AppConfig): EndedItem[] {
  const out: EndedItem[] = [];
  for (const r of assetRows(grid, cfg)) {
    if (!r.gone) continue;
    const lasted = Number.isFinite(r.ended) && Number.isFinite(r.bought) ? (r.ended - r.bought) / YEAR_MS : r.years;
    if (Number.isFinite(lasted) && lasted > 0) out.push({ group: r.group, room: r.room, lasted, life: r.lifeGuessed ? NaN : r.life });
  }
  return out;
}

export type AssetSort = 'used' | 'left' | 'age' | 'price' | 'paid' | 'value' | 'item' | 'room';
export type AssetShow = 'all' | 'due' | 'over';
export interface AssetFilter {
  /** Matches item, brand, room, group or status, ignoring case. */
  q?: string;
  /** Exact room, or empty for every room. */
  room?: string;
  /** due: at or past the due share of expected life. over: past expected life. */
  show?: AssetShow;
  sort?: AssetSort;
}

/** Rooms in the list, A to Z. */
export const assetRooms = (items: Asset[]): string[] =>
  [...new Set(items.map((a) => a.room).filter(Boolean))].sort((a, b) => a.localeCompare(b));

/** Years of expected life left (negative once past it). */
export const yearsLeft = (a: Asset) => a.life - a.age;

/** Filters and sorts the home assets list. Ties keep the most worn first. */
export function filterAssets(items: Asset[], f: AssetFilter, share: number): Asset[] {
  const q = (f.q ?? '').trim().toLowerCase();
  const kept = items.filter((a) => {
    if (f.room && a.room !== f.room) return false;
    if (f.show === 'due' && a.used < share) return false;
    if (f.show === 'over' && a.used < 1) return false;
    return !q || [a.item, a.brand, a.room, a.group, a.status].some((t) => t.toLowerCase().includes(q));
  });
  const byUsed = (a: Asset, b: Asset) => b.used - a.used;
  const num = (x: number) => (Number.isFinite(x) ? x : -Infinity);
  const cmp: Record<AssetSort, (a: Asset, b: Asset) => number> = {
    used: byUsed,
    left: (a, b) => yearsLeft(a) - yearsLeft(b),
    age: (a, b) => b.age - a.age,
    price: (a, b) => num(b.price) - num(a.price),
    paid: (a, b) => num(b.paid) - num(a.paid),
    value: (a, b) => num(b.value) - num(a.value),
    item: (a, b) => a.item.localeCompare(b.item),
    room: (a, b) => a.room.localeCompare(b.room),
  };
  const c = cmp[f.sort ?? 'used'];
  return [...kept].sort((a, b) => c(a, b) || byUsed(a, b));
}

export interface RoomTotal {
  room: string;
  count: number;
  due: number;
  paid: number;
  value: number;
  deprYear: number;
  price: number;
}

/** Totals for each room (largest amount paid first), then an "All rooms" row. Blank amounts count as 0. */
export function roomTotals(items: Asset[], share: number): RoomTotal[] {
  const n = (x: number) => (Number.isFinite(x) ? x : 0);
  const add = (t: RoomTotal, a: Asset) => {
    t.count += 1;
    if (a.used >= share) t.due += 1;
    t.paid += n(a.paid);
    t.value += n(a.value);
    t.deprYear += n(a.deprYear);
    t.price += n(a.price);
  };
  const blank = (room: string): RoomTotal => ({ room, count: 0, due: 0, paid: 0, value: 0, deprYear: 0, price: 0 });
  const by = new Map<string, RoomTotal>();
  const all = blank('All rooms');
  for (const a of items) {
    const room = a.room || 'No room';
    if (!by.has(room)) by.set(room, blank(room));
    add(by.get(room)!, a);
    add(all, a);
  }
  return [...[...by.values()].sort((x, y) => y.paid - x.paid || x.room.localeCompare(y.room)), all];
}

/** Share of expected life at which an item counts as due (setting asset_due_share). */
export const dueShare = (cfg: AppConfig) => {
  const n = toNumber(cfg.settings.asset_due_share);
  return Number.isFinite(n) ? n : 0.9;
};

// ---------------------------------------------------------------------------
// Planned one-offs

export interface Upcoming {
  year: number;
  month: number;
  kind: string;
  amount: number;
  note: string;
}

/**
 * Planned amounts in the months after the last actual one. Setting "upcoming"
 * lists `amount field | note field | label` groups, comma separated;
 * default `oneoff | oneoff_comment | Planned`.
 */
export function upcoming(ledger: Ledger, months = 24): Upcoming[] {
  const last = ledger.lastActual;
  if (!last) return [];
  const groups = (listSetting(ledger.data.config, 'upcoming').length ? listSetting(ledger.data.config, 'upcoming') : ['oneoff | oneoff_comment | Planned'])
    .map((g) => g.split('|').map((x) => x.trim()));
  const start = monthIndex(last.year, last.month) + 1;
  const out: Upcoming[] = [];
  for (let i = start; i < start + months; i++) {
    const { year, month } = fromMonthIndex(i);
    const r = ledger.monthRow(year, month);
    if (!r) continue;
    for (const [amountKey, noteKey, label] of groups) {
      if (!amountKey || !ledger.has(amountKey)) continue;
      const amount = ledger.num(amountKey, r.row);
      const note = noteKey && ledger.has(noteKey) ? ledger.text(noteKey, r.row) : '';
      if (amount !== 0 || note) out.push({ year, month, kind: label || amountKey, amount, note });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Partner

export interface PartnerView {
  label: string;
  /** Month two people start being modelled, if known. */
  from: { year: number; month: number } | null;
  /** Average food a month in the 12 months before and after `from`. */
  food: { before: number; after: number } | null;
  /** The yearly plan's partner block in the first year it has partner income. */
  plan: { age: number; year: number; income: number; costs: number; lastAge: number } | null;
  /** Reference rows in the partner's group (e.g. visa fees). */
  reference: RefRow[];
}

export function partnerView(ledger: Ledger, plan: Plan | null, ref: Reference): PartnerView | null {
  const cfg = ledger.data.config;
  const label = cfg.settings.partner_label || 'Partner';
  const group = (cfg.settings.partner_ref_group || label).toLowerCase();
  const fromText = cfg.settings.partner_from || ref.text('partner_from');
  const from = fromText ? parseMonthLabel(fromText) : null;

  let food: PartnerView['food'] = null;
  const formula = cfg.settings.partner_food || '';
  if (from && formula) {
    const at = monthIndex(from.year, from.month);
    const avg = (rows: number[]) => (rows.length ? rows.reduce((s, r) => s + evalFormula(formula, (k) => ledger.num(k, r)), 0) / rows.length : NaN);
    const before = avg(monthRows(ledger, at - 12, at - 1));
    const after = avg(monthRows(ledger, at, at + 11));
    if (Number.isFinite(before) && Number.isFinite(after)) food = { before, after };
  }

  let block: PartnerView['plan'] = null;
  if (plan) {
    const ys = plan.years.filter((y) => y.parts.partner_income > 0);
    if (ys.length) {
      const y = ys[0];
      const p = y.parts;
      block = { age: y.age, year: y.year, income: p.partner_income, costs: p.partner_food + p.partner_travel + p.partner_misc + p.partner_fun, lastAge: ys[ys.length - 1].age };
    }
  }
  const reference = ref.rows.filter((r) => r.group.toLowerCase() === group);
  if (!from && !block && !reference.length) return null;
  return { label, from, food, plan: block, reference };
}
