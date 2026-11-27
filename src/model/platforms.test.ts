import { describe, expect, it } from 'vitest';
import { sampleHoldings } from '../sample/sampleHoldings';
import { platformFeesTab } from '../sample/sampleSheet';
import { readHoldings } from './invest';
import {
  advise, BUILT_IN_FEES, breakevenBalance, cheapestByBalance, compare, comparePots, fxFee, matchHoldings, orderFee, parseFees, readFees,
  switchCost, totalOver, yearCost, exitCost, costCurves, chartBalances, optionsFor, type FeeOption,
} from './platforms';

const r = { usd: 1.7, aud: 1.1 };
const opts = parseFees(BUILT_IN_FEES);
const get = (platform: string, option = '') => opts.find((o) => o.platform === platform && o.kind !== 'kiwisaver' && o.option.includes(option))!;

describe('platform fees', () => {
  it('reads the built-in rows when the sheet has no tab', () => {
    const f = readFees(undefined);
    expect(f.builtIn).toBe(true);
    expect(new Set(f.options.map((o) => o.platform))).toEqual(new Set(['Simplicity', 'Kernel', 'InvestNow', 'Hatch', 'Sharesies', 'IBKR']));
    const s = get('Simplicity');
    expect(s.fundFee).toBeCloseTo(0.0023);
    expect(s.kind).toBe('fund');
    expect(get('Hatch').tradeFlat).toBe(3);
    expect(get('Hatch').feeCurrency).toBe('USD');
    expect(get('Sharesies', '$7').covered).toBe(1000);
    expect(f.options.every((o) => o.source.startsWith('https://'))).toBe(true);
  });

  it('reads a sheet tab by its headers, with percentages typed either way', () => {
    const f = parseFees([
      ['Platform', 'Option', 'Kind', 'Fund fee', 'Monthly', 'FX %', 'Match', 'Yours'],
      ['Alpha', 'Shares', 'shares', '0.5', '3', '0.5%', 'Alpha, A plat', 'yes'],
      ['# note row', '', '', '', '', '', '', ''],
    ]);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ platform: 'Alpha', kind: 'shares', monthly: 3, yours: true, match: ['alpha', 'a plat'] });
    expect(f[0].fundFee).toBeCloseTo(0.005);
    expect(f[0].fxPct).toBeCloseTo(0.005);
  });

  it('works out brokerage with minimums, caps and flat fees in other currencies', () => {
    const sh = get('Sharesies', 'Pay');
    expect(orderFee(sh, 100, r)).toBeCloseTo(1.9);
    expect(orderFee(sh, 10_000, r)).toBeCloseTo(5 * 1.7); // capped at US$5
    expect(orderFee(get('Hatch'), 10_000, r)).toBeCloseTo(3 * 1.7);
    expect(orderFee(get('IBKR'), 1000, r)).toBeCloseTo(1.7); // US$1 minimum
    expect(orderFee(get('Simplicity'), 1000, r)).toBe(0);
    expect(fxFee(get('IBKR'), 1000, 1, r)).toBeCloseTo(3.4); // US$2 minimum
    expect(fxFee(get('Hatch'), 1000, 4, r)).toBeCloseTo(5);
  });

  it('costs a year: holding fee, subscription, brokerage, FX and buy/sell fees', () => {
    const u = { balance: 100_000, newMoney: 12_000, orders: 12, foreign: 1 };
    const s = yearCost(get('Simplicity'), u, r);
    expect(s.total).toBeCloseTo(230);
    const inv = yearCost(get('InvestNow'), u, r);
    expect(inv.holding).toBeCloseTo(60);
    expect(inv.buySell).toBeCloseTo(60);
    const h = yearCost(get('Hatch'), u, r);
    expect(h.brokerage).toBeCloseTo(12 * 3 * 1.7);
    expect(h.fx).toBeCloseTo(60);
    // A plan covering all the new money pays no brokerage.
    const p = yearCost(get('Sharesies', '$7'), u, r);
    expect(p.brokerage).toBe(0);
    expect(p.subscription).toBe(84);
  });

  it('charges selling and buying when switching, nothing for the same option or a plan change', () => {
    const sh = get('Sharesies', 'Pay'), s = get('Simplicity'), h = get('Hatch');
    expect(switchCost(sh, sh, 50_000, 4, 1, r)).toBe(0);
    expect(switchCost(sh, get('Sharesies', '$15'), 50_000, 4, 1, r)).toBe(0);
    // Sell 4 lines on Sharesies (capped fees + 0.5% FX), buy one Simplicity fund for nothing.
    expect(switchCost(sh, s, 50_000, 4, 1, r)).toBeCloseTo(4 * 5 * 1.7 + 250);
    expect(switchCost(s, h, 50_000, 1, 1, r)).toBeCloseTo(3 * 1.7 + 250);
  });

  it('finds the balance where a cheaper-to-hold option overtakes one with a subscription', () => {
    const u = { balance: 0, newMoney: 0, orders: 12, foreign: 0 };
    const plus = get('Kernel', 'Plus'), core = get('Kernel', 'Global');
    // NZ$60 a year against 0.13% less: 60 / 0.0013 ≈ 46,154.
    expect(breakevenBalance(core, plus, u, r)).toBeCloseTo(60 / 0.0013, 0);
    expect(breakevenBalance(plus, core, u, r)).toBe(Infinity);
    expect(breakevenBalance(core, get('Simplicity'), u, r)).toBe(0);
  });

  it('ranks options over the horizon and advises staying when the win is small', () => {
    const u = { balance: 100_000, newMoney: 12_000, orders: 12, foreign: 0.8 };
    const core = get('Kernel', 'Global');
    const rows = compare(opts, core, u, { years: 10, growth: 0.06, lines: 2 }, r);
    expect(rows[0].total).toBeLessThanOrEqual(rows[1].total);
    expect(rows.find((x) => x.current)!.switchCost).toBe(0);
    const a = advise(rows)!;
    expect(a.kind).toBe('move');
    expect(a.saved).toBeGreaterThan(0);
    expect(a.best.payback).toBeLessThan(24);
    // Tiny balance: the switch isn't worth it.
    const small = compare(opts, get('Simplicity'), { ...u, balance: 1000, newMoney: 0 }, { years: 1, growth: 0, lines: 1 }, r);
    expect(advise(small)!.kind).toBe('stay');
    expect(totalOver(get('Simplicity'), { ...u, newMoney: 0 }, 2, 0.1, r)).toBeCloseTo(230 + 253);
  });

  it('picks the cheapest option at each balance', () => {
    const t = cheapestByBalance(opts, { balance: 0, newMoney: 0, orders: 12, foreign: 0 }, [10_000, 1_000_000], r);
    expect(t[1].option.fundFee).toBeLessThanOrEqual(0.0006);
  });

  it('matches holdings to options by platform name, marked option first', () => {
    const fees: FeeOption[] = readFees(platformFeesTab()).options;
    const ys = matchHoldings(readHoldings(sampleHoldings().Holdings), fees);
    const broker = ys.find((y) => y.platform === 'Broker')!;
    expect(broker.option?.platform).toBe('Sharesies');
    expect(broker.option?.yours).toBe(true);
    expect(broker.lines).toBe(4);
    expect(broker.foreign).toBeGreaterThan(0);
    expect(ys.find((y) => y.platform === 'Platform A')!.option?.platform).toBe('InvestNow');
    expect(ys.find((y) => y.platform === 'Bank')!.option).toBeNull();
  });
});

describe('several pots', () => {
  it('adds up where the money is now and charges selling each pot to move', () => {
    const opts2 = parseFees(BUILT_IN_FEES);
    const s = opts2.find((o) => o.platform === 'Simplicity' && o.kind === 'fund')!;
    const h = opts2.find((o) => o.platform === 'Hatch')!;
    const pots = [
      { option: s, value: 60_000, lines: 1, foreign: 0, label: 'Funds' },
      { option: h, value: 40_000, lines: 2, foreign: 1, label: 'Shares' },
    ];
    const u = { balance: 100_000, newMoney: 0, orders: 12, foreign: 0.4 };
    const rows = comparePots(opts2, pots, u, { years: 1, growth: 0 }, r);
    const now = rows.find((x) => x.current)!;
    expect(now.option.platform).toBe('Where it is now');
    expect(now.year.total).toBeCloseTo(60_000 * 0.0023 + 40_000 * 0.0006);
    const toS = rows.find((x) => x.option.id === s.id)!;
    // Only the Hatch pot is sold: 2 orders of US$3 and 0.5% FX back.
    expect(toS.switchCost).toBeCloseTo(2 * 3 * 1.7 + 200);
    // One pot behaves like compare().
    expect(comparePots(opts2, [pots[0]], u, { years: 1, growth: 0 }, r).find((x) => x.current)!.option.id).toBe(s.id);
  });
});

describe('forex everywhere', () => {
  const o2 = parseFees(BUILT_IN_FEES);
  const kernelCore = o2.find((o) => o.option.includes('(Core)'))!;
  const hatch = o2.find((o) => o.platform === 'Hatch')!;

  it('every built-in row has the FX on dividends column, Kernel shares change dividends to NZ$', () => {
    expect(BUILT_IN_FEES.every((row) => row.length === BUILT_IN_FEES[0].length)).toBe(true);
    expect(kernelCore.fxDividends).toBe(true);
    expect(hatch.fxDividends).toBe(false);
  });

  it('charges FX on foreign dividends changed into NZ$', () => {
    const u = { balance: 100_000, newMoney: 0, orders: 12, foreign: 1, dividends: 0.02 };
    expect(yearCost(kernelCore, u, r).fx).toBeCloseTo(100_000 * 0.02 * 0.015);
    expect(yearCost(hatch, u, r).fx).toBe(0);
    // That FX grows with the balance, so it moves the breakeven too.
    expect(breakevenBalance(kernelCore, hatch, { ...u, newMoney: 12_000 }, r)).toBeLessThan(Infinity);
  });

  it('adds selling and changing back to NZ$ at the end when asked', () => {
    const u = { balance: 100_000, newMoney: 0, orders: 12, foreign: 1 };
    expect(exitCost(hatch, 100_000, 2, 1, r)).toBeCloseTo(2 * 3 * 1.7 + 500);
    expect(totalOver(hatch, u, 1, 0, r, true, 2) - totalOver(hatch, u, 1, 0, r)).toBeCloseTo(2 * 3 * 1.7 + 500);
    expect(exitCost(o2.find((o) => o.platform === 'Simplicity' && o.kind === 'fund')!, 100_000, 1, 1, r)).toBe(0);
  });

  it('draws one line per platform at its cheapest option, with its FX part', () => {
    const bs = chartBalances(100_000, 10);
    expect(bs[0]).toBe(0);
    expect(bs[10]).toBe(200_000);
    const c = costCurves(o2, { balance: 0, newMoney: 12_000, orders: 12, foreign: 1, dividends: 0.02 }, bs, r);
    expect(c.map((x) => x.platform)).toContain('Sharesies');
    const k = c.find((x) => x.platform === 'Kernel')!;
    expect(k.costs).toHaveLength(11);
    expect(k.fx.every((f, i) => f <= k.costs[i])).toBe(true);
  });
});

describe('paid plans', () => {
  const o3 = parseFees(BUILT_IN_FEES);
  const sh = (p: string) => o3.find((o) => o.platform === 'Sharesies' && o.option.startsWith(p))!;
  it('has every Sharesies plan and the Kernel Plus shares plan', () => {
    expect(['Pay', '$3', '$7', '$15'].map((p) => sh(p)?.monthly)).toEqual([0, 3, 7, 15]);
    expect(o3.some((o) => o.option === 'US shares and ETFs (Plus)' && o.monthly === 5 && Math.abs(o.fxPct - 0.006) < 1e-9)).toBe(true);
  });
  it('a plan is worth it once enough brokerage is covered, and auto-invest is covered further', () => {
    const u = (newMoney: number, auto = false) => ({ balance: 0, newMoney, orders: 12, foreign: 1, auto });
    // NZ$100 a month: PAYG 1.9% = $22.80 a year beats the $3 plan's $36.
    expect(yearCost(sh('Pay'), u(1200), r).total).toBeLessThan(yearCost(sh('$3'), u(1200), r).total);
    // NZ$500 a month: capped PAYG ≈ 12 × US$5 beats nothing; the $3 plan covers it all.
    expect(yearCost(sh('$3'), u(6000), r).brokerage).toBe(0);
    expect(yearCost(sh('$3'), u(6000), r).total).toBeLessThan(yearCost(sh('Pay'), u(6000), r).total);
    // NZ$1,000 a month by auto-invest: the $3 plan covers it; by hand only half.
    expect(yearCost(sh('$3'), u(12000, true), r).brokerage).toBe(0);
    expect(yearCost(sh('$3'), u(12000), r).brokerage).toBeGreaterThan(0);
  });
});

describe('KiwiSaver', () => {
  const o4 = parseFees(BUILT_IN_FEES);
  const hold = (platform: string, name: string, value: number) => ({ platform, name, value, date: '', assetClass: 'Global shares', currency: 'NZD' });

  it('matches a KiwiSaver platform by the provider in the holdings names, only to KiwiSaver rows', () => {
    const ys = matchHoldings([
      hold('KiwiSaver', 'Simplicity High Growth – shares', 1000),
      hold('KiwiSaver', 'Simplicity High Growth – cash', 200),
      hold('Simplicity', 'High Growth Investment Fund', 500),
      hold('Term deposit', '', 900),
      hold('Shares (direct)', 'Example Co (EXC) – 10 shares', 300),
    ], o4);
    const ks = ys.find((y) => y.platform === 'KiwiSaver')!;
    expect(ks.option).toMatchObject({ platform: 'Simplicity', kind: 'kiwisaver' });
    expect(ks.value).toBe(1200);
    expect(ys.find((y) => y.platform === 'Simplicity')!.option?.kind).toBe('fund');
    expect(ys.find((y) => y.platform === 'Term deposit')!.option).toBeNull();
    expect(ys.find((y) => y.platform === 'Shares (direct)')!.option).toBeNull();
  });

  it('compares KiwiSaver only with schemes, and moving scheme is free', () => {
    const ks = optionsFor(o4, true);
    expect(ks.map((o) => o.platform).sort()).toEqual(['Kernel', 'Sharesies', 'Simplicity']);
    expect(optionsFor(o4, false).some((o) => o.kind === 'kiwisaver')).toBe(false);
    const simp = ks.find((o) => o.platform === 'Simplicity')!;
    const rows = comparePots(ks, [{ option: simp, value: 100_000, lines: 5, foreign: 0.5, label: 'KiwiSaver' }],
      { balance: 100_000, newMoney: 5000, orders: 12, foreign: 0.5 }, { years: 10, growth: 0.06, exit: true }, r);
    expect(rows.every((x) => x.switchCost === 0)).toBe(true);
    expect(rows[0].option.platform).toBe('Simplicity');
  });
});
