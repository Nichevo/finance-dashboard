/** Made-up shares: a sheet with one line for each of them, and prices for them the way MarketMonitor leaves them. */
import { addDays, toSerial } from '../model/dates';
import { makeXlsx } from '../model/makeXlsx';
import { makeTab } from './files';

interface FakeShare {
  /** What the sheet says that it is in. */
  at: string;
  name: string;
  units: number;
  /** What Google calls it, and what Yahoo does. */
  google: string;
  symbol: string;
}

export const FAKE_SHARES: FakeShare[] = [
  { at: 'Index fund', name: 'Kiwi Leaders Fund', units: 4200, google: 'NZE:ZZKL', symbol: 'ZZKL.NZ' },
  { at: 'Index fund', name: 'Dune Sea Resources', units: 95, google: 'ASX:ZZDS', symbol: 'ZZDS.AX' },
  { at: 'US shares', name: 'Zedcorp', units: 22, google: 'NASDAQ:ZZZQ', symbol: 'ZZZQ' },
  { at: 'US shares', name: 'Quillwork', units: 12.5, google: 'NYSE:QZZX', symbol: 'QZZX' },
  { at: 'US shares', name: 'US dollars', units: 120, google: 'CURRENCY:USDNZD', symbol: '$USD' },
];

/** About what each of them costs, and in which currency. */
const PRICES: Record<string, [price: number, currency: string]> = {
  'ZZKL.NZ': [3.92, 'NZD'],
  'ZZDS.AX': [121, 'AUD'],
  ZZZQ: [182, 'USD'],
  QZZX: [214, 'USD'],
  'NZ-SHARE.SIMP': [1.68, 'NZD'],
  'NZDUSD=X': [0.585, 'USD'],
  'NZDAUD=X': [0.9, 'AUD'],
};

/** What it closed at on a day. It goes up and down in waves, and up a little over the years. */
export function fakeClose(symbol: string, day: string): number {
  const t = toSerial(day) - toSerial('2026-12-21');
  const [price] = PRICES[symbol];
  const isRate = symbol.endsWith('=X');
  const moved = isRate ? 0.02 * Math.sin(t / 31) : 0.04 * Math.sin(t / 23) + 0.015 * Math.sin(t / 5.3) + t * 0.0003;
  return Number((price * (1 + moved)).toFixed(4));
}

/** The file with prices that MarketMonitor saves when it was asked for these. */
export function fakePrices(symbols: string[], now: Date): string {
  const today = now.toISOString().slice(0, 10);
  const days = Array.from({ length: 400 }, (_, i) => addDays(today, i - 400)).filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
  const known = symbols.filter((s) => PRICES[s]);
  // The price of a fund comes two days later.
  const daysOf = (symbol: string) => (symbol.endsWith('.SIMP') ? days.filter((d) => d <= addDays(today, -2)) : days);
  const lastOf = (symbol: string) => (symbol.endsWith('.SIMP') ? `${daysOf(symbol).at(-1)}T03:45:00.000Z` : now.toISOString());
  return JSON.stringify({
    app: 'MarketMonitor',
    saved: now.toISOString(),
    prices: known.map((symbol) => ({
      symbol,
      currency: PRICES[symbol][1],
      closes: Object.fromEntries(daysOf(symbol).map((d) => [d, fakeClose(symbol, d)])),
      last: { at: lastOf(symbol), price: fakeClose(symbol, lastOf(symbol).slice(0, 10)) },
    })),
    unknown: symbols.filter((s) => !PRICES[s]),
  });
}

/** When the made-up fund began. */
const FUND_FROM = '2026-01-05';

/** The closes since the days that were asked for. */
export function fakePast(since: Record<string, string>, now: Date): string {
  const today = now.toISOString().slice(0, 10);
  const daysFrom = (from: string) => Array.from({ length: Math.max(0, toSerial(today) - toSerial(from)) }, (_, i) => addDays(from, i)).filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
  const known = Object.entries(since).filter(([symbol]) => PRICES[symbol]);
  return JSON.stringify({ app: 'MarketMonitor', saved: now.toISOString(), closes: Object.fromEntries(known.map(([symbol, from]) => [symbol, Object.fromEntries(daysFrom(symbol.endsWith('.SIMP') && from < FUND_FROM ? FUND_FROM : from).filter((d) => !symbol.endsWith('.SIMP') || d <= addDays(today, -2)).map((d) => [d, fakeClose(symbol, d)]))])) });
}

/** The way it comes out of Google Sheets, which leaves its own functions in there as text. */
const asSaved = (formula: string) => `IFERROR(__xludf.DUMMYFUNCTION("${formula.replace(/"/g, '""')}"),1234.5)`;

/** A sheet with a line for each of them, laid out the way people do that. */
export function sharesCopy(): { name: string; bytes: Uint8Array } {
  const tab = makeTab('Investments', (put) => {
    ['Where', 'What', 'Value', 'On', 'Units'].forEach((v, i) => put(1, i + 1, v));
    let row = 2;
    // Something without a price comes first.
    [['Bonus saver', 'Savings', 7900], ['Retirement fund', 'Growth fund', 46300]].forEach((line) => {
      line.forEach((v, i) => put(row, i + 1, v));
      row++;
    });
    for (const { at, name, units, google } of FAKE_SHARES) {
      const [exchange, ticker] = google.split(':');
      const isMoney = exchange === 'CURRENCY';
      put(row, 1, at);
      put(row, 2, isMoney ? name : `${name} (${ticker}, ${exchange}) – ${units} shares`);
      const currency = { ASX: 'AUD', NASDAQ: 'USD', NYSE: 'USD' }[exchange];
      put(row, 3, 1234.5, asSaved(isMoney ? `=${units}*GOOGLEFINANCE("${google}")` : `=${units}*IFERROR(GOOGLEFINANCE("${google}"),0.5)${currency ? `*GOOGLEFINANCE("CURRENCY:${currency}NZD")` : ''}`));
      put(row, 5, units);
      row++;
    }
  });
  return { name: 'Sample investments.xlsx', bytes: makeXlsx([makeTab('Notes', (put) => put(1, 1, 'Made up')), tab]) };
}
