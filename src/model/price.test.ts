import { describe, expect, it } from 'vitest';
import { pickTicker, priceStats, priceSymbol, readStooqCsv, readYahooChart } from './price';

const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000;

describe('share prices', () => {
  it('reads Yahoo chart data and skips days without a close', () => {
    const h = readYahooChart({ chart: { result: [{ meta: { symbol: 'CHPA', currency: 'USD' }, timestamp: [day('2021-01-04'), day('2021-01-05'), day('2026-01-05')], indicators: { quote: [{ close: [10, null, 40] }] } }] } });
    expect(h).toEqual({ symbol: 'CHPA', currency: 'USD', dates: ['2021-01-04', '2026-01-05'], closes: [10, 40] });
    expect(readYahooChart({ chart: { result: null } })).toBeNull();
  });
  it('dates bars in the exchange time zone', () => {
    // 1 Dec 2025 00:00 in New Zealand (UTC+13) is 30 Nov 11:00 UTC.
    const t = Date.UTC(2025, 10, 30, 11) / 1000;
    const h = readYahooChart({ chart: { result: [{ meta: { gmtoffset: 46800 }, timestamp: [t], indicators: { quote: [{ close: [1] }] } }] } });
    expect(h?.dates).toEqual(['2025-12-01']);
  });
  it('keeps daily volumes in line with the kept closes', () => {
    const h = readYahooChart({ chart: { result: [{ meta: { symbol: 'X', currency: 'NZD' }, timestamp: [day('2026-01-05'), day('2026-01-06'), day('2026-01-07')], indicators: { quote: [{ close: [10, null, 11], volume: [500, 0, null] }] } }] } })!;
    expect(h.closes).toEqual([10, 11]);
    expect(h.volumes?.[0]).toBe(500);
    expect(h.volumes?.[1]).toBeNaN();
  });
  it('reads a Stooq CSV', () => {
    const h = readStooqCsv('Date,Open,High,Low,Close,Volume\n2025-11-14,1,2,1,20,100\n2025-11-21,1,2,1,22,100\nbad,row', 'rbth');
    expect(h).toEqual({ symbol: 'RBTH', currency: 'USD', dates: ['2025-11-14', '2025-11-21'], closes: [20, 22] });
    expect(readStooqCsv('No data', 'x')).toBeNull();
  });
  it('works out the change, yearly growth and distance from the high', () => {
    const s = priceStats({ symbol: 'X', currency: 'USD', dates: ['2021-01-01', '2023-01-01', '2026-01-01'], closes: [10, 50, 40] })!;
    expect(s.change).toBeCloseTo(3);
    expect(s.yearly).toBeCloseTo(4 ** (1 / 5) - 1, 2);
    expect(s.fromHigh).toBeCloseTo(-0.2);
    expect(s.low).toBe(10);
    expect(priceStats({ symbol: 'X', currency: '', dates: ['2026-01-01'], closes: [1] })).toBeNull();
  });
  it('adds an exchange suffix for NZ and Australian companies', () => {
    expect(priceSymbol('rbth')).toBe('RBTH');
    expect(priceSymbol('ABC', 'New Zealand')).toBe('ABC.NZ');
    expect(priceSymbol('ABC', 'AU')).toBe('ABC.AX');
    expect(priceSymbol('ABC.NZ', 'US')).toBe('ABC.NZ');
    expect(priceSymbol('')).toBe('');
  });
  it('reads exchange codes in the formats other sites use', () => {
    expect(priceSymbol('TPE:2330')).toBe('2330.TW');
    expect(priceSymbol('2330.TPE')).toBe('2330.TW');
    expect(priceSymbol('2330 TT')).toBe('2330.TW');
    expect(priceSymbol('NZE:PEB')).toBe('PEB.NZ');
    expect(priceSymbol('peb.nzx')).toBe('PEB.NZ');
    expect(priceSymbol('PEB.NZ')).toBe('PEB.NZ');
    expect(priceSymbol('ASX:CSL')).toBe('CSL.AX');
    expect(priceSymbol('NASDAQ:AMD')).toBe('AMD');
    expect(priceSymbol('AVGO US Equity')).toBe('AVGO');
    expect(priceSymbol('AMD.US')).toBe('AMD');
    expect(priceSymbol('LON:BA')).toBe('BA.L');
    expect(priceSymbol('BRK.B')).toBe('BRK.B');
    expect(priceSymbol('^NZ50')).toBe('^NZ50');
    expect(priceSymbol('NZDUSD=X')).toBe('NZDUSD=X');
    expect(priceSymbol('private')).toBe('');
    expect(priceSymbol('-')).toBe('');
  });
  it('guesses a ticker from a name search, preferring the home exchange', () => {
    const json = { quotes: [
      { symbol: 'RBTH.F', quoteType: 'EQUITY', shortname: 'Robot maker H', exchDisp: 'Frankfurt' },
      { symbol: 'RBTHX', quoteType: 'MUTUALFUND', shortname: 'Robot fund' },
      { symbol: 'RBTH', quoteType: 'EQUITY', longname: 'Robot maker H Inc', exchDisp: 'NASDAQ' },
      { symbol: 'RBH.NZ', quoteType: 'EQUITY', shortname: 'Robot maker H NZ', exchDisp: 'NZX' },
    ] };
    expect(pickTicker(json)).toEqual({ symbol: 'RBTH', name: 'Robot maker H Inc', exchange: 'NASDAQ' });
    expect(pickTicker(json, 'NZ')?.symbol).toBe('RBH.NZ');
    expect(pickTicker(json, 'Australia')?.symbol).toBe('RBTH.F');
    expect(pickTicker({ quotes: [] })).toBeNull();
    expect(pickTicker(null)).toBeNull();
  });
});
