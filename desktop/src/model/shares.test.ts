import { describe, expect, it } from 'vitest';
import { FAKE_SHARES, sharesCopy } from '../sample/shares';
import { loadedBook } from '../sample/loaded';
import { makeTab } from '../sample/files';
import { removeHolding, addHolding } from './holdingEdit';
import { makeXlsx } from './makeXlsx';
import { holdingCalled, readSymbol, sharesIn, withShares, type Share } from './shares';
import { findShares, fromFormula, fromGoogleSymbol, placeShares } from './sharesTab';
import { openWorkbook } from './xlsx';

const book = loadedBook();
const share = (key: string, symbol: string, units = 1): Share => ({ in: key, name: symbol, symbol, units });

describe('what a holding is made of', () => {
  it('reads a symbol the way people type it', () => {
    expect(['zzzq.nz', ' ZZZQ ', '$usd', '$ usd', 'ZZZ-B', '^ZZ50'].map(readSymbol)).toEqual(['ZZZQ.NZ', 'ZZZQ', '$USD', '$USD', 'ZZZ-B', '^ZZ50']);
    expect(['', 'two words', '$USDX', '$', 'ZZZQ:NZ', '=1+2', 'ABCDEFGHIJKLMNOPQRSTU'].map(readSymbol)).toEqual(Array(7).fill(null));
  });

  it('keeps the shares in the order of the holdings, and drops those of one that is gone', () => {
    const { book: more, key } = addHolding(book, { name: 'New broker', is: 'investment' });
    const b = withShares(more, [share(key, 'ZZZQ'), share('$ us shares', 'QZZX'), share('$ index fund', 'ZZKL.NZ'), share('$ us shares', '$USD'), share('$ house loan', 'ZZZQ'), share('$ gone', 'ZZZQ')]);
    expect(b.shares!.map((s) => `${s.in} ${s.symbol}`)).toEqual(['$ index fund ZZKL.NZ', '$ us shares QZZX', '$ us shares $USD', `${key} ZZZQ`]);
    expect(sharesIn(removeHolding(b, key), key)).toEqual([]);
    expect('shares' in withShares(b, [])).toBe(false);
  });

  it('knows which holding a name means', () => {
    const { book: b } = addHolding(addHolding(book, { name: 'Broker', is: 'investment' }).book, { name: 'Savers (old)', is: 'investment' });
    const called = (name: string) => holdingCalled(b, name)?.name;
    expect([called('us  SHARES'), called('Broker (direct)'), called('savers'), called('Nobody'), called('USD'), called('House loan')]).toEqual(['US shares', 'Broker', 'Savers (old)', undefined, undefined, undefined]);
    // Two that only differ in what is in brackets could both be meant.
    const two = addHolding(b, { name: 'Savers (new)', is: 'investment' }).book;
    expect([holdingCalled(two, 'Savers'), holdingCalled(two, 'savers (NEW)')?.name]).toEqual([undefined, 'Savers (new)']);
  });
});

describe('finding shares in a sheet', () => {
  it('has Yahoo’s symbols for Google’s', () => {
    const all: [string, string, string | null][] = [
      ['NZE', 'ZZKL', 'ZZKL.NZ'], ['asx', 'zzds', 'ZZDS.AX'], ['NYSE', 'ZZZ.B', 'ZZZ-B'], ['HKG', '7', '0007.HK'], ['', 'ZZZQ', 'ZZZQ'], ['MARS', 'ZZZQ', null],
    ];
    for (const [exchange, ticker, symbol] of all) expect(fromGoogleSymbol(exchange, ticker)).toBe(symbol);
  });

  it('reads how many there are, and of what, from a formula', () => {
    expect(fromFormula('=1,250.5*GOOGLEFINANCE("NZE:ZZKL")')).toEqual({ units: 1250.5, symbol: 'ZZKL.NZ' });
    expect(fromFormula('.5 * googlefinance( "ZZZQ" )*GOOGLEFINANCE("CURRENCY:USDNZD")')).toEqual({ units: 0.5, symbol: 'ZZZQ' });
    expect(fromFormula('120*GOOGLEFINANCE("CURRENCY:USDNZD")')).toEqual({ units: 120, symbol: '$USD' });
    // With an exchange it is surer which share is meant.
    expect(fromFormula('2*IFERROR(GOOGLEFINANCE("ZZZQ"),GOOGLEFINANCE("ASX:ZZZQ"))')).toEqual({ units: 2, symbol: 'ZZZQ.AX' });
    expect(fromFormula('IFERROR(__xludf.DUMMYFUNCTION("=3*GOOGLEFINANCE(""NYSE:QZZX"")"),12)')).toEqual({ units: 3, symbol: 'QZZX' });
    for (const other of ['SUM(C2:C9)', 'GOOGLEFINANCE("NZE:ZZKL")', '3*C4', '3*GOOGLEFINANCE("MARS:ZZKL")', '3*GOOGLEFINANCE("CURRENCY:USDAUD")']) expect(fromFormula(other)).toBeNull();
  });

  it('finds every one of them, and puts them in the holdings that the sheet means', () => {
    const found = findShares(openWorkbook(sharesCopy().bytes));
    expect(found).toEqual(FAKE_SHARES.map(({ at, name, units, symbol }) => ({ at, name, units, symbol })));
    const { shares, lost } = placeShares(book, [...found, { at: 'Elsewhere', name: 'Zedcorp', units: 1, symbol: 'ZZZQ' }]);
    expect(shares.map((s) => `${s.in} ${s.symbol} ${s.units}`)).toEqual(['$ index fund ZZKL.NZ 4200', '$ index fund ZZDS.AX 95', '$ us shares ZZZQ 22', '$ us shares QZZX 12.5', '$ us shares $USD 120']);
    expect(shares[0]).toEqual({ in: '$ index fund', name: 'Kiwi Leaders Fund', symbol: 'ZZKL.NZ', units: 4200 });
    expect(lost).toEqual(['Elsewhere']);
  });

  it('also takes one that has its value typed in, when it has units in the same column', () => {
    const sheet = (units: [number, number, number, number]) =>
      openWorkbook(
        makeXlsx([
          makeTab('Shares', (put) => {
            const [a, b, c, d] = units;
            put(1, 1, 'Broker'), put(1, 2, 'Aroha (ZZA)'), put(1, 3, 10, `${a}*GOOGLEFINANCE("NZE:ZZA")`), put(1, 4, a);
            put(2, 1, 'Broker'), put(2, 2, 'Bright (ZZB)'), put(2, 3, 10, `${b}*GOOGLEFINANCE("NZE:ZZB")`), put(2, 4, b);
            put(3, 1, 'By hand'), put(3, 2, 'Clever (ZZC) – new issue (2024, 2025)'), put(3, 3, 900), put(3, 4, c);
            put(4, 1, 'By hand'), put(4, 2, 'Savings (at 4%)'), put(4, 3, 900), put(4, 4, d);
          }),
        ]),
      );
    const names = (units: [number, number, number, number]) => findShares(sheet(units)).map((s) => `${s.at}: ${s.units} ${s.symbol}, ${s.name}`);
    expect(names([5, 6, 7, 8])).toEqual(['Broker: 5 ZZA.NZ, Aroha', 'Broker: 6 ZZB.NZ, Bright', 'By hand: 7 ZZC.NZ, Clever – new issue (2024, 2025)']);
  });

  it('finds none in a sheet without prices', () => {
    expect(findShares(openWorkbook(makeXlsx([makeTab('Notes', (put) => put(1, 1, 'Hello'))])))).toEqual([]);
  });
});
