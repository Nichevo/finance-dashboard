/**
 * Funds that no exchange has. Simplicity puts a list with every unit price of each of its funds on its website, and
 * MarketMonitor gets those. A price is there a working day or two after the day that it is of.
 */
import { IMPORT } from './sheetCalc';
import type { Part } from './sheetFormula';

export interface Fund {
  /** What MarketMonitor calls it. */
  symbol: string;
  name: string;
  /** The name of the list, as in ".../unit-prices/nzshare.csv". */
  file: string;
}

const fund = (symbol: string, name: string, file: string): Fund => ({ symbol: `${symbol}.SIMP`, name: `Simplicity ${name}`, file });

export const FUNDS: Fund[] = [
  fund('KS-HIGHGROWTH', 'KiwiSaver High Growth', 'highgrowth'),
  fund('KS-GROWTH', 'KiwiSaver Growth', 'growth'),
  fund('KS-BALANCED', 'KiwiSaver Balanced', 'balanced'),
  fund('KS-CONSERVATIVE', 'KiwiSaver Conservative', 'conservative'),
  fund('KS-DEFAULT', 'KiwiSaver Default', 'default'),
  fund('KS-DEFENSIVE', 'KiwiSaver Defensive', 'defensive'),
  fund('HIGHGROWTH', 'High Growth', 'invhighgrowth'),
  fund('GROWTH', 'Growth', 'invgrowth'),
  fund('BALANCED', 'Balanced', 'invbalanced'),
  fund('CONSERVATIVE', 'Conservative', 'invconservative'),
  fund('HOMES-INCOME', 'Homes and Income', 'invhomesandincome'),
  fund('UNHEDGED-SHARE', 'Unhedged Global Share', 'invunhedgedglobalshare'),
  fund('HEDGED-SHARE', 'Hedged Global Share', 'invhedgedglobalshare'),
  fund('HEDGED-BOND', 'Hedged Global Bond', 'invhedgedglobalbond'),
  fund('NZ-SHARE', 'NZ Share', 'nzshare'),
  fund('NZ-BOND', 'NZ Bond', 'nzbond'),
  fund('NZ-CASH', 'NZ Cash', 'invnzcash'),
];

export const fundOf = (symbol: string): Fund | undefined => FUNDS.find((f) => f.symbol === symbol);

/** The fund whose list is at an address, whatever website it is on: that has changed before. */
export function fundAt(address: string): Fund | undefined {
  const [, file] = address.trim().match(/^https:\/\/[^/\s]+\/unit-prices\/([a-z]+)\.csv$/i) ?? [];
  return file ? FUNDS.find((f) => f.file === file.toLowerCase()) : undefined;
}

/** Whether this part of a formula gets the unit prices of a fund. An address that comes out of another cell can be anything. */
export const isFundList = (p: Part): boolean => p.is === 'call' && p.name === IMPORT && p.parts[0]?.is === 'value' && typeof p.parts[0].v === 'string' && fundAt(p.parts[0].v) !== undefined;
