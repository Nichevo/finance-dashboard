import { describe, expect, it } from 'vitest';
import { toSerial } from './dates';
import { fundAt, fundOf, FUNDS, isFundList } from './funds';
import { askedIn, asksForPast, pricesFor } from './googlePrices';
import { growTables, tableOf } from './priceTables';
import { isSettled, readPrices, wantedPrices } from './prices';
import { readSymbol } from './shares';
import { Calc } from './sheetCalc';
import { readFormula } from './sheetFormula';
import { NotAFormula } from './sheetFormula';
import { readTyped } from './tabEdit';
import type { Tab, TabCell } from './tabs';

const LIST = 'https://files.example/unit-prices/nzshare.csv';
const NZ = 'NZ-SHARE.SIMP';
const UNITS = { '2027-01-18': 1.6, '2027-01-19': 1.61, '2027-01-20': 1.62, '2027-01-25': 1.7 };
const file = (saved: string, closes: Record<string, number>, past: Record<string, number> = {}) =>
  readPrices(JSON.stringify({ saved, prices: [{ symbol: NZ, currency: 'NZD', closes }] }), JSON.stringify({ closes: { [NZ]: past } }))!;
const prices = file('2027-01-27T00:00:00Z', UNITS, { '2020-03-02': 1.1 });

const tab = (...cells: (TabCell | undefined)[][]) => ({ name: 'Here', cells, looks: [{}], widths: [], hidden: [], merged: [] }) as unknown as Tab;
const calcOf = (t: Tab, from: typeof prices | null = prices) =>
  new Calc({ at: (_, r, c) => t.cells[r - 1]?.[c - 1] as never, size: () => ({ rows: t.cells.length, cols: 9 }) }, toSerial('2027-01-27') + 0.5, pricesFor({ made: '2027-01-21T00:00:00Z' }, from));

describe('funds that no exchange has', () => {
  it('each have a symbol and a list', () => {
    for (const all of [FUNDS.map((f) => f.symbol), FUNDS.map((f) => f.name), FUNDS.map((f) => f.file)]) expect(new Set(all).size).toBe(FUNDS.length);
    // As long as MarketMonitor and the file with what is needed allow.
    expect(FUNDS.filter((f) => readSymbol(f.symbol) !== f.symbol || f.symbol.length > 20)).toEqual([]);
    expect([fundOf(NZ)?.name, fundOf('ZZZQ')]).toEqual(['Simplicity NZ Share', undefined]);
  });

  it('are known by the address of their list, on whatever website that is', () => {
    expect([LIST, 'https://other.example/unit-prices/INVGROWTH.csv', 'https://files.example/unit-prices/zz.csv', 'https://files.example/nzshare.csv', ''].map((a) => fundAt(a)?.symbol)).toEqual([NZ, 'GROWTH.SIMP', undefined, undefined, undefined]);
    expect([`IMPORTDATA("${LIST}")`, 'IMPORTDATA("https://files.example/a.csv")', 'IMPORTDATA(A1)', 'SUM(A1)'].map((f) => isFundList(readFormula(f)))).toEqual([true, false, false, false]);
  });

  it('have their price in New Zealand dollars, which is asked for from the start of the fund', () => {
    const t = tab([{ f: `VLOOKUP(A2,IMPORTDATA("${LIST}"),2)` }]);
    const asked = askedIn([t], calcOf(t, null));
    expect(asked).toEqual({ symbols: [NZ], codes: [], since: { [NZ]: '2000-01-01' } });
    expect(wantedPrices({ holdings: [] } as never, null, asked)).toEqual({ symbols: [NZ], since: { [NZ]: '2000-01-01' } });
    expect(wantedPrices({ holdings: [], shares: [{ in: 'x', name: 'x', symbol: NZ, units: 1 }] } as never, null).symbols).toEqual([NZ]);
  });

  it('have a price that can still change until the one of that day is there', () => {
    // The 23rd is a Saturday: Monday's price says that there won't be another one for it.
    expect(['2027-01-20', '2027-01-23', '2027-01-26', '2027-01-27'].map((day) => isSettled(prices, NZ, day))).toEqual([true, true, false, false]);
    expect(isSettled(file('2027-02-20T00:00:00Z', UNITS), NZ, '2027-01-26')).toBe(true);
    expect(['2027-01-26', '2027-01-27'].map((day) => isSettled(prices, 'ZZZQ', day))).toEqual([true, false]);
  });
});

describe('a list of unit prices in a formula', () => {
  const f = (text: string) => `VLOOKUP(A1,IMPORTDATA("${text}"),2)`;

  it('gives the last price up to a day', () => {
    const of = (day: string, had?: number) => {
      const t = tab([{ v: toSerial(day) }, { f: f(LIST), ...(had ? { v: had } : {}) }]);
      const c = calcOf(t);
      return [c.value('Here', 1, 2), c.kept('Here', 1, 2)];
    };
    expect(of('2027-01-20')).toEqual([1.62, undefined]);
    expect(of('2027-01-24', 1.5)).toEqual([1.62, undefined]);
    expect(of('2021-01-01')).toEqual([1.1, undefined]);
  });

  it('keeps what Google had while nothing is known', () => {
    for (const [address, from] of [[LIST, null], ['https://files.example/a.csv', prices]] as const) {
      const t = tab([{ v: toSerial('2027-01-20') }, { f: f(address), v: 1.5 }]);
      const c = calcOf(t, from);
      expect([c.value('Here', 1, 2), c.kept('Here', 1, 2)]).toEqual([1.5, 'IMPORTDATA']);
    }
  });

  it('can be typed, but another website can’t', () => {
    expect(readTyped(`=${f(LIST)}`, undefined, true)).toEqual({ f: f(LIST) });
    expect(() => readTyped(`=${f(LIST)}`)).toThrow(NotAFormula);
    expect(() => readTyped('=IMPORTDATA("https://files.example/a.csv")', undefined, true)).toThrow('The tool can’t work out IMPORTDATA.');
  });

  it('fills a table with every price', () => {
    const t = tab([{ v: 'Date', f: `IMPORTDATA("${LIST}")` }, { v: 'Price' }], [{ v: toSerial('2020-03-02') }, { v: 1.1 }]);
    const [next] = growTables([t], calcOf(t));
    expect(next.cells.map((line) => line[1]?.v)).toEqual(['Price', 1.1, 1.6, 1.61, 1.62, 1.7]);
    expect(next.cells[5][0]).toMatchObject({ v: toSerial('2027-01-25'), grown: true });
    expect([tableOf(next, 6, 2), asksForPast(t.cells[0][0]!.f)]).toEqual([{ row: 1, col: 1 }, true]);
  });
});
