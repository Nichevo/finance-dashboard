import { describe, expect, it } from 'vitest';
import { apart, inDigits } from './format';

describe('figures in the way that their column has them', () => {
  it('have its sign and its decimals, and a minus only when something is left of them', () => {
    const written = (n: number, sign: '$' | '%' | undefined, digits: number) => inDigits(n, { sign, digits });
    expect([written(1234.6, undefined, 0), written(0.2954, '$', 4), written(0.045, '%', 1), written(-1234.5, '$', 2)]).toEqual(['1,235', '$0.2954', '4.5%', '−$1,234.50']);
    expect([written(-0.004, '$', 2), written(-0.4, undefined, 0), written(-0.0004, '%', 1)]).toEqual(['$0.00', '0', '0.0%']);
  });

  it('get more decimals where two of them would look the same', () => {
    expect(apart(12, 11.5, { sign: '$', digits: 2 })).toEqual(['$12.00', '$11.50']);
    expect(apart(0.30124, 0.3012, { sign: '$', digits: 4 })).toEqual(['$0.30124', '$0.30120']);
    expect(apart(0.0451, 0.045, { sign: '%', digits: 1 })).toEqual(['4.51%', '4.50%']);
    expect(apart(2, 2, { digits: 0 })).toEqual(['2.00000000', '2.00000000']);
  });
});
