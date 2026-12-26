/** What GOOGLEFINANCE comes to without Google: the prices that MarketMonitor keeps on this PC. */
import type { OtherWorkbook } from './workbooks';
import { addDays, fromSerial } from './dates';
import { fundAt, isFundList } from './funds';
import { pastTable, wholeList, type Asked } from './pastPrices';
import { localDay, priceOn, rateOn, rateSymbol, type AskedFor, type Prices } from './prices';
import { IMPORT, partsFor, PRICE, type Calc, type Market } from './sheetCalc';
import { partsOf, type Part } from './sheetFormula';
import { FUNCTIONS } from './sheetFunctions';
import { fromGoogleSymbol } from './sharesTab';
import { sheetTime } from './tabCalc';
import type { Tab } from './tabs';

/** "ASX:ABC" in two parts. A share can come without its exchange. */
const splitUp = (asked: string): [exchange: string, ticker: string] => {
  const [, exchange = '', ticker] = asked.trim().match(/^(?:([^:]*):)?([^:]*)$/) ?? [];
  return [exchange, ticker ?? ''];
};

/** What Yahoo calls it, or the two currencies in "CURRENCY:USDNZD". Null when it can't be told. */
function readAsked(what: string): Asked | null {
  const fund = fundAt(what);
  if (fund) return { symbol: fund.symbol };
  const [exchange, ticker] = splitUp(what);
  if (exchange.toUpperCase() === 'CURRENCY') return /^[A-Z]{6}$/i.test(ticker) ? { from: ticker.slice(0, 3).toUpperCase(), to: ticker.slice(3).toUpperCase() } : null;
  const symbol = fromGoogleSymbol(exchange, ticker);
  return symbol ? { symbol } : null;
}

/** What each price was when MarketMonitor saved them. */
export function priceNow(prices: Prices, what: string): number | undefined {
  const [day, asked] = [localDay(prices.saved), readAsked(what)];
  if (!asked) return undefined;
  if ('symbol' in asked) return priceOn(prices.all.get(asked.symbol), day);
  const [from, to] = [asked.from, asked.to].map((code) => rateOn(prices, code, day));
  return from && to ? to / from : undefined;
}

/** Whether MarketMonitor's prices are newer than the last copy of a workbook. Until then Google's own are the prices now. */
export const isNewer = (prices: Prices, its: Pick<OtherWorkbook, 'made'>) => prices.saved > its.made;

/** The prices for a workbook, as its formulas ask for them. */
export function pricesFor(its: Pick<OtherWorkbook, 'made'>, prices: Prices | null): Market | undefined {
  return prices ? {
    now: (what) => (isNewer(prices, its) ? priceNow(prices, what) : undefined),
    past: ({ what, ...span }) => {
      const fund = fundAt(what);
      if (fund) return wholeList(prices, fund.symbol);
      const asked = readAsked(what);
      return asked ? pastTable(prices, asked, span, rateSymbol) : undefined;
    },
    copied: sheetTime(new Date(its.made)),
  } : undefined;
}

const isPrice = (p: Part): p is Part & { is: 'call' } => p.is === 'call' && p.name === PRICE;
/** What this part of a formula asks the price of now. */
const askedBy = (p: Part): string | undefined => (isPrice(p) && p.parts.length <= 2 && p.parts[0]?.is === 'value' && typeof p.parts[0].v === 'string' ? p.parts[0].v : undefined);
const WITH_PRICES = new RegExp(`${PRICE}|${IMPORT}`, 'i');
const partsWithPrice = (f: string | undefined): Part[] => {
  const parts = f && WITH_PRICES.test(f) ? partsFor(f) : null;
  return parts ? [...partsOf(parts)] : [];
};

/** Whether this formula asks for prices of earlier days. */
export const asksForPast = (f: string | undefined): boolean => partsWithPrice(f).some((p) => (isPrice(p) && p.parts.length > 2) || isFundList(p));

/** Whether the prices now are all that this formula needs. */
export function needsPrices(f: string): boolean {
  const parts = partsWithPrice(f).filter((p) => p.is === 'call' && !Object.hasOwn(FUNCTIONS, p.name));
  return parts.length > 0 && parts.every((p) => askedBy(p) !== undefined);
}

/** Google can start a little earlier than the day that it is asked for, and a currency goes by the day after. */
const EARLIER = 10;
/** From before the first fund. */
const ALWAYS = '2000-01-01';

/** The shares and the currencies whose price is in a formula of these tabs, and how far back that goes. */
export function askedIn(tabs: Tab[], calc: Calc): AskedFor {
  const [symbols, codes, since] = [new Set<string>(), new Set<string>(), {} as Record<string, string>];
  const add = (what: string, day?: string) => {
    const asked = readAsked(what);
    if (!asked) return;
    const all = 'symbol' in asked ? [asked.symbol] : [asked.from, asked.to];
    for (const one of all) {
      ('symbol' in asked ? symbols : codes).add(one);
      if (day && !(since[one] <= day)) since[one] = day;
    }
  };
  for (const tab of tabs) {
    tab.cells.forEach((line, r) => line.forEach((cell, c) => {
      for (const p of partsWithPrice(cell?.f)) add(askedBy(p) ?? '');
      if (asksForPast(cell?.f)) for (const { what, from } of calc.whole(tab.name, r + 1, c + 1).asks) if (fundAt(what)) add(what, ALWAYS); else if (from > EARLIER) add(what, addDays(fromSerial(from), -EARLIER));
    }));
  }
  return { symbols: [...symbols], codes: [...codes], since };
}
