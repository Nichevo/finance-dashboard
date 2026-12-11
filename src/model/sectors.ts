/**
 * Sectors: what drives each one, what it reacts to, who is leading, and how your money is spread
 * across them against the market. Pure functions of price histories, holdings and settings.
 *
 * Index sector weights are approximate built-in figures (late 2025) that a setting can replace:
 * `sector_weights:^NZ50`, `sector_weights:URTH` or `sector_weights:^GSPC`, e.g.
 * "Health care 25; Utilities 21; Industrials 19".
 */
import { weekly } from './glance';
import type { Holding } from './invest';
import { closeOn } from './markets';
import type { PriceHistory } from './price';

export const SECTORS = [
  'Information technology', 'Communication services', 'Consumer discretionary', 'Consumer staples', 'Financials',
  'Industrials', 'Health care', 'Energy', 'Materials', 'Real estate', 'Utilities',
] as const;
export type Sector = (typeof SECTORS)[number];

export interface SectorInfo { fund: string; about: string }

/** What drives each sector, in plain English, and its S&P 500 sector fund. */
export const SECTOR_INFO: Record<Sector, SectorInfo> = {
  'Information technology': { fund: 'XLK', about: 'Software, chips and computer makers. Priced on growth years ahead, so they swing more than the market and tend to fall when interest rates jump.' },
  'Communication services': { fund: 'XLC', about: 'Telecoms, media and internet platforms. Big platforms trade like technology; telecom networks like Spark or Chorus are steadier and pay dividends.' },
  'Consumer discretionary': { fund: 'XLY', about: 'Things people can put off buying: cars, retail, travel, casinos. Moves with jobs, wages and confidence, so it leads in recoveries and falls early in slowdowns.' },
  'Consumer staples': { fund: 'XLP', about: 'Food, drink and household goods people buy anyway. Steady earnings and dividends; usually holds up when the market falls and lags when it races.' },
  Financials: { fund: 'XLF', about: 'Banks, insurers and investment firms. Banks earn more when interest rates and the gap between short and long rates rise; bad loans hurt in recessions.' },
  Industrials: { fund: 'XLI', about: 'Transport, ports, airports, machinery and building firms. Tracks trade and the business cycle; fuel costs matter for airlines and freight.' },
  'Health care': { fund: 'XLV', about: 'Medical devices, drugs, hospitals and aged care. Demand is steady, so it is usually calmer than the market; NZ health care stocks are big in the NZX 50.' },
  Energy: { fund: 'XLE', about: 'Oil and gas producers and refiners. Moves mostly with the oil price; often rises when inflation does.' },
  Materials: { fund: 'XLB', about: 'Miners, chemicals, building materials and forestry. Moves with commodity prices and building activity, especially in China.' },
  'Real estate': { fund: 'XLRE', about: 'Property trusts owning offices, warehouses and malls. Rent income makes them bond-like, so they usually fall when interest rates rise.' },
  Utilities: { fund: 'XLU', about: 'Power, gas and water companies. Regulated, steady earnings and high dividends; they tend to fall when interest rates rise and hold up when the market falls. Big in the NZX 50 (Meridian, Contact, Mercury, Infratil).' },
};

/** A sector name from free text ("Health Care", "Tech", "Banks"), or null. */
export function canonicalSector(text: string | undefined): Sector | null {
  const s = (text ?? '').toLowerCase();
  const table: [RegExp, Sector][] = [
    [/real estate|reit|property/, 'Real estate'], [/information tech|\btech|software|semiconductor|^it$/, 'Information technology'],
    [/communic|media|telecom/, 'Communication services'], [/discretionary|retail|auto|leisure|casino/, 'Consumer discretionary'],
    [/staples|food|beverage|household/, 'Consumer staples'], [/financ|bank|insur/, 'Financials'],
    [/industr|transport|aero|defen|airline|airport/, 'Industrials'], [/health|pharma|medic|biotech/, 'Health care'],
    [/energy|oil|gas/, 'Energy'], [/material|mining|chemical|metal/, 'Materials'], [/utilit|electric|power|water/, 'Utilities'],
  ];
  return table.find(([re]) => re.test(s))?.[1] ?? null;
}

// ── Index weights ─────────────────────────────────────────────────────────────

const W = (text: string): Partial<Record<Sector, number>> => readWeights(text);

/** Approximate sector weights (%), late 2025. */
export const DEFAULT_WEIGHTS: Record<string, Partial<Record<Sector, number>>> = {
  URTH: W('Information technology 26; Financials 17; Industrials 11; Consumer discretionary 10; Health care 9; Communication services 9; Consumer staples 6; Energy 3.5; Materials 3; Utilities 2.7; Real estate 2'),
  '^GSPC': W('Information technology 34; Financials 13; Communication services 10; Consumer discretionary 10; Health care 9; Industrials 8; Consumer staples 5; Energy 3; Utilities 2.5; Real estate 2; Materials 1.8'),
  '^NZ50': W('Health care 26; Utilities 20; Industrials 20; Real estate 9; Communication services 7; Consumer discretionary 5; Consumer staples 4; Materials 3; Financials 3; Information technology 3'),
};

/** "Health care 25; Utilities 21" → weights by sector (unknown names skipped). */
export function readWeights(text: string | undefined): Partial<Record<Sector, number>> {
  const out: Partial<Record<Sector, number>> = {};
  for (const part of (text ?? '').split(/\s*[;\n]\s*/)) {
    const m = /^(.+?)\s+([\d.]+)\s*%?$/.exec(part.trim());
    const s = m ? canonicalSector(m[1]) : null;
    if (s && m) out[s] = (out[s] ?? 0) + parseFloat(m[2]);
  }
  return out;
}

export function weightsFor(symbol: string, settings: Record<string, string>): Partial<Record<Sector, number>> {
  const own = readWeights(settings[`sector_weights:${symbol}`]);
  return Object.keys(own).length ? own : DEFAULT_WEIGHTS[symbol] ?? {};
}

// ── Your sectors ──────────────────────────────────────────────────────────────

export interface YourSectors {
  /** Your money in each sector, in your currency, and as a share of what could be placed. */
  value: Partial<Record<Sector, number>>;
  share: Partial<Record<Sector, number>>;
  /** Value counted (direct holdings with a Sector plus funds spread by their index), and left out. */
  placed: number;
  left: number;
}

/**
 * Your money by sector. Holdings with a Sector column count there; share funds without one are
 * spread by the sector weights of the index they follow (`indexOf`, e.g. "^NZ50" or "URTH");
 * cash, bonds and anything else is left out.
 */
export function yourSectors(holdings: Pick<Holding, 'name' | 'value' | 'sector' | 'assetClass'>[], indexOf: (h: Pick<Holding, 'name' | 'assetClass'>) => string, settings: Record<string, string> = {}): YourSectors {
  const value: Partial<Record<Sector, number>> = {};
  let placed = 0, left = 0;
  const add = (s: Sector, v: number) => { value[s] = (value[s] ?? 0) + v; placed += v; };
  for (const h of holdings) {
    if (!Number.isFinite(h.value) || h.value <= 0) continue;
    const s = canonicalSector(h.sector);
    if (s) { add(s, h.value); continue; }
    const idx = /cash|term deposit|bond|fixed/i.test(h.assetClass ?? '') ? '' : indexOf(h);
    const w = idx ? weightsFor(idx === '^AXJO' || idx === 'EEM' ? 'URTH' : idx, settings) : {};
    const total = Object.values(w).reduce((t, x) => t + (x ?? 0), 0);
    if (!(total > 0)) { left += h.value; continue; }
    for (const [k, x] of Object.entries(w)) add(k as Sector, (h.value * (x ?? 0)) / total);
  }
  const share: Partial<Record<Sector, number>> = {};
  for (const [k, v] of Object.entries(value)) share[k as Sector] = placed > 0 ? (v ?? 0) / placed : 0;
  return { value, share, placed, left };
}

// ── Leaders and laggards ──────────────────────────────────────────────────────

const back = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - days * 864e5).toISOString().slice(0, 10);
/** Change over the last `days` days as a fraction, or null when the history is too short. */
export function ret(h: PriceHistory | null, days: number): number | null {
  if (!h?.closes.length) return null;
  const last = h.dates[h.dates.length - 1];
  const then = closeOn(h, back(last, days));
  return then && then > 0 && h.dates[0] <= back(last, days - 7) ? h.closes[h.closes.length - 1] / then - 1 : null;
}

export interface Leader { label: string; symbol: string; m3: number | null; m12: number | null; trend: 'turning up' | 'fading' | 'leading' | 'lagging' | '' }

/** Each line's return minus the index's over 3 and 12 months (fractions), best 3-month first. */
export function leaders(lines: { label: string; symbol: string; h: PriceHistory | null }[], index: PriceHistory | null): Leader[] {
  const i3 = ret(index, 91), i12 = ret(index, 365);
  return lines.map((l) => {
    const r3 = ret(l.h, 91), r12 = ret(l.h, 365);
    const m3 = r3 != null && i3 != null ? r3 - i3 : null, m12 = r12 != null && i12 != null ? r12 - i12 : null;
    const trend = m3 == null || m12 == null ? '' : m3 > 0.01 && m12 < -0.01 ? 'turning up' : m3 < -0.01 && m12 > 0.01 ? 'fading' : m3 > 0 && m12 > 0 ? 'leading' : m3 < 0 && m12 < 0 ? 'lagging' : '';
    return { label: l.label, symbol: l.symbol, m3, m12, trend } as Leader;
  }).sort((a, b) => (b.m3 ?? -9) - (a.m3 ?? -9));
}

// ── What each sector reacts to ────────────────────────────────────────────────

export interface Reacts {
  /** Beta against the market over the weeks measured. */
  beta: number | null;
  /** Average weekly move in weeks when the factor rose past its threshold, and how many weeks that was. */
  rates: { move: number; weeks: number } | null;
  oil: { move: number; weeks: number } | null;
  usd: { move: number; weeks: number } | null;
  weeks: number;
}

/** Thresholds for a "big" weekly rise: 10-year rate up 0.15 points, oil up 5%, US dollar index up 1%. */
export const REACT_THRESHOLDS = { rates: 0.15, oil: 0.05, usd: 0.01 };

/**
 * From weekly closes over up to `years`: the sector's beta to the market, and its average move in
 * weeks when rates, oil or the US dollar rose sharply. `rates` is a yield in percent (moves in points).
 */
export function reacts(sector: PriceHistory | null, f: { market: PriceHistory | null; rates: PriceHistory | null; oil: PriceHistory | null; usd: PriceHistory | null }, years = 5): Reacts | null {
  if (!sector?.closes.length) return null;
  const last = sector.dates[sector.dates.length - 1];
  const from = back(last, Math.round(years * 365.25));
  const ws = weekly(sector, from);
  const keys = [...ws.keys()].sort();
  const series = (h: PriceHistory | null) => (h ? weekly(h, from) : null);
  const mk = series(f.market), rt = series(f.rates), ol = series(f.oil), us = series(f.usd);
  const sRet: number[] = [], mRet: number[] = [];
  const hits = { rates: [] as number[], oil: [] as number[], usd: [] as number[] };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    const r = ws.get(b)! / ws.get(a)! - 1;
    if (!Number.isFinite(r)) continue;
    if (mk?.has(a) && mk.has(b)) { sRet.push(r); mRet.push(mk.get(b)! / mk.get(a)! - 1); }
    if (rt?.has(a) && rt.has(b) && rt.get(b)! - rt.get(a)! >= REACT_THRESHOLDS.rates) hits.rates.push(r);
    if (ol?.has(a) && ol.has(b) && ol.get(b)! / ol.get(a)! - 1 >= REACT_THRESHOLDS.oil) hits.oil.push(r);
    if (us?.has(a) && us.has(b) && us.get(b)! / us.get(a)! - 1 >= REACT_THRESHOLDS.usd) hits.usd.push(r);
  }
  let beta: number | null = null;
  if (sRet.length >= 40) {
    const ma = sRet.reduce((s, x) => s + x, 0) / sRet.length, mb = mRet.reduce((s, x) => s + x, 0) / mRet.length;
    let cov = 0, vb = 0;
    sRet.forEach((x, i) => { cov += (x - ma) * (mRet[i] - mb); vb += (mRet[i] - mb) ** 2; });
    beta = vb > 0 ? cov / vb : null;
  }
  const avg = (xs: number[]) => (xs.length >= 5 ? { move: xs.reduce((s, x) => s + x, 0) / xs.length, weeks: xs.length } : null);
  return { beta, rates: avg(hits.rates), oil: avg(hits.oil), usd: avg(hits.usd), weeks: keys.length - 1 };
}

/** The latest Company notes row with Kind `Sector` for a sector (Company = the sector's name). */
export function sectorNote<T extends { company: string; kind: string; date: string }>(notes: T[], sector: Sector): T | null {
  return notes.filter((n) => /^sector/i.test(n.kind) && canonicalSector(n.company) === sector).sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] ?? null;
}
