import { describe, expect, it } from 'vitest';
import { COLUMNS } from './statements';
import { nextNzd, rateKey, type WiseRates } from './wise';

const row = (more: Record<string, string>) => COLUMNS.wise.map((c) => more[c] ?? '');

describe('the sheet’s marker for each row', () => {
  it('tells money coming into a currency from money going out', () => {
    expect(rateKey(row({ Currency: 'USD', Description: 'Converted 100.00 NZD to USD', 'Exchange From': 'NZD', 'Exchange To': 'USD' }))).toBe('USDT');
    expect(rateKey(row({ Currency: 'EUR', Description: 'Converted 10.00 EUR to GBP', 'Exchange From': 'EUR', 'Exchange To': 'GBP' }))).toBe('T');
    expect(rateKey(row({ Currency: 'NZD', Description: 'Converted 100.00 NZD to USD', 'Exchange To': 'USD' }))).toBe('NZDT');
    expect(rateKey(row({ Currency: 'CAD', Description: 'Topped up balance' }))).toBe('CADT');
    expect(rateKey(row({ Currency: 'USD', Description: 'Card transaction of 5.00 USD', 'Exchange From': 'NZD' }))).toBe('USDT');
    expect(rateKey(row({ Currency: 'USD', Description: 'Card transaction of 5.00 USD' }))).toBe('USD');
  });
});

describe('cost in New Zealand dollars', () => {
  it('uses the average rate the money was bought at so far', () => {
    let rates: WiseRates = { bought: {}, rate: { USD: 0.5 } };
    const step = (more: Record<string, string>) => {
      const raw = row({ Currency: 'USD', ...more });
      const r = nextNzd(rates, raw, Number(more.Amount), raw[4]);
      rates = r.rates;
      return r.nzd;
    };
    // Before anything is bought, the starting rate counts: 10 / 0.5.
    expect(step({ Description: 'Card transaction', Amount: '-10' })).toBeCloseTo(-20, 9);
    step({ Description: 'Converted', Amount: '60', 'Exchange To': 'USD', 'Exchange Rate': '0.6' });
    expect(step({ Description: 'Card transaction', Amount: '-6' })).toBeCloseTo(-10, 9);
    // 60 at 0.6 and 40 at 0.7 average 0.64.
    step({ Description: 'Converted', Amount: '40', 'Exchange To': 'USD', 'Exchange Rate': '0.7' });
    expect(step({ Description: 'Card transaction', Amount: '-6.4' })).toBeCloseTo(-10, 9);
  });

  it('leaves New Zealand dollars as they are, and gives 0 where no rate is known', () => {
    const rates: WiseRates = { bought: {}, rate: {} };
    expect(nextNzd(rates, row({ Currency: 'NZD' }), -12, 'NZD').nzd).toBe(-12);
    expect(nextNzd(rates, row({ Currency: 'GBP' }), -12, 'GBP').nzd).toBe(0);
  });
});
