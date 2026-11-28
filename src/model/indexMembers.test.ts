import { describe, expect, it } from 'vitest';
import { INDEX_MEMBERS, drivers, membersFor, rankBy, readMembers, valueNow } from './indexMembers';
import type { MemberData } from './indexMembers';
import { readMarkets } from './markets';
import type { PriceHistory } from './price';

const hist = (closes: number[], currency = 'USD'): PriceHistory => ({
  symbol: 'X', currency,
  // Daily closes ending 2026-11-27, one per day.
  dates: closes.map((_, i) => new Date(Date.parse('2026-11-27T00:00:00Z') - (closes.length - 1 - i) * 864e5).toISOString().slice(0, 10)),
  closes,
});
/** Ten days of prices that end `up` (a fraction) higher than a week before. */
const moved = (up: number, currency = 'USD') => hist([100, 100, 100, 100, 100, 100, 100, 100 * (1 + up)], currency);
const data = (up: number, cap: number, currency = 'USD'): MemberData => ({ h: moved(up, currency), cap: { value: cap, asOf: '2026-11-27', currency } });

describe('what moved an index', () => {
  it('has a built-in list for every default share index except emerging markets', () => {
    for (const m of readMarkets('').filter((x) => !x.noChart && x.symbol !== 'EEM')) expect(INDEX_MEMBERS[m.symbol]?.length ?? 0).toBeGreaterThan(15);
    for (const list of Object.values(INDEX_MEMBERS)) {
      for (const m of list) {
        expect(m.ticker).toMatch(/^[A-Z0-9][A-Z0-9.\-]{0,14}$/);
        expect(m.sector).not.toMatch(/^[A-Z]{2}$/);
      }
      expect(new Set(list.map((m) => m.ticker)).size).toBe(list.length);
    }
  });

  it('reads members from a sheet setting, which wins over the built-in list', () => {
    expect(readMembers('Big Co (big.nz, Health care); Small (SML); bad name; Other (A B, X)')).toEqual([
      { name: 'Big Co', ticker: 'BIG.NZ', sector: 'Health care' },
      { name: 'Small', ticker: 'SML', sector: 'Other' },
    ]);
    expect(membersFor('^NZ50', { 'members:^NZ50': 'Big Co (BIG.NZ, Health care)' })).toHaveLength(1);
    expect(membersFor('^NZ50', {}).length).toBeGreaterThan(15);
    expect(membersFor('NZDUSD=X', {})).toEqual([]);
  });

  it('grows the market value by the share price since it was measured', () => {
    expect(valueNow({ h: hist([10, 12]), cap: { value: 100, asOf: '2026-11-26', currency: 'USD' } })).toBeCloseTo(120);
    expect(valueNow({ h: null, cap: { value: 100, asOf: '2026-11-26', currency: 'USD' } })).toBe(100);
    expect(valueNow({ h: hist([10, 12]), cap: null })).toBeNull();
  });

  it('works out each member and sector move, its size and its contribution', () => {
    const members = [
      { name: 'Big', ticker: 'BIG', sector: 'Tech' },
      { name: 'Small', ticker: 'SML', sector: 'Tech' },
      { name: 'Bank', ticker: 'BNK', sector: 'Banks' },
      { name: 'No value', ticker: 'NOV', sector: 'Banks' },
    ];
    // Big: worth 1100 now after +10% (was 1000). Small: 50 now after −50% (was 100). Bank: 360 after −10% (was 400).
    const d = drivers(members, { BIG: data(0.1, 1100), SML: data(-0.5, 50), BNK: data(-0.1, 360), NOV: { h: moved(0.2), cap: null } }, 'week');
    const by = Object.fromEntries(d.members.map((m) => [m.ticker, m]));
    expect(by.BIG.move).toBeCloseTo(0.1);
    expect(by.BIG.change).toBeCloseTo(100);
    expect(by.SML.change).toBeCloseTo(-50);
    expect(by.BNK.change).toBeCloseTo(-40);
    // Together they were worth 1500 and gained 10.
    expect(d.combined).toBeCloseTo(10 / 1500);
    expect(by.BIG.contribution).toBeCloseTo(100 / 1500);
    expect(d.members.reduce((t, m) => t + (m.contribution ?? 0), 0)).toBeCloseTo(d.combined!);
    expect(by.NOV.change).toBeNull();
    expect(d.unsized).toBe(1);
    expect(d.currency).toBe('USD');
    const tech = d.sectors.find((s) => s.sector === 'Tech')!;
    expect(tech.change).toBeCloseTo(50);
    expect(tech.move).toBeCloseTo(50 / 1100);
    expect(tech.members).toBe(2);
    // Ranked by size, Big leads; by percentage, Small's −50% leads.
    expect(rankBy(d.members, 'size').map((m) => m.ticker)).toEqual(['BIG', 'SML', 'BNK', 'NOV']);
    expect(rankBy(d.members, 'pct')[0].ticker).toBe('SML');
  });

  it('leaves money totals out when members are in different currencies', () => {
    const d = drivers([{ name: 'A', ticker: 'A', sector: 'X' }, { name: 'B', ticker: 'B.L', sector: 'X' }], { A: data(0.1, 110), 'B.L': data(0.1, 220, 'GBP') }, 'week');
    expect(d.currency).toBe('');
    expect(d.combined).toBeNull();
    expect(d.sectors[0].change).toBeNull();
    expect(d.sectors[0].move).toBeCloseTo(0.1);
    expect(d.members[0].change).toBeCloseTo(10);
  });
});
