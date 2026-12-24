import { describe, expect, it } from 'vitest';
import { isRateName, readWorth, sameWorth, worthFormula, worthFrom, worthOf } from './worthEntry';

const rates = new Set(['usd', 'aud']);
const now = (name: string) => ({ usd: 0.5, aud: 0.9 })[name];

describe('what can be typed for a value', () => {
  it('is a number, a sum, or an amount in another currency', () => {
    expect(['1,234.50', '$1,234.50', '-820', '1200+350', '=1,200 + 350', '849/usd', '= 849 / USD', '(100+20)/aud+15'].map((t) => readWorth(t, rates))).toEqual([1234.5, 1234.5, -820, '1200+350', '1200 + 350', '849/usd', '849 / USD', '(100+20)/aud+15']);
    expect(readWorth('  ')).toBeNull();
    expect(['about 500', '12*', '849/eur', 'usd+x', 'last month'].map((t) => readWorth(t, rates))).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('comes to New Zealand dollars with the rate of that month', () => {
    expect([1234.5, '1200+350', '849/usd', '100 / AUD', '90/aud+usd'].map((e) => worthOf(e, now))).toEqual([1234.5, 1550, 1698, expect.closeTo(111.11, 2), 100.5]);
    expect(worthOf('849/eur', now)).toBeUndefined();
  });

  it('says the same however it is written', () => {
    expect([sameWorth('849 / USD', '849/usd'), sameWorth(0.1 + 0.2, 0.3), sameWorth(null, null)]).toEqual([true, true, true]);
    // A rate differs in its last decimals only.
    expect([sameWorth(0.5871, 0.5872), sameWorth('849/usd', 1698), sameWorth(0, null)]).toEqual([false, false, false]);
  });
});

describe('a value in the sheet', () => {
  const rateIn = (col: string, row: number) => (col === 'ID' && row === 9 ? 'USD' : undefined);

  it('becomes what would be typed here, and goes back as a formula', () => {
    expect([worthFrom('849/ID9', rateIn), worthFrom('(849 + 12.5) / $ID$9', rateIn), worthFrom('1200+350', rateIn)]).toEqual(['849/usd', '(849+12.5)/usd', '1200+350']);
    const cellOf = (name: string) => (name === 'usd' ? 'ID9' : undefined);
    expect([worthFormula('849/usd', cellOf), worthFormula('1200+350', cellOf), worthFormula(0.1 + 0.2, cellOf), worthFormula(-1234.56, cellOf)]).toEqual(['=849/ID9', '=1200+350', '0.3', '-1234.56']);
  });

  it('isn’t one that was typed when it uses any other cell', () => {
    expect([worthFrom('HC8+HC8*HC$2', rateIn), worthFrom('849/ID8', rateIn), worthFrom('SUM(HC2:HC8)', rateIn)]).toEqual([null, null, null]);
  });

  it('can use what stands under the three letters of a currency', () => {
    expect(['USD', 'gbp', ' AUD '].every(isRateName)).toBe(true);
    expect(['Wise', 'US', 'US shares', 'U5D'].some(isRateName)).toBe(false);
  });
});
