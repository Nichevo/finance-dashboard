/**
 * Market update extras: regions and kinds for each symbol, moves in NZD, a written summary,
 * market mood, the currency effect on your overseas holdings, key dates and US sectors.
 * Pure functions of price moves and settings, so they run in tests.
 */
import type { Holding } from './invest';
import type { Market, MarketMoves } from './markets';

export type Region = 'NZ' | 'Australia' | 'US' | 'Europe' | 'Asia' | 'World';
export type Kind = 'shares' | 'currencies' | 'rates' | 'commodities' | 'mood';
export const REGIONS: Region[] = ['NZ', 'Australia', 'US', 'Europe', 'Asia', 'World'];
export const KINDS: { id: Kind; label: string }[] = [
  { id: 'shares', label: 'Shares' }, { id: 'currencies', label: 'Currencies' }, { id: 'rates', label: 'Rates' }, { id: 'commodities', label: 'Commodities' },
];

const REGION_OF: Record<string, Region> = {
  '^NZ50': 'NZ', '^AXJO': 'Australia', '^AORD': 'Australia', '^GSPC': 'US', '^IXIC': 'US', '^DJI': 'US', '^RUT': 'US',
  '^FTSE': 'Europe', '^STOXX50E': 'Europe', '^GDAXI': 'Europe', '^FCHI': 'Europe', '^N225': 'Asia', '^HSI': 'Asia',
  '000001.SS': 'Asia', '^KS11': 'Asia', '^BSESN': 'Asia', URTH: 'World', ACWI: 'World', VT: 'World', EEM: 'World',
};

/** Which region a share index belongs to, or null for anything else. */
export function regionOf(symbol: string): Region | null {
  return REGION_OF[symbol.toUpperCase()] ?? null;
}

export function kindOf(m: Pick<Market, 'symbol' | 'fx' | 'rate'>): Kind {
  if (m.fx) return 'currencies';
  if (m.rate) return 'rates';
  if (m.symbol === '^VIX') return 'mood';
  if (/=F$/.test(m.symbol)) return 'commodities';
  return 'shares';
}

/** The currency a symbol is priced in, from Yahoo's answer or its region. */
export function quoteCurrency(symbol: string, given: string): string {
  if (given) return given.toUpperCase();
  const r = regionOf(symbol);
  return r === 'NZ' ? 'NZD' : r === 'Australia' ? 'AUD' : 'USD';
}

/** The NZD/xxx symbol for a currency, or null for NZD and currencies without one in the list. */
export const nzdPair = (cur: string): string | null => (cur === 'NZD' ? null : `NZD${cur.toUpperCase()}=X`);

/**
 * A move as a NZ investor sees it: (1 + move) ÷ (1 + the NZD's move against that currency) − 1.
 * NZD moves stay as they are. Null when the exchange-rate move isn't known.
 */
export function inNzd(move: number | null, cur: string, nzdMove: number | null): number | null {
  if (move == null) return null;
  if (cur === 'NZD') return move;
  if (nzdMove == null) return null;
  return (1 + move) / (1 + nzdMove) - 1;
}

/** All the moves of a row converted to NZD with the matching NZD moves. fromHigh is left as it is. */
export function movesInNzd(m: MarketMoves, cur: string, fx: MarketMoves | null): MarketMoves {
  if (cur === 'NZD') return m;
  const c = (k: 'day' | 'week' | 'month' | 'ytd' | 'year') => inNzd(m[k], cur, fx ? fx[k] : null);
  return { ...m, day: c('day'), week: c('week'), month: c('month'), ytd: c('ytd'), year: c('year') };
}

export type Period = 'day' | 'week' | 'month' | 'year';

/** Average move of each region's share indexes. */
export function regionMoves(rows: { symbol: string; moves: MarketMoves | null }[], period: Period): { region: Region; move: number | null; count: number }[] {
  return REGIONS.map((region) => {
    const ms = rows.filter((r) => regionOf(r.symbol) === region).map((r) => r.moves?.[period]).filter((x): x is number => x != null && Number.isFinite(x));
    return { region, move: ms.length ? ms.reduce((s, x) => s + x, 0) / ms.length : null, count: ms.length };
  }).filter((r) => r.count > 0);
}

const pc = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const PERIOD_WORD: Record<Period, string> = { day: 'on the day', week: 'this week', month: 'this month', year: 'over the year' };

export interface MoodInfo { vix: number | null; vixLow: number | null; vixHigh: number | null; nearHigh: number; shareCount: number }

/**
 * A few sentences on the market from the numbers, by fixed rules (no AI service):
 * which regions led and lagged, the NZD against the US dollar, US 10-year rates and the VIX.
 */
export function marketSummary(input: {
  regions: { region: Region; move: number | null }[];
  nzdUsd: number | null;
  us10: number | null;
  mood: MoodInfo | null;
  period: Period;
}): string {
  const { regions, nzdUsd, us10, mood, period } = input;
  const out: string[] = [];
  const known = regions.filter((r): r is { region: Region; move: number } => r.move != null);
  if (known.length) {
    const up = known.filter((r) => r.move > 0).length;
    const sorted = [...known].sort((a, b) => b.move - a.move);
    const best = sorted[0], worst = sorted[sorted.length - 1];
    const lead = up === known.length ? 'Shares rose everywhere' : up === 0 ? 'Shares fell everywhere' : up >= known.length / 2 ? 'Shares rose in most regions' : 'Shares fell in most regions';
    out.push(`${lead} ${PERIOD_WORD[period]}${known.length > 1 ? `, led by ${best.region} (${pc(best.move)})` : ` (${best.region} ${pc(best.move)})`}${known.length > 1 && worst !== best ? ` with ${worst.region} weakest (${pc(worst.move)})` : ''}.`);
  }
  if (nzdUsd != null && Math.abs(nzdUsd) >= 0.001) {
    out.push(`The NZD ${nzdUsd > 0 ? 'rose' : 'fell'} ${pc(Math.abs(nzdUsd)).replace('+', '')} against the US dollar, which ${nzdUsd > 0 ? 'trims' : 'adds to'} overseas returns in NZD.`);
  } else if (nzdUsd != null) out.push('The NZD was steady against the US dollar.');
  if (us10 != null) {
    const pts = Math.round(us10 * 10000); // a rate move is a fraction of 100 points
    out.push(pts === 0 ? 'US 10-year rates were unchanged.' : `US 10-year rates ${pts > 0 ? 'rose' : 'fell'} ${Math.abs(pts)} basis point${Math.abs(pts) === 1 ? '' : 's'}.`);
  }
  if (mood?.vix != null && mood.vixLow != null && mood.vixHigh != null) {
    const v = mood.vix;
    const word = v < mood.vixLow ? 'calm, below its usual range' : v > mood.vixHigh ? 'nervous, above its usual range' : 'within its usual range';
    out.push(`The VIX is ${v.toFixed(1)}: ${word} (${mood.vixLow.toFixed(0)}–${mood.vixHigh.toFixed(0)} over the last year).`);
  }
  return out.join(' ');
}

/** The middle 80% of a series (10th and 90th percentiles). */
export function usualRange(values: number[]): { low: number; high: number } | null {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (v.length < 20) return null;
  const q = (p: number) => { const i = (v.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return v[lo] + (v[hi] - v[lo]) * (i - lo); };
  return { low: q(0.1), high: q(0.9) };
}

/** Share indexes within `within` (5%) of their 52-week high. */
export function nearHighs(rows: { moves: MarketMoves | null; kind: Kind }[], within = 0.05): { near: number; count: number } {
  const shares = rows.filter((r) => r.kind === 'shares' && r.moves);
  return { near: shares.filter((r) => r.moves!.fromHigh >= -within).length, count: shares.length };
}

// ── Currency effect on your holdings ──────────────────────────────────────────

/** The currency a holding's value moves with: USD, AUD or other three-letter codes; "unhedged" global mixes count as USD; NZD and hedged count as NZD. */
export function exposureCurrency(h: Pick<Holding, 'currency' | 'assetClass'>): string {
  const c = (h.currency ?? '').trim();
  if (/^[A-Z]{3}$/.test(c.toUpperCase()) && c.length === 3) return c.toUpperCase();
  if (/unhedged/i.test(c)) return 'USD';
  return 'NZD';
}

export interface CurrencyEffect { currency: string; value: number; nzdMove: number; effect: number }

/**
 * How much exchange-rate moves alone changed your overseas holdings in NZD over a period:
 * value × (1 ÷ (1 + NZD move) − 1) for each currency. Only currencies with a known NZD move.
 */
export function currencyEffect(holdings: Pick<Holding, 'currency' | 'assetClass' | 'value'>[], nzdMoves: Record<string, number | null>): { rows: CurrencyEffect[]; total: number; exposed: number } {
  const by = new Map<string, number>();
  for (const h of holdings) {
    const c = exposureCurrency(h);
    if (c === 'NZD' || !Number.isFinite(h.value)) continue;
    by.set(c, (by.get(c) ?? 0) + h.value);
  }
  const rows: CurrencyEffect[] = [];
  for (const [currency, value] of by) {
    const m = nzdMoves[currency];
    if (m == null) continue;
    rows.push({ currency, value, nzdMove: m, effect: value * (1 / (1 + m) - 1) });
  }
  rows.sort((a, b) => b.value - a.value);
  return { rows, total: rows.reduce((s, r) => s + r.effect, 0), exposed: rows.reduce((s, r) => s + r.value, 0) };
}

// ── Your move split into share prices and currency ───────────────────────────

/**
 * The price that stands in for a holding: its own share when the name carries a ticker in brackets
 * (e.g. "Example Co (EXC)"), else a market index for its asset class. Empty for cash and unknowns.
 */
export function proxySymbol(h: Pick<Holding, 'name' | 'assetClass' | 'region'>): string {
  const a = h.assetClass ?? '';
  if (/cash|term deposit|bond|fixed/i.test(a)) return '';
  const m = /\(([A-Z0-9.]{1,10})\)/.exec(h.name ?? '');
  if (m) {
    const country = /nz|new zealand/i.test(a) || /new zealand/i.test(h.region ?? '') ? 'NZ' : /austral/i.test(a) || /australia/i.test(h.region ?? '') ? 'AU' : '';
    return m[1].includes('.') || !country ? m[1] : `${m[1]}.${country === 'NZ' ? 'NZ' : 'AX'}`;
  }
  if (/nz|new zealand|home/i.test(a)) return '^NZ50';
  if (/austral/i.test(a)) return '^AXJO';
  if (/\bus\b|united states|american/i.test(a)) return '^GSPC';
  if (/emerging/i.test(a)) return 'EEM';
  if (/global|world|international|overseas|shares|equit/i.test(a)) return 'URTH';
  return '';
}

export interface MoveSplit {
  /** Estimated change in NZD from share prices (in their own currency) and from the NZD's moves. */
  shares: number;
  currency: number;
  /** Holdings value covered by a price, and what was left out (cash, bonds, no price). */
  covered: number;
  left: number;
  rows: { symbol: string; value: number; move: number; effect: number }[];
}

/**
 * Estimate of how much your holdings moved over a period, split into share prices and currency:
 * value × price move (local currency), plus value × (1 ÷ (1 + NZD move) − 1) for unhedged overseas
 * holdings. Uses the latest holdings values, so it is a guide, not a valuation.
 */
export function moveSplit(holdings: Pick<Holding, 'name' | 'assetClass' | 'region' | 'currency' | 'value'>[], priceMoves: Record<string, number | null>, nzdMoves: Record<string, number | null>): MoveSplit {
  const by = new Map<string, { value: number; move: number }>();
  let left = 0, currency = 0;
  for (const h of holdings) {
    if (!Number.isFinite(h.value) || h.value <= 0) continue;
    const sym = proxySymbol(h), m = sym ? priceMoves[sym] : null;
    if (m == null) { left += h.value; continue; }
    const r = by.get(sym) ?? { value: 0, move: m };
    r.value += h.value;
    by.set(sym, r);
    const c = exposureCurrency(h), n = c === 'NZD' ? null : nzdMoves[c];
    if (n != null) currency += h.value * (1 / (1 + n) - 1);
  }
  const rows = [...by.entries()].map(([symbol, r]) => ({ symbol, value: r.value, move: r.move, effect: r.value * r.move })).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
  return { shares: rows.reduce((s, r) => s + r.effect, 0), currency, covered: rows.reduce((s, r) => s + r.value, 0), left, rows };
}

// ── Key dates ─────────────────────────────────────────────────────────────────

export interface MarketDate { date: string; title: string }

/** The `market_dates` setting: "2026-12-10 Fed rate decision; 2027-02-18 RBNZ OCR decision". */
export function readMarketDates(text: string | undefined): MarketDate[] {
  return (text ?? '').split(/\s*[;\n]\s*/).map((p) => {
    const m = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/.exec(p.trim());
    return m ? { date: m[1], title: m[2].trim() } : null;
  }).filter((x): x is MarketDate => !!x).sort((a, b) => a.date.localeCompare(b.date));
}

/** Dates from today up to `days` ahead. */
export function upcomingDates(list: MarketDate[], today: string, days = 30): MarketDate[] {
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
  return list.filter((d) => d.date >= today && d.date <= end);
}

// ── Sectors, movers and rates ─────────────────────────────────────────────────

/** The S&P 500's 11 sectors through their SPDR sector funds. */
export const US_SECTORS: { symbol: string; label: string }[] = [
  { symbol: 'XLK', label: 'Technology' }, { symbol: 'XLC', label: 'Communication' }, { symbol: 'XLY', label: 'Consumer discretionary' },
  { symbol: 'XLF', label: 'Financials' }, { symbol: 'XLI', label: 'Industrials' }, { symbol: 'XLV', label: 'Health care' },
  { symbol: 'XLB', label: 'Materials' }, { symbol: 'XLP', label: 'Consumer staples' }, { symbol: 'XLRE', label: 'Real estate' },
  { symbol: 'XLU', label: 'Utilities' }, { symbol: 'XLE', label: 'Energy' },
];

/** Yahoo's US Treasury yields: 13-week, 5-year and 10-year. */
export const US_RATES: { symbol: string; label: string }[] = [
  { symbol: '^IRX', label: 'US 3-month' }, { symbol: '^FVX', label: 'US 5-year' }, { symbol: '^TNX', label: 'US 10-year' },
];

/** Biggest risers and fallers over a period, `n` of each. */
export function movers<T extends { move: number | null }>(rows: T[], n = 3): { up: T[]; down: T[] } {
  const ok = rows.filter((r): r is T & { move: number } => r.move != null && Number.isFinite(r.move));
  return {
    up: ok.filter((r) => r.move > 0).sort((a, b) => b.move - a.move).slice(0, n),
    down: ok.filter((r) => r.move < 0).sort((a, b) => a.move - b.move).slice(0, n),
  };
}

// ── Headlines behind the moves ────────────────────────────────────────────────

/** News search for a sector or company move over the chosen period (Google News understands `when:`). */
export function moveQuery(subject: string, span: 'day' | 'week', kind: 'sector' | 'company'): string {
  const what = kind === 'sector' ? `${subject.replace(/^Consumer /, 'consumer ')} stocks` : `"${subject}" shares`;
  return `${what} when:${span === 'day' ? '2d' : '7d'}`;
}

/** The items worth a headline: the `n` biggest moves either way (by size), so only a few searches run. */
export function biggestMoves<T extends { move: number | null }>(rows: T[], n = 2): T[] {
  const m = movers(rows, n);
  return [...m.up, ...m.down];
}

/** The newest headline from the last `days` before `today`, skipping ones that are only a price list or a ticker. */
export function pickHeadline<T extends { title: string; date: string }>(items: T[], today: string, days: number): T | null {
  const from = Date.parse(`${today}T00:00:00Z`) - days * 864e5;
  return items
    .filter((x) => x.title && (!x.date || Date.parse(`${x.date}T00:00:00Z`) >= from) && !/^(stock|share) (price|quote)|\bstock price today\b|^[A-Z.]{2,8}$/i.test(x.title))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] ?? null;
}

/** The `ocr` setting ("2.25" or "2.25%") as a percentage number, and `ocr_next` as a date. */
export function readOcr(settings: Record<string, string>): { rate: number | null; next: string } {
  const n = parseFloat((settings.ocr ?? '').replace('%', ''));
  const next = /^\d{4}-\d{2}-\d{2}$/.test((settings.ocr_next ?? '').trim()) ? settings.ocr_next.trim() : '';
  return { rate: Number.isFinite(n) ? n : null, next };
}

/** Chart periods: how many days back each one starts (YTD from 1 January). */
export type ChartPeriod = '1m' | '3m' | 'ytd' | '1y' | '5y';
export const CHART_PERIODS: { id: ChartPeriod; label: string }[] = [
  { id: '1m', label: '1M' }, { id: '3m', label: '3M' }, { id: 'ytd', label: 'YTD' }, { id: '1y', label: '1Y' }, { id: '5y', label: '5Y' },
];
export function periodStart(p: ChartPeriod, lastDate: string): string {
  const back = (d: number) => new Date(Date.parse(`${lastDate}T00:00:00Z`) - d * 864e5).toISOString().slice(0, 10);
  if (p === '1m') return back(30);
  if (p === '3m') return back(91);
  if (p === 'ytd') return `${Number(lastDate.slice(0, 4)) - 1}-12-31`;
  if (p === '1y') return back(365);
  return back(5 * 365 + 1);
}
