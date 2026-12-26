/**
 * Prices of shares and exchange rates. The tool doesn't look them up itself, so they come from a file on this PC that MarketMonitor
 * keeps up to date. The tool only tells it which ones it needs, and never how many you have.
 */
import type { Book } from './book';
import { addDays } from './dates';
import { fundOf } from './funds';
import { moneyIn } from './shares';
import { catKey } from './text';
import { isRateName } from './worthEntry';

export interface Price {
  symbol: string;
  currency: string;
  /** What it closed at, by the date on its own exchange. */
  closes: Record<string, number>;
  /** The newest price, with its date and time in UTC. */
  last?: { at: string; price: number };
}

export interface Prices {
  /** When the file was saved, with its date and time in UTC. */
  saved: string;
  all: ReadonlyMap<string, Price>;
  /** What Yahoo doesn't have. */
  unknown: ReadonlySet<string>;
  /** What some of them closed at in earlier years, by symbol and then by day. Those have a file of their own. */
  past: ReadonlyMap<string, Record<string, number>>;
}

const isPrice = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

const readCloses = (closes: unknown) => Object.fromEntries(Object.entries((closes ?? {}) as Record<string, unknown>).filter((x): x is [string, number] => /^\d{4}-\d\d-\d\d$/.test(x[0]) && isPrice(x[1])));

let lastPast: { text: string; past: Prices['past'] } | undefined;
/** The file with the closing prices of earlier years. It is long and hardly ever changes, so the last one is kept. */
function readPast(text: string | null): Prices['past'] {
  if (!text) return new Map();
  if (lastPast?.text !== text) {
    let all: Record<string, unknown> = {};
    try {
      all = (JSON.parse(text) as { closes?: typeof all } | null)?.closes ?? {};
    } catch {
      // Without it, there are the prices of a year.
    }
    lastPast = { text, past: new Map(Object.entries(all).map(([symbol, closes]) => [symbol, readCloses(closes)])) };
  }
  return lastPast.past;
}

/** Null when it isn't a file with prices. A share in it that can't be read counts as missing. */
export function readPrices(text: string, past: string | null = null): Prices | null {
  let j: { saved?: unknown; prices?: unknown; unknown?: unknown };
  try {
    j = JSON.parse(text) as typeof j;
  } catch {
    return null;
  }
  if (!j || typeof j.saved !== 'string' || Number.isNaN(Date.parse(j.saved)) || !Array.isArray(j.prices)) return null;
  const all = new Map<string, Price>();
  for (const p of j.prices as Partial<Price>[]) {
    if (typeof p?.symbol !== 'string' || typeof p.currency !== 'string') continue;
    const last = p.last && isPrice(p.last.price) && !Number.isNaN(Date.parse(p.last.at)) ? { last: p.last } : {};
    all.set(p.symbol, { symbol: p.symbol, currency: p.currency, closes: readCloses(p.closes), ...last });
  }
  return { saved: j.saved, all, unknown: new Set(Array.isArray(j.unknown) ? j.unknown.filter((s): s is string => typeof s === 'string') : []), past: readPast(past) };
}

// ---- which ones are needed ----

/** What people call a currency, when that isn't its code. */
const CODES: Record<string, string> = { RMB: 'CNY' };
/** The code of the currency that an exchange rate is for. Undefined when its name doesn't say. */
export const codeOf = (name: string) => (isRateName(name) ? (CODES[catKey(name).toUpperCase()] ?? catKey(name).toUpperCase()) : undefined);

const HOME = 'NZD';
/** Yahoo's name for what one New Zealand dollar buys. */
export const rateSymbol = (code: string) => `${HOME}${code}=X`;

/** Some exchanges have their prices in hundredths: pence, cents and agorot. */
const HUNDREDTHS: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
const unitOf = (currency: string) => ({ code: HUNDREDTHS[currency] ?? currency.toUpperCase(), per: currency in HUNDREDTHS ? 100 : 1 });

/** The currency that an exchange has its prices in, by what stands behind the dot. Only until the prices say so themselves. */
const BY_EXCHANGE: Record<string, string> = { NZ: HOME, AX: 'AUD', L: 'GBP', DE: 'EUR', PA: 'EUR', AS: 'EUR', MI: 'EUR', TO: 'CAD', HK: 'HKD', T: 'JPY', SI: 'SGD', SW: 'CHF', SIMP: HOME };
const guessed = (symbol: string) => {
  const at = symbol.lastIndexOf('.');
  return at < 0 ? 'USD' : BY_EXCHANGE[symbol.slice(at + 1)];
};

/** What the formulas of other workbooks ask for. */
export interface AskedFor {
  symbols: string[];
  /** Of currencies. */
  codes: string[];
  /** The first day that is needed of some of those symbols and currencies. */
  since: Record<string, string>;
}

/** Everything that needs a price, in the order of the alphabet, and from which day on when a year isn't enough. */
export interface Wanted {
  symbols: string[];
  since: Record<string, string>;
}

/** The shares, their currencies, the exchange rates of the table, and what the formulas of other workbooks ask for. */
export function wantedPrices(book: Pick<Book, 'shares' | 'holdings'>, prices: Prices | null, asked: AskedFor = { symbols: [], codes: [], since: {} }): Wanted {
  const mine = (book.shares ?? []).map((s) => s.symbol);
  const shares = mine.filter((s) => !moneyIn(s));
  const known = (s: string) => prices?.all.get(s)?.currency;
  const codes = [
    ...book.holdings.flatMap((h) => (h.is === 'rate' ? (codeOf(h.name) ?? []) : [])),
    ...mine.flatMap((s) => moneyIn(s) ?? []),
    ...shares.flatMap((s) => (known(s) ? unitOf(known(s)!).code : (guessed(s) ?? []))),
    ...asked.codes,
  ].filter((c) => c !== HOME);
  const symbols = [...new Set([...shares, ...asked.symbols, ...codes.map(rateSymbol)])].sort();
  const since = Object.entries(asked.since).map(([what, day]) => [asked.codes.includes(what) ? rateSymbol(what) : what, day] as const).sort(([a], [b]) => (a < b ? -1 : 1));
  return { symbols, since: Object.fromEntries(since.filter(([s]) => symbols.includes(s))) };
}

// ---- what something cost on a day ----

/** A price that is older than this says nothing about the day any more. */
const TOO_OLD = 10;
/** Exchanges that close before the day is over in New Zealand. The others close when it is already the next day there. */
const SAME_DAY = /\.(NZ|AX|T|HK|SS|SZ|KS|KQ|TW|TWO|SI|KL|JK|BK|NS|BO|SIMP)$/;

/** The day on this PC's calendar. */
export const localDay = (at: string) => {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
/** The date on its own exchange. In New Zealand the day starts when it is still the day before in UTC. */
const dateThere = (symbol: string, at: string) => new Date(Date.parse(at) + (SAME_DAY.test(symbol) ? 12 * 3_600_000 : 0)).toISOString().slice(0, 10);

/** What it was at the end of a day here, or up to now when that day is today. */
export function priceOn(p: Price | undefined, day: string): number | undefined {
  if (!p) return undefined;
  const until = SAME_DAY.test(p.symbol) ? day : addDays(day, -1);
  const closed = Object.keys(p.closes).filter((d) => d <= until).sort().at(-1);
  const there = p.last && localDay(p.last.at) <= day ? dateThere(p.symbol, p.last.at) : '';
  const isOld = (date = '') => date < addDays(day, -TOO_OLD);
  if (isOld(closed) && isOld(there)) return undefined;
  return there && there >= (closed ?? '') ? p.last!.price : p.closes[closed!];
}

/** Whether what something cost on a day can't change any more. The price of a fund only comes days later. */
export function isSettled(prices: Prices, symbol: string, day: string): boolean {
  const today = localDay(prices.saved);
  if (!fundOf(symbol) || today <= day) return today > day;
  return today > addDays(day, TOO_OLD) || Object.keys(prices.all.get(symbol)?.closes ?? {}).some((d) => d >= day);
}

/** What one New Zealand dollar bought of a currency on a day. */
export const rateOn = (prices: Prices, code: string, day: string): number | undefined => (code === HOME ? 1 : priceOn(prices.all.get(rateSymbol(code)), day));

export interface Quote {
  /** In dollars, pounds and so on, also when its exchange has it in cents or pence. */
  price: number;
  /** The currency of that, and what one New Zealand dollar bought of it. */
  code: string;
  rate: number;
}

/** What one of it was worth on a day. Undefined when its price or its currency's rate isn't there. */
export function quoteOn(prices: Prices, symbol: string, day: string): Quote | undefined {
  const money = moneyIn(symbol);
  const p = prices.all.get(symbol);
  const price = money ? 1 : priceOn(p, day);
  const { code, per } = unitOf(money ?? p?.currency ?? HOME);
  const rate = rateOn(prices, code, day);
  return price === undefined || rate === undefined ? undefined : { price: price / per, code, rate };
}
