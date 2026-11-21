/**
 * Investments → Holdings: each holding's value, share of the portfolio, cost and
 * unrealised gain or loss, and flags when one company, platform, sector or
 * currency is too large a share.
 *
 * Pure functions of the holdings rows (see readHoldings) and the limits.
 * Values come from the holdings workbook as they are: shares priced there by a
 * live formula are as fresh as the sheet's last recalculation.
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Holding } from './invest';
import type { AssumptionDef, Assumptions } from './scenario';

export const HOLDING_DEFS: AssumptionDef[] = [
  { key: 'limit_company', label: 'Flag one company above', min: 0.02, max: 0.5, step: 0.01, default: 0.1, format: 'percent' },
  { key: 'limit_group', label: 'Flag one platform, sector or currency above', min: 0.1, max: 0.9, step: 0.01, default: 0.25, format: 'percent' },
];

/** Limits from the settings tab (limit_company, limit_group), else the defaults. */
export function limitDefaults(cfg: AppConfig): Assumptions {
  const out: Assumptions = {};
  for (const d of HOLDING_DEFS) {
    const n = toNumber(cfg.settings[d.key]);
    out[d.key] = Number.isFinite(n) && n > 0 ? (n > 1 ? n / 100 : n) : d.default;
  }
  return out;
}

export interface Line extends Holding {
  /** Ticker from brackets in the name, e.g. "Example Co (EXC) – 10 shares" → EXC. */
  ticker: string;
  /** Name without the ticker and the share count. */
  short: string;
  /** A single company's shares (not a fund or ETF). */
  company: boolean;
  weight: number;
  /** Value per unit when units are known. */
  price: number;
  /** Value minus cost when the cost is known. */
  gain: number;
  gainPct: number;
}

const TICKER = /\(([A-Z0-9][A-Z0-9.]{0,9})(?:[ ,][^)]*)?\)/;
const FUNDISH = /\b(etf|fund|trust|index|portfolio|kiwisaver)\b/i;

export function tickerOf(name: string): string {
  return TICKER.exec(name)?.[1] ?? '';
}

/** "Example Co (EXC) – 12.5 shares" → "Example Co"; "Growth fund – cash" stays as it is. */
export function shortName(name: string): string {
  const m = TICKER.exec(name);
  if (!m) return name.trim();
  return name.slice(0, m.index).replace(/[\s–-]+$/, '').trim() || name.trim();
}

const fin = (n: number | undefined) => (n != null && Number.isFinite(n) ? n : NaN);

export function lines(holdings: Holding[]): Line[] {
  const total = holdings.reduce((s, h) => s + h.value, 0);
  return holdings.map((h) => {
    const ticker = tickerOf(h.name);
    const units = fin(h.units), cost = fin(h.cost);
    const company = !!ticker && !FUNDISH.test(h.name) && !(fin(h.fee) > 0) && !/cash|term deposit|bond/i.test(h.assetClass);
    const gain = cost > 0 ? h.value - cost : NaN;
    return {
      ...h,
      ticker,
      short: shortName(h.name),
      company,
      weight: total > 0 ? h.value / total : 0,
      price: units > 0 ? h.value / units : NaN,
      gain,
      gainPct: cost > 0 ? gain / cost : NaN,
    };
  });
}

export interface Totals {
  value: number;
  /** Value and cost of the holdings that have a cost. */
  costedValue: number;
  cost: number;
  gain: number;
  gainPct: number;
  costed: number;
  count: number;
}

export function totals(ls: Line[]): Totals {
  const withCost = ls.filter((l) => Number.isFinite(l.gain));
  const cost = withCost.reduce((s, l) => s + (l.cost ?? 0), 0);
  const costedValue = withCost.reduce((s, l) => s + l.value, 0);
  return {
    value: ls.reduce((s, l) => s + l.value, 0),
    costedValue,
    cost,
    gain: costedValue - cost,
    gainPct: cost > 0 ? costedValue / cost - 1 : NaN,
    costed: withCost.length,
    count: ls.length,
  };
}

export type Kind = 'company' | 'platform' | 'sector' | 'currency';
export const KIND_LABEL: Record<Kind, string> = { company: 'Company', platform: 'Platform', sector: 'Sector', currency: 'Currency' };

export interface Exposure {
  kind: Kind;
  name: string;
  value: number;
  share: number;
  limit: number;
  over: boolean;
  /** Holdings counted in it. */
  from: string[];
}

/** Currency labels that aren't one foreign currency: your own, mixes and "other". */
function skipCurrency(c: string, home: string): boolean {
  return !c || c.toUpperCase() === home || /mix|other|hedged/i.test(c);
}

/**
 * The biggest exposures of each kind, as a share of all holdings:
 *  - company: single-company shares, lines with the same ticker added together
 *  - platform: where it is held
 *  - sector: the sector column (direct holdings; funds without one are left out)
 *  - currency: foreign currency exposure (your own currency and mixes left out; setting home_currency, default NZD)
 */
export function exposures(holdings: Holding[], limits: Assumptions, cfg?: AppConfig): Record<Kind, Exposure[]> {
  const ls = lines(holdings);
  const total = ls.reduce((s, l) => s + l.value, 0);
  const home = (cfg?.settings.home_currency || 'NZD').trim().toUpperCase();
  const lc = limits.limit_company ?? HOLDING_DEFS[0].default;
  const lg = limits.limit_group ?? HOLDING_DEFS[1].default;
  const group = (kind: Kind, keyOf: (l: Line) => string, nameOf: (l: Line) => string, limit: number): Exposure[] => {
    const m = new Map<string, Exposure>();
    for (const l of ls) {
      const k = keyOf(l);
      if (!k) continue;
      const e = m.get(k) ?? { kind, name: nameOf(l), value: 0, share: 0, limit, over: false, from: [] };
      e.value += l.value;
      e.from.push(l.short === e.name ? l.name : l.short);
      m.set(k, e);
    }
    return [...m.values()]
      .map((e) => ({ ...e, share: total > 0 ? e.value / total : 0, from: [...new Set(e.from)] }))
      .map((e) => ({ ...e, over: e.share > e.limit }))
      .sort((a, b) => b.value - a.value);
  };
  return {
    company: group('company', (l) => (l.company ? l.ticker : ''), (l) => l.short, lc),
    platform: group('platform', (l) => l.platform, (l) => l.platform, lg),
    sector: group('sector', (l) => (l.sector ?? '').toLowerCase(), (l) => l.sector ?? '', lg),
    currency: group('currency', (l) => (skipCurrency(l.currency, home) ? '' : l.currency.toUpperCase()), (l) => l.currency.toUpperCase(), lg),
  };
}

/** Everything over its limit, worst first (by how far over). */
export function flags(ex: Record<Kind, Exposure[]>): Exposure[] {
  return Object.values(ex).flat().filter((e) => e.over).sort((a, b) => b.share / b.limit - a.share / a.limit);
}
