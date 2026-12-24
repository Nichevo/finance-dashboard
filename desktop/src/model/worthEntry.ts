/**
 * What can be typed for what something is worth: a number, or a sum such as "1200+350". A sum can also use an exchange
 * rate by its name, as in "849/usd" for what 849 US dollars are worth.
 */
import type { Entry } from './entry';
import { constant, readLinear, type ReadThing } from './linear';
import { catKey, squash, toAmount } from './text';

/** Exchange rates are known by the three letters of their currency. */
export const isRateName = (name: string) => /^[A-Z]{3}$/i.test(squash(name));

/** The rate with this name, in small letters. */
export type RateOf = (name: string) => number | undefined;

const withRates = (rateOf: RateOf): ReadThing => (text) => {
  const name = text.match(/^[a-z]{3}(?![a-z\d])/i)?.[0];
  const rate = name && rateOf(catKey(name));
  return rate ? { length: name.length, is: constant(rate) } : null;
};

/** What was typed for a value. Null when it is blank, undefined when it can't be read. `rates` are the names of the rates there are. */
export function readWorth(text: string, rates: ReadonlySet<string> = new Set()): Entry | null | undefined {
  const t = squash(text);
  if (!t) return null;
  const n = toAmount(t);
  if (n !== null) return n;
  const sum = t.replace(/^=\s*/, '').replace(/\$/g, '').replace(/(\d),(?=\d{3})/g, '$1');
  return readLinear(sum, withRates((name) => (rates.has(name) ? 1 : undefined))) ? sum : undefined;
}

/** What it comes to. Undefined when it needs a rate that isn't known. */
export const worthOf = (e: Entry, rateOf: RateOf): number | undefined => (typeof e === 'number' ? e : readLinear(e, withRates(rateOf))?.plus);

const CELL = /\$?\b([A-Z]{1,3})\$?(\d+)\b/gi;

/** A formula from the sheet as it would be typed here. `rateIn` names the rate in a cell. Null when anything else is in it. */
export function worthFrom(formula: string, rateIn: (col: string, row: number) => string | undefined): Entry | null {
  let known = true;
  const text = formula.replace(/\s/g, '').replace(CELL, (_, col: string, row: string) => {
    const name = rateIn(col.toUpperCase(), Number(row));
    known &&= name !== undefined;
    return name ? catKey(name) : '';
  });
  return known && readLinear(text, withRates(() => 1)) ? text : null;
}

/** The formula that the sheet needs for it. `cellOf` gives the cell with a rate. */
export const worthFormula = (e: Entry, cellOf: (name: string) => string | undefined) =>
  typeof e === 'number' ? String(Number(e.toPrecision(12))) : `=${e.replace(/\b[a-z]{3}\b/gi, (name) => cellOf(catKey(name)) ?? name)}`;

/** Whether two of them say the same. Rates are small numbers, so these have to be very close. */
export const sameWorth = (a: Entry | null, b: Entry | null) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : typeof a === 'string' && typeof b === 'string' ? catKey(a).replace(/ /g, '') === catKey(b).replace(/ /g, '') : a === b;
