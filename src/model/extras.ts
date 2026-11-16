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
  bought: string;
  /** Years in use. */
  age: number;
  life: number;
  /** age ÷ life. */
  used: number;
  status: string;
  price: number;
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

/** Items still in use (no end date, and a status that isn't died, replaced, sold or gone). */
export function readAssets(grid: Grid | undefined, cfg: AppConfig, today: Date): Asset[] {
  if (!grid?.length) return [];
  const map = columnMap(cfg, 'asset_columns', { room: 'Room', item: 'Item', brand: 'Brand', bought: 'Purchase Date', ended: 'End Date', age: 'Years', life: 'Expected Life', status: 'Status', price: 'Market Price' });
  const hi = grid.findIndex((r) => r.some((c) => (c ?? '').trim().toLowerCase() === map.item.toLowerCase()));
  if (hi < 0) return [];
  const head = grid[hi].map((h) => (h ?? '').trim().toLowerCase());
  const col = (k: string) => head.indexOf((map[k] ?? '').toLowerCase());
  const c = Object.fromEntries(Object.keys(map).map((k) => [k, col(k)]));
  const get = (r: string[], k: string) => (c[k] >= 0 ? (r[c[k]] ?? '').trim() : '');
  const gone = /died|replaced|sold|gone|given|broken|dead/i;
  const out: Asset[] = [];
  for (const r of grid.slice(hi + 1)) {
    const item = get(r, 'item');
    if (!item || get(r, 'ended') || gone.test(get(r, 'status'))) continue;
    const life = toNumber(get(r, 'life'));
    const bought = parseDay(get(r, 'bought'));
    let age = toNumber(get(r, 'age'));
    if (!Number.isFinite(age) && Number.isFinite(bought)) age = (today.getTime() - bought) / (365.25 * 864e5);
    if (!Number.isFinite(age) || !Number.isFinite(life) || life <= 0) continue;
    out.push({ room: get(r, 'room'), item, brand: get(r, 'brand'), bought: get(r, 'bought').split(' ')[0], age, life, used: age / life, status: get(r, 'status'), price: toNumber(get(r, 'price')) });
  }
  return out.sort((a, b) => b.used - a.used);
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
