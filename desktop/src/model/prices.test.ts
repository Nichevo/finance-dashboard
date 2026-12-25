import { describe, expect, it } from 'vitest';
import { fakeClose, fakePrices } from '../sample/shares';
import { loadedBook } from '../sample/loaded';
import { codeOf, localDay, priceOn, quoteOn, rateOn, readPrices, wantedPrices, type Price, type Prices } from './prices';
import { withShares, type Share } from './shares';

const share = (symbol: string, key = '$ us shares'): Share => ({ in: key, name: symbol, symbol, units: 1 });
/** Noon on this PC, wherever that is. */
const noon = (day: string) => new Date(`${day}T12:00:00`);
const pricesOf = (symbols: string[], now = noon('2026-12-23')): Prices => readPrices(fakePrices(symbols, now))!;
const price = (closes: Record<string, number>, symbol = 'ZZZQ', last?: Price['last']): Price => ({ symbol, currency: 'USD', closes, ...(last ? { last } : {}) });

describe('the file with prices', () => {
  it('has the closing prices and the last one of each symbol', () => {
    const p = pricesOf(['ZZZQ', 'NOSUCH']);
    expect([[...p.all.keys()], [...p.unknown]]).toEqual([['ZZZQ'], ['NOSUCH']]);
    expect(p.all.get('ZZZQ')).toMatchObject({ currency: 'USD', closes: { '2026-12-18': fakeClose('ZZZQ', '2026-12-18') } });
  });

  it('leaves out what can’t be a price, and isn’t read at all when it is something else', () => {
    const p = readPrices(JSON.stringify({ saved: '2026-12-23T00:00:00Z', prices: [{ symbol: 'ZZZQ', currency: 'USD', closes: { '2026-12-22': 0, '2026-12-21': 5, soon: 6, '2026-12-20': '7' }, last: { at: 'now', price: 3 } }, { symbol: 'QZZX' }, null] }))!;
    expect([...p.all.values()]).toEqual([{ symbol: 'ZZZQ', currency: 'USD', closes: { '2026-12-21': 5 } }]);
    for (const bad of ['', '{', 'null', '[]', '{"saved":"yesterday","prices":[]}', '{"saved":"2026-12-23T00:00:00Z"}']) expect(readPrices(bad)).toBeNull();
  });
});

describe('the file with prices of earlier years', () => {
  const NOW = JSON.stringify({ saved: '2026-12-23T00:00:00Z', prices: [] });
  it('is read beside the other one', () => {
    const past = JSON.stringify({ app: 'MarketMonitor', closes: { ZZZQ: { '2017-01-06': 5, '2017-01-09': 0, soon: 3 }, QZZX: null } });
    expect([...readPrices(NOW, past)!.past]).toEqual([['ZZZQ', { '2017-01-06': 5 }], ['QZZX', {}]]);
    expect(readPrices(NOW, past)!.past).toBe(readPrices(NOW, past)!.past);
  });

  it('can be missing, or be something else', () => {
    for (const bad of [null, '', '{', 'null', '[]', '{"closes":3}']) expect(readPrices(NOW, bad)!.past.size).toBe(0);
  });
});

describe('which prices are needed', () => {
  it('asks for the shares, their currencies and the exchange rates in the table', () => {
    const book = loadedBook();
    expect(wantedPrices(book, null)).toEqual({ symbols: ['NZDAUD=X', 'NZDUSD=X'], since: {} });
    const b = withShares(book, ['ZZZQ', 'ZZKL.NZ', 'ZZL.L', 'ZZKL.NZ', '$CAD', 'ZZV.V'].map((s) => share(s)));
    expect(wantedPrices(b, null).symbols).toEqual(['NZDAUD=X', 'NZDCAD=X', 'NZDGBP=X', 'NZDUSD=X', 'ZZKL.NZ', 'ZZL.L', 'ZZV.V', 'ZZZQ']);
    // Its own price says what the currency is.
    const known: Prices = { saved: '', unknown: new Set(), all: new Map([['ZZV.V', { symbol: 'ZZV.V', currency: 'EUR', closes: {} }]]), past: new Map() };
    expect(wantedPrices(b, known).symbols).toContain('NZDEUR=X');
  });

  it('says from which day on when a formula goes further back', () => {
    const asked = { symbols: ['ZZZQ', 'QZZX'], codes: ['USD', 'NZD'], since: { ZZZQ: '2020-01-01', USD: '2017-01-01', NZD: '2017-01-01' } };
    const { symbols, since } = wantedPrices(loadedBook(), null, asked);
    expect([symbols, since]).toEqual([['NZDAUD=X', 'NZDUSD=X', 'QZZX', 'ZZZQ'], { 'NZDUSD=X': '2017-01-01', ZZZQ: '2020-01-01' }]);
  });

  it('knows the code of a currency that goes by another name', () => {
    expect(['usd', 'RMB', 'Dollars', 'EUR'].map(codeOf)).toEqual(['USD', 'CNY', undefined, 'EUR']);
  });
});

describe('what something cost on a day', () => {
  const week = { '2026-12-17': 10, '2026-12-18': 11, '2026-12-21': 12, '2026-12-22': 13 };

  it('is its last closing price up to then', () => {
    const nz = price(week, 'ZZKL.NZ');
    expect(['2026-12-21', '2026-12-20', '2026-12-17', '2026-12-16'].map((d) => priceOn(nz, d))).toEqual([12, 11, 10, undefined]);
    // An American exchange is still open when the day is over here, so its price is the one of the day before.
    expect(['2026-12-21', '2026-12-22', '2026-12-18'].map((d) => priceOn(price(week), d))).toEqual([11, 12, 10]);
  });

  it('is the newest price when there is one from that day', () => {
    const at = noon('2026-12-21').toISOString();
    expect(priceOn(price(week, 'ZZZQ', { at, price: 11.5 }), '2026-12-21')).toBe(11.5);
    expect(priceOn(price(week, 'ZZZQ', { at, price: 11.5 }), '2026-12-20')).toBe(11);
  });

  it('is nothing when the last price is too old', () => {
    expect([priceOn(price(week, 'ZZKL.NZ'), '2027-01-01'), priceOn(price(week, 'ZZKL.NZ'), '2027-01-02'), priceOn(price({}), '2026-12-21'), priceOn(undefined, '2026-12-21')]).toEqual([13, undefined, undefined, undefined]);
  });

  it('goes by the exchange rate of the same day', () => {
    const p = pricesOf(['ZZZQ', 'ZZKL.NZ', 'NZDUSD=X']);
    const rate = fakeClose('NZDUSD=X', '2026-12-18');
    expect(quoteOn(p, 'ZZZQ', '2026-12-21')).toEqual({ price: fakeClose('ZZZQ', '2026-12-18'), code: 'USD', rate });
    expect(quoteOn(p, 'ZZKL.NZ', '2026-12-21')).toEqual({ price: fakeClose('ZZKL.NZ', '2026-12-21'), code: 'NZD', rate: 1 });
    expect(quoteOn(p, '$USD', '2026-12-21')).toEqual({ price: 1, code: 'USD', rate });
    expect([quoteOn(p, '$CAD', '2026-12-21'), quoteOn(p, 'QZZX', '2026-12-21')]).toEqual([undefined, undefined]);
    expect([rateOn(p, 'USD', '2026-12-21'), rateOn(p, 'NZD', '2026-12-21')]).toEqual([rate, 1]);
  });

  it('counts pence as pounds', () => {
    const all = new Map<string, Price>([['ZZL.L', { symbol: 'ZZL.L', currency: 'GBp', closes: { '2026-12-18': 250 } }], ['NZDGBP=X', { symbol: 'NZDGBP=X', currency: 'GBP', closes: { '2026-12-18': 0.45 } }]]);
    expect(quoteOn({ saved: '', all, unknown: new Set(), past: new Map() }, 'ZZL.L', '2026-12-20')).toEqual({ price: 2.5, code: 'GBP', rate: 0.45 });
  });

  it('goes by the day on this PC', () => {
    expect(localDay(new Date(2026, 11, 21, 23, 59).toISOString())).toBe('2026-12-21');
    expect(localDay(new Date(2026, 11, 22, 0, 1).toISOString())).toBe('2026-12-22');
  });
});
