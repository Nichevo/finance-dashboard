/**
 * What Wise rows cost in New Zealand dollars.
 *
 * Foreign money is spent at the average rate it was bought at: every top-up or
 * conversion into a currency adds to that currency's average, and a purchase
 * uses the average so far. This is the sheet's own method, step by step and in
 * the same row order, so both give the same cents.
 */
import { COLUMNS } from './statements';
import { toAmount } from './text';

export interface WiseRates {
  /** Per currency: money bought so far times its rate, and money bought so far. */
  bought: Record<string, { byRate: number; amount: number }>;
  /** The rate in use, foreign money per New Zealand dollar. */
  rate: Record<string, number>;
}

export const emptyRates = (): WiseRates => ({ bought: {}, rate: {} });

const col = (raw: string[], name: string) => raw[COLUMNS.wise.indexOf(name)] ?? '';

/**
 * The sheet's marker for each row: the currency, with a T when the row brings
 * that currency in (a top-up, a conversion, or a card payment that converted on
 * the spot), or just T for money converted away.
 */
export function rateKey(raw: string[]): string {
  const currency = col(raw, 'Currency');
  const to = col(raw, 'Exchange To');
  if (to !== '' && currency !== to && currency !== 'NZD') return 'T';
  const text = col(raw, 'Description');
  const from = col(raw, 'Exchange From');
  const brings = text === 'Topped up balance' || /^converted/i.test(text) || (/^card transaction/i.test(text) && from.length === 3);
  return currency + (brings ? 'T' : '');
}

/** The next row's cost in New Zealand dollars, and the rates after it. */
export function nextNzd(rates: WiseRates, raw: string[], amount: number, currency: string): { nzd: number; rates: WiseRates } {
  const key = rateKey(raw);
  let next = rates;
  if (key.length === 4 && key.endsWith('T')) {
    const c = key.slice(0, 3);
    const had = rates.bought[c] ?? { byRate: 0, amount: 0 };
    const sum = { byRate: had.byRate + amount * (toAmount(col(raw, 'Exchange Rate')) ?? 0), amount: had.amount + amount };
    const average = sum.amount !== 0 ? sum.byRate / sum.amount : NaN;
    next = {
      bought: { ...rates.bought, [c]: sum },
      rate: average >= 0 ? { ...rates.rate, [c]: average } : rates.rate,
    };
  }
  if (currency === 'NZD') return { nzd: amount, rates: next };
  const rate = next.rate[currency];
  return { nzd: rate ? amount / rate : 0, rates: next };
}
