/** What GOOGLEFINANCE comes to without Google: the prices that MarketMonitor keeps on this PC. */
import type { OtherWorkbook } from './workbooks';
import { localDay, priceOn, rateOn, type Prices } from './prices';
import { partsFor, PRICE, type PriceOf } from './sheetCalc';
import { partsOf, type Part } from './sheetFormula';
import { FUNCTIONS } from './sheetFunctions';
import { fromGoogleSymbol } from './sharesTab';
import type { Tab } from './tabs';

/** "ASX:ABC" in two parts. A share can come without its exchange. */
const splitUp = (asked: string): [exchange: string, ticker: string] => {
  const [, exchange = '', ticker] = asked.trim().match(/^(?:([^:]*):)?([^:]*)$/) ?? [];
  return [exchange, ticker ?? ''];
};
/** The two currencies in "CURRENCY:USDNZD". */
const pairIn = (asked: string): [from: string, to: string] | null => {
  const [exchange, ticker] = splitUp(asked);
  return exchange.toUpperCase() === 'CURRENCY' && /^[A-Z]{6}$/i.test(ticker) ? [ticker.slice(0, 3).toUpperCase(), ticker.slice(3).toUpperCase()] : null;
};

/** What each price was when MarketMonitor saved them. */
export function pricesOf(prices: Prices): PriceOf {
  const day = localDay(prices.saved);
  return (asked) => {
    const pair = pairIn(asked);
    if (pair) {
      const [from, to] = pair.map((code) => rateOn(prices, code, day));
      return from && to ? to / from : undefined;
    }
    const symbol = fromGoogleSymbol(...splitUp(asked));
    return symbol ? priceOn(prices.all.get(symbol), day) : undefined;
  };
}

/** The prices for a workbook. None when its last copy is newer, because then Google's own are. */
export const pricesIn = (its: Pick<OtherWorkbook, 'made'>, prices: Prices | null): PriceOf | undefined => (prices && prices.saved > its.made ? pricesOf(prices) : undefined);

export interface Asked {
  symbols: string[];
  /** Of currencies. */
  codes: string[];
}

/** What this part of a formula asks the price of now. With a day, it is about what a price was, which these don't go back to. */
const askedBy = (p: Part): string | undefined => (p.is === 'call' && p.name === PRICE && p.parts.length <= 2 && p.parts[0]?.is === 'value' && typeof p.parts[0].v === 'string' ? p.parts[0].v : undefined);
const partsWithPrice = (f: string | undefined): Part[] => {
  const parts = f?.toUpperCase().includes(PRICE) ? partsFor(f) : null;
  return parts ? [...partsOf(parts)] : [];
};

/** Whether MarketMonitor's prices are all that this formula needs. */
export function needsPrices(f: string): boolean {
  const parts = partsWithPrice(f).filter((p) => p.is === 'call' && !Object.hasOwn(FUNCTIONS, p.name));
  return parts.length > 0 && parts.every((p) => askedBy(p) !== undefined);
}

/** The shares and the currencies whose price now is in a formula of these tabs. */
export function askedIn(tabs: Tab[]): Asked {
  const asked = new Set(tabs.flatMap((tab) => tab.cells.flatMap((line) => line.flatMap((cell) => partsWithPrice(cell?.f).flatMap((p) => askedBy(p) ?? [])))));
  const out: Asked = { symbols: [], codes: [] };
  for (const one of asked) {
    const pair = pairIn(one);
    if (pair) out.codes.push(...pair);
    const symbol = pair ? null : fromGoogleSymbol(...splitUp(one));
    if (symbol) out.symbols.push(symbol);
  }
  return out;
}
