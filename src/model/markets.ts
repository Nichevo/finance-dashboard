/** Market update: the main share indexes and exchange rates. Pure, so it runs in tests. */
import type { PriceHistory } from './price';

export interface Market {
  label: string;
  /** The symbol Yahoo Finance uses, e.g. ^NZ50 or NZDUSD=X. */
  symbol: string;
  /** Exchange rates move in much smaller steps and are shown to four decimals. */
  fx: boolean;
  /** Interest rates (bond yields): moves are shown in percentage points, not percent. */
  rate: boolean;
  /** Left off the rebased chart: rates, exchange rates and the VIX swing on a different scale. */
  noChart: boolean;
}

/** Used when the sheet has no `market_indexes` setting. */
export const DEFAULT_MARKETS = [
  'NZX 50 (^NZ50)', 'ASX 200 (^AXJO)', 'S&P 500 (^GSPC)', 'Nasdaq (^IXIC)', 'Dow Jones (^DJI)', 'MSCI World (URTH)',
  'FTSE 100 UK (^FTSE)', 'Euro Stoxx 50 (^STOXX50E)', 'DAX Germany (^GDAXI)', 'Nikkei 225 Japan (^N225)', 'Hang Seng HK (^HSI)',
  'Emerging markets (EEM)', 'NZD/USD (NZDUSD=X)', 'NZD/AUD (NZDAUD=X)', 'US 10-year rate (^TNX)', 'Gold (GC=F)', 'Oil (CL=F)', 'VIX fear gauge (^VIX)',
].join(', ');

/** Share indexes drawn on the chart until others are picked. */
export const CHART_DEFAULT = ['^NZ50', '^AXJO', '^GSPC', 'URTH'];

/** Yahoo's US Treasury yield symbols: their level is already a percentage. */
const RATES = new Set(['^IRX', '^FVX', '^TNX', '^TYX']);

const SYMBOL = /^\^?[A-Z0-9][A-Z0-9.\-=]{0,14}$/;

/** Reads a comma list of "Label (SYMBOL)" or bare symbols. "none" turns the market update off. */
export function readMarkets(setting: string | undefined): Market[] {
  const text = (setting ?? '').trim() || DEFAULT_MARKETS;
  if (/^(none|off|no)$/i.test(text)) return [];
  const out: Market[] = [];
  for (const part of text.split(',')) {
    const p = part.trim();
    if (!p) continue;
    const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(p);
    const label = (m ? m[1] : p).trim() || (m ? m[2] : p).trim();
    const symbol = (m ? m[2] : p).trim().toUpperCase();
    if (!SYMBOL.test(symbol) || out.some((x) => x.symbol === symbol)) continue;
    const fx = /=X$/.test(symbol), rate = RATES.has(symbol);
    out.push({ label, symbol, fx, rate, noChart: fx || rate || symbol === '^VIX' || /=F$/.test(symbol) });
  }
  return out;
}

export interface MarketMoves {
  last: number;
  lastDate: string;
  /** Changes as fractions, null when the history doesn't reach back that far. */
  day: number | null;
  week: number | null;
  month: number | null;
  ytd: number | null;
  year: number | null;
  /** Against the highest close in the history (≤ 0). */
  fromHigh: number;
}

const back = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - days * 864e5).toISOString().slice(0, 10);

/** The last close on or before a date, or null if the history starts after it. */
export function closeOn(h: PriceHistory, iso: string): number | null {
  let v: number | null = null;
  for (let i = 0; i < h.dates.length && h.dates[i] <= iso; i++) v = h.closes[i];
  return v;
}

/** Day, week, month, year-to-date and one-year changes from a daily price history. */
export function marketMoves(h: PriceHistory, rate = false): MarketMoves | null {
  const n = h.closes.length;
  if (n < 2) return null;
  const last = h.closes[n - 1], lastDate = h.dates[n - 1];
  // For a rate, a move is the change in its level (a yield of 4.1 → 4.3 is +0.2 points), as a fraction like the rest.
  const vs = (from: number | null) => (from && from > 0 ? (rate ? (last - from) / 100 : last / from - 1) : null);
  // A year back needs a little slack: the first close in a one-year history can be a day or two later.
  const yearAgo = closeOn(h, back(lastDate, 365)) ?? (h.dates[0] <= back(lastDate, 358) ? h.closes[0] : null);
  return {
    last, lastDate,
    day: vs(h.closes[n - 2]),
    week: vs(closeOn(h, back(lastDate, 7))),
    month: vs(closeOn(h, back(lastDate, 30))),
    ytd: vs(closeOn(h, `${Number(lastDate.slice(0, 4)) - 1}-12-31`)),
    year: vs(yearAgo),
    fromHigh: rate ? (last - Math.max(...h.closes)) / 100 : last / Math.max(...h.closes) - 1,
  };
}

/** Several histories on shared dates, each rebased to 100 at the first date all of them have. */
export function rebaseTogether(hs: { key: string; h: PriceHistory }[]): { dates: string[]; lines: { key: string; values: number[] }[] } {
  const ok = hs.filter((x) => x.h.closes.length > 1);
  if (!ok.length) return { dates: [], lines: [] };
  const start = ok.map((x) => x.h.dates[0]).sort().at(-1)!;
  const dates = [...new Set(ok.flatMap((x) => x.h.dates.filter((d) => d >= start)))].sort();
  const lines = ok.map(({ key, h }) => {
    const base = closeOn(h, start)!;
    let i = 0, v = base;
    const values = dates.map((d) => {
      while (i < h.dates.length && h.dates[i] <= d) v = h.closes[i++];
      return (v / base) * 100;
    });
    return { key, values };
  });
  return { dates, lines };
}

/** Followed companies whose price moved by at least `limit` (a fraction) over the last week, biggest first. */
export function bigMoves(items: { name: string; week: number | null }[], limit: number): { name: string; week: number }[] {
  if (!(limit > 0)) return [];
  return items
    .filter((x): x is { name: string; week: number } => x.week != null && Number.isFinite(x.week) && Math.abs(x.week) >= limit)
    .sort((a, b) => Math.abs(b.week) - Math.abs(a.week));
}

/** The `move_alert` setting as a fraction ("10%", "10" or "0.1"); 10% when missing, 0 (off) for "none". */
export function moveAlertLimit(setting: string | undefined): number {
  const t = (setting ?? '').trim();
  if (!t) return 0.1;
  if (/^(none|off|no)$/i.test(t)) return 0;
  const n = parseFloat(t.replace('%', ''));
  if (!Number.isFinite(n) || n <= 0) return 0.1;
  return t.includes('%') || n >= 1 ? n / 100 : n;
}
