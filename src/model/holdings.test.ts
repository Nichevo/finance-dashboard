import { describe, expect, it } from 'vitest';
import { sampleHoldings } from '../sample/sampleHoldings';
import { readHoldings, type Holding } from './invest';
import { exposures, flags, HOLDING_DEFS, limitDefaults, lines, shortName, tickerOf, totals } from './holdings';
import type { AppConfig } from '../config/appConfig';

const cfg = (settings: Record<string, string> = {}) => ({ settings }) as unknown as AppConfig;
const h = (p: Partial<Holding>): Holding => ({ platform: 'P', name: 'X', value: 0, date: '', assetClass: 'NZ shares', currency: 'NZD', ...p });

describe('holdings', () => {
  it('reads Units, Cost, Fees, sector and region by header', () => {
    const hs = readHoldings(sampleHoldings().Holdings);
    const smh = hs.find((x) => x.name.startsWith('Sample Health (SMH) – ordinary'))!;
    expect(smh).toMatchObject({ units: 300, cost: 6000, fee: 0, sector: 'Health Care', region: 'New Zealand' });
    expect(hs.find((x) => x.name === 'US index fund')!.fee).toBeCloseTo(0.0003);
    expect(Number.isNaN(hs[0].units!)).toBe(true);
  });

  it('finds tickers and short names', () => {
    expect(tickerOf('Island Example (ISX, ASX) – 12.5 shares')).toBe('ISX');
    expect(tickerOf('Example ADR (EXA ADR) – 3 ADRs')).toBe('EXA');
    expect(tickerOf('Growth fund – cash')).toBe('');
    expect(shortName('Example Co (EXC) – employee shares (2022, 2023)')).toBe('Example Co');
    expect(shortName('Growth fund – cash')).toBe('Growth fund – cash');
  });

  it('works out weight, price and gain or loss', () => {
    const ls = lines([
      h({ name: 'A Co (AAA) – 10 shares', value: 300, units: 10, cost: 200 }),
      h({ name: 'Some fund', value: 700, cost: NaN }),
    ]);
    expect(ls[0]).toMatchObject({ ticker: 'AAA', company: true, weight: 0.3, price: 30, gain: 100, gainPct: 0.5 });
    expect(ls[1].company).toBe(false);
    expect(Number.isNaN(ls[1].gain)).toBe(true);
    const t = totals(ls);
    expect(t).toMatchObject({ value: 1000, costedValue: 300, cost: 200, gain: 100, costed: 1, count: 2 });
    expect(t.gainPct).toBeCloseTo(0.5);
  });

  it('does not count funds, ETFs or anything with a fee as one company', () => {
    const ls = lines([
      h({ name: 'Metals ETF (MTLX) – 2 units', value: 1 }),
      h({ name: 'Region tracker (RGN)', value: 1, fee: 0.0055 }),
      h({ name: 'Cash (USD)', value: 1, assetClass: 'Cash / term deposit' }),
    ]);
    expect(ls.map((l) => l.company)).toEqual([false, false, false]);
  });

  it('adds lines for the same company together and flags what is over the limit', () => {
    const hs = [
      h({ platform: 'Broker', name: 'Big Co (BIG) – ordinary shares', value: 80, sector: 'Health Care' }),
      h({ platform: 'Scheme', name: 'Big Co (BIG) – staff shares', value: 70, sector: 'Health Care' }),
      h({ platform: 'Broker', name: 'Small (SML) – 5 shares', value: 50, currency: 'USD', sector: 'Industrials' }),
      h({ platform: 'Fund', name: 'World fund', value: 800, currency: 'Global mix, unhedged' }),
    ];
    const ex = exposures(hs, limitDefaults(cfg()), cfg());
    expect(ex.company[0]).toMatchObject({ name: 'Big Co', value: 150, share: 0.15, over: true });
    expect(ex.company[0].from).toEqual(['ordinary shares', 'staff shares'].map((s) => `Big Co (BIG) – ${s}`));
    expect(ex.company[1]).toMatchObject({ name: 'Small', share: 0.05, over: false });
    expect(ex.currency.map((e) => e.name)).toEqual(['USD']);
    expect(ex.platform[0]).toMatchObject({ name: 'Fund', share: 0.8, over: true });
    expect(flags(ex).map((e) => `${e.kind}:${e.name}`)).toEqual(['platform:Fund', 'company:Big Co']);
    expect(flags(exposures(hs, { limit_company: 0.2, limit_group: 0.9 }))).toEqual([]);
  });

  it('takes limits from the settings tab, as percent or fraction', () => {
    expect(limitDefaults(cfg())).toEqual({ limit_company: HOLDING_DEFS[0].default, limit_group: HOLDING_DEFS[1].default });
    expect(limitDefaults(cfg({ limit_company: '15%', limit_group: '30' }))).toEqual({ limit_company: 0.15, limit_group: 0.3 });
  });

  it('flags the staff shares in the sample', () => {
    const ex = exposures(readHoldings(sampleHoldings().Holdings), limitDefaults(cfg()), cfg());
    const smh = ex.company.find((e) => e.name === 'Sample Health')!;
    expect(smh.value).toBe(15000);
    expect(smh.over).toBe(false); // 15,000 of about 255,900
    expect(ex.platform.find((e) => e.name === 'Retirement')!.over).toBe(true);
  });
});
