import { describe, expect, it } from 'vitest';
import { econUrl, looksRight } from './econ.js';

const q = (s) => new URLSearchParams(s);

describe('/api/econ', () => {
  it('builds source URLs from codes only', () => {
    expect(econUrl(q('src=fred&id=irltlt01nzm156n')).url).toBe('https://fred.stlouisfed.org/graph/fredgraph.csv?id=IRLTLT01NZM156N');
    expect(econUrl(q('src=imf&ind=NGDP_RPCH&c=NZL,AUS&y=2026,2027')).url).toBe('https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/NZL/AUS?periods=2026,2027');
    expect(econUrl(q('src=hol&y=2027&c=nz')).url).toBe('https://date.nager.at/api/v3/PublicHolidays/2027/NZ');
  });

  it('refuses anything else', () => {
    expect(econUrl(q('src=fred&id=../../x'))).toBeNull();
    expect(econUrl(q('src=imf&ind=X1&c=NZ'))).toBeNull();
    expect(econUrl(q('src=hol&y=27&c=NZ'))).toBeNull();
    expect(econUrl(q('src=other'))).toBeNull();
  });

  it('checks the answer looks right', () => {
    expect(looksRight('fred', 'observation_date,X\n2026-01-01,1')).toBe(true);
    expect(looksRight('fred', '<html>')).toBe(false);
    expect(looksRight('imf', '{"values":{}}')).toBe(true);
    expect(looksRight('hol', '[]')).toBe(true);
  });
});
