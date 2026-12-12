/** Share price history from Yahoo Finance chart data or a Stooq CSV, and simple figures from it. Pure, so it runs in tests. */
export interface PriceHistory {
  symbol: string;
  currency: string;
  dates: string[];
  closes: number[];
  /** Shares traded each day, lined up with dates, when the source gives them (Yahoo does). */
  volumes?: number[];
  /** Dividends paid (per share) and share splits in the range, when the source gives them (Yahoo does). */
  dividends?: { date: string; amount: number }[];
  splits?: { date: string; ratio: number }[];
}

const iso = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);

/** Yahoo's /v8/finance/chart answer. Days without a close are left out. */
export function readYahooChart(json: unknown): PriceHistory | null {
  const res = (json as { chart?: { result?: unknown[] } })?.chart?.result?.[0] as
    | {
        meta?: { symbol?: string; currency?: string; gmtoffset?: number }; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[]; volume?: (number | null)[] }[] };
        events?: { dividends?: Record<string, { amount?: number; date?: number }>; splits?: Record<string, { numerator?: number; denominator?: number; date?: number }> };
      }
    | undefined;
  const ts = res?.timestamp, cl = res?.indicators?.quote?.[0]?.close, vol = res?.indicators?.quote?.[0]?.volume;
  // Dates in the exchange's own time zone: a NZX bar at 10am NZ time is the day before in UTC.
  const off = typeof res?.meta?.gmtoffset === 'number' && Number.isFinite(res.meta.gmtoffset) ? res.meta.gmtoffset : 0;
  if (!ts || !cl) return null;
  const h: PriceHistory = { symbol: res?.meta?.symbol ?? '', currency: res?.meta?.currency ?? '', dates: [], closes: [] };
  const vs: number[] = [];
  ts.forEach((t, i) => {
    const c = cl[i];
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
      h.dates.push(iso(t + off)); h.closes.push(c);
      const v = vol?.[i];
      vs.push(typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : NaN);
    }
  });
  if (vs.some((v) => v > 0)) h.volumes = vs;
  const divs = Object.values(res?.events?.dividends ?? {})
    .filter((d) => typeof d.date === 'number' && typeof d.amount === 'number' && Number.isFinite(d.amount))
    .map((d) => ({ date: iso((d.date as number) + off), amount: d.amount as number }));
  const splits = Object.values(res?.events?.splits ?? {})
    .filter((s) => typeof s.date === 'number' && (s.numerator ?? 0) > 0 && (s.denominator ?? 0) > 0)
    .map((s) => ({ date: iso((s.date as number) + off), ratio: (s.numerator as number) / (s.denominator as number) }));
  if (divs.length) h.dividends = divs.sort((a, b) => a.date.localeCompare(b.date));
  if (splits.length) h.splits = splits.sort((a, b) => a.date.localeCompare(b.date));
  return h.closes.length ? h : null;
}

/** Stooq's CSV: Date,Open,High,Low,Close,Volume. Prices are in US dollars (US tickers only). */
export function readStooqCsv(csv: string, symbol: string): PriceHistory | null {
  const rows = csv.trim().split(/\r?\n/);
  const head = rows.shift()?.split(',').map((x) => x.trim().toLowerCase()) ?? [];
  const di = head.indexOf('date'), ci = head.indexOf('close');
  if (di < 0 || ci < 0) return null;
  const h: PriceHistory = { symbol: symbol.toUpperCase(), currency: 'USD', dates: [], closes: [] };
  for (const r of rows) {
    const c = r.split(','), v = Number(c[ci]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(c[di]) && Number.isFinite(v) && v > 0) { h.dates.push(c[di]); h.closes.push(v); }
  }
  return h.closes.length ? h : null;
}

export interface PriceStats {
  last: number;
  lastDate: string;
  change: number;          // over the whole range, as a fraction
  yearly: number | null;   // per year over the range (null under a year)
  high: number;
  fromHigh: number;        // last against the range's high (≤ 0)
  low: number;
}

export function priceStats(h: PriceHistory): PriceStats | null {
  const n = h.closes.length;
  if (n < 2) return null;
  const first = h.closes[0], last = h.closes[n - 1];
  const years = (Date.parse(h.dates[n - 1]) - Date.parse(h.dates[0])) / (365.25 * 864e5);
  const high = Math.max(...h.closes), low = Math.min(...h.closes);
  return {
    last, lastDate: h.dates[n - 1], change: last / first - 1,
    yearly: years >= 1 ? (last / first) ** (1 / years) - 1 : null,
    high, fromHigh: last / high - 1, low,
  };
}

/**
 * Exchange codes people type (Google Finance, Bloomberg, broker apps) -> Yahoo Finance's suffix.
 * '' means a US listing, which Yahoo writes with no suffix.
 */
const EXCHANGES: Record<string, string> = {
  NASDAQ: '', NYSE: '', NYSEARCA: '', NYSEAMERICAN: '', AMEX: '', ARCA: '', BATS: '', CBOE: '', US: '', OTC: '', OTCMKTS: '',
  NZX: 'NZ', NZE: 'NZ', NZSE: 'NZ', NZ: 'NZ',
  ASX: 'AX', AX: 'AX', AU: 'AX',
  TPE: 'TW', TWSE: 'TW', TW: 'TW', TT: 'TW', TPEX: 'TWO', TWO: 'TWO',
  LON: 'L', LSE: 'L', LN: 'L', L: 'L',
  TYO: 'T', TSE: 'T', JP: 'T', T: 'T',
  HKG: 'HK', HKEX: 'HK', HK: 'HK',
  TSX: 'TO', TO: 'TO', CN: 'TO', TSXV: 'V',
  AMS: 'AS', AS: 'AS', NA: 'AS', EPA: 'PA', PA: 'PA', FP: 'PA', ETR: 'DE', XETRA: 'DE', FRA: 'F', GR: 'DE', DE: 'DE',
  SWX: 'SW', VTX: 'SW', SW: 'SW', KRX: 'KS', KS: 'KS', SGX: 'SI', SI: 'SI', STO: 'ST', ST: 'ST', CPH: 'CO', CO: 'CO',
};

/** Watchlist Ticker cells that mean "not listed": no price lookups and no ticker guess. */
export const UNLISTED = /^(private|unlisted|not listed|none|n\/?a|-|–|—)$/i;

/**
 * The ticker to look prices up with, in Yahoo Finance's format. Accepts "EXCHANGE:CODE"
 * (TPE:2330, NZE:PEB, NASDAQ:AMD), "CODE.EXCHANGE" with a common exchange code (2330.TPE,
 * PEB.NZX, AMD.US) and "CODE EXCHANGE" (2330 TT). Yahoo suffixes (.NZ, .AX, .TW) pass through;
 * NZ and Australian companies with a bare code get .NZ / .AX.
 */
export function priceSymbol(ticker: string, country?: string): string {
  let t = ticker.trim().toUpperCase().replace(/\s+(EQUITY|US EQUITY)$/, '');
  if (!t || UNLISTED.test(t) || t.startsWith('^') || t.includes('=')) return UNLISTED.test(t) ? '' : t;
  const pre = /^([A-Z]+):\s*([A-Z0-9.\-]+)$/.exec(t);
  const post = /^([A-Z0-9\-]+)(?:\.|\s+|:)([A-Z]+)$/.exec(t);
  if (pre && pre[1] in EXCHANGES) return EXCHANGES[pre[1]] ? `${pre[2]}.${EXCHANGES[pre[1]]}` : pre[2];
  if (post && post[2] in EXCHANGES) return EXCHANGES[post[2]] ? `${post[1]}.${EXCHANGES[post[2]]}` : post[1];
  if (t.includes('.')) return t;
  if (/^(nz|new zealand)$/i.test(country ?? '')) return `${t}.NZ`;
  if (/^(au|australia)$/i.test(country ?? '')) return `${t}.AX`;
  return t;
}

export interface TickerGuess {
  symbol: string;
  name: string;
  exchange: string;
}

/**
 * The most likely share ticker from a Yahoo symbol search: shares only (no funds or
 * options), the company's home exchange first (NZX for NZ, ASX for Australia, a US
 * listing otherwise), then Yahoo's own order.
 */
export function pickTicker(json: unknown, country?: string): TickerGuess | null {
  const quotes = ((json as { quotes?: unknown[] })?.quotes ?? []) as { symbol?: string; quoteType?: string; shortname?: string; longname?: string; exchange?: string; exchDisp?: string }[];
  const shares = quotes.filter((q) => q.symbol && q.quoteType === 'EQUITY');
  if (!shares.length) return null;
  const home = /^(nz|new zealand)$/i.test(country ?? '') ? /\.NZ$/i : /^(au|australia)$/i.test(country ?? '') ? /\.AX$/i : /^[^.]+$/;
  const best = shares.find((q) => home.test(q.symbol!)) ?? shares[0];
  return { symbol: best.symbol!.toUpperCase(), name: best.longname || best.shortname || '', exchange: best.exchDisp || best.exchange || '' };
}
