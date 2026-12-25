import { describe, expect, it } from 'vitest';
import { asksForPast, askedIn, needsPrices, priceNow, pricesFor } from './googlePrices';
import { readPrices } from './prices';
import { Calc } from './sheetCalc';
import type { Tab } from './tabs';

const SAVED = '2027-01-20T03:00:00.000Z';
const price = (symbol: string, currency: string, close: number) => ({ symbol, currency, closes: { '2027-01-19': close }, last: { at: SAVED, price: close } });
const prices = readPrices(JSON.stringify({ app: 'MarketMonitor', saved: SAVED, prices: [price('ZZKL.NZ', 'NZD', 4), price('ZZZQ', 'USD', 180), price('NZDUSD=X', 'USD', 0.5), price('NZDAUD=X', 'AUD', 0.8)], unknown: ['QZZX'] }))!;
const withFormulas = (...formulas: string[]) => ({ name: 'Here', cells: formulas.map((f) => [{ f, v: 1 }]) }) as unknown as Tab;
const calcOf = (tab: Tab) => new Calc({ at: (_, row, col) => tab.cells[row - 1]?.[col - 1] as never, size: () => ({ rows: tab.cells.length, cols: 1 }) }, 46407.6);

describe('what Google calls a price', () => {
  it('comes from MarketMonitor', () => {
    const of = (what: string) => priceNow(prices, what);
    expect([of('NZE:ZZKL'), of('NASDAQ:ZZZQ'), of('ZZZQ')]).toEqual([4, 180, 180]);
    // How much of the second currency one of the first is.
    expect([of('CURRENCY:USDNZD'), of('CURRENCY:NZDUSD'), of('currency:usdaud')]).toEqual([2, 0.5, 1.6]);
    expect([of('NYSE:QZZX'), of('CURRENCY:EURNZD'), of('')]).toEqual([undefined, undefined, undefined]);
  });

  it('is Google’s own while the copy is newer than the prices', () => {
    expect(pricesFor({ made: '2027-01-20T04:00:00.000Z' }, prices)!.now('NZE:ZZKL')).toBeUndefined();
    expect(pricesFor({ made: '2027-01-20T02:00:00.000Z' }, prices)!.now('NZE:ZZKL')).toBe(4);
    expect(pricesFor({ made: '2027-01-01T00:00:00.000Z' }, null)).toBeUndefined();
  });

  it('is asked for by the formulas that need it now', () => {
    const tab = withFormulas('3*GOOGLEFINANCE("NYSE:QZZX")*googlefinance("CURRENCY:USDNZD","price")', 'GOOGLEFINANCE("NZE:ZZKL","close",DATE(2027,1,1))', 'GOOGLEFINANCE(A1)', 'SUM(A1:A2)', '2*GOOGLEFINANCE("NYSE:QZZX")');
    // Google can start a little earlier than the day that it is asked for.
    expect(askedIn([tab], calcOf(tab))).toEqual({ symbols: ['QZZX', 'ZZKL.NZ'], codes: ['USD', 'NZD'], since: { 'ZZKL.NZ': '2026-12-22' } });
    expect(['2*GOOGLEFINANCE("X")', 'GOOGLEFINANCE("X")+IMPORTDATA("a")', 'GOOGLEFINANCE("X","close",A1)', 'A1+1'].map(needsPrices)).toEqual([true, false, false, false]);
  });

  it('goes back as far as the formula that goes back furthest', () => {
    const tab = withFormulas('GOOGLEFINANCE("NZE:ZZKL","close",DATE(2027,1,1),TODAY(),"WEEKLY")', 'IFERROR(GOOGLEFINANCE("NZE:ZZKL","price",DATE(2020,1,11)),0)', 'GOOGLEFINANCE("CURRENCY:USDNZD","price",TODAY()-5,TODAY())', 'GOOGLEFINANCE("QZZX","close",A9,3)');
    expect(askedIn([tab], calcOf(tab))).toEqual({ symbols: ['ZZKL.NZ'], codes: ['USD', 'NZD'], since: { 'ZZKL.NZ': '2020-01-01', USD: '2027-01-05', NZD: '2027-01-05' } });
    expect(tab.cells.map(([c]) => asksForPast(c?.f))).toEqual([true, true, true, true]);
  });
});
