/**
 * Investments → Platforms: what each investment platform would cost you a year,
 * what moving your money there would cost once, how long that takes to pay
 * back, and which is cheapest for your balances.
 *
 * Fees come from the "platformfees" dataset (a tab in the sheet, one row per
 * platform option, editable because fees change) or, without that tab, from the
 * public fee schedules built in below. Pure functions of (fee rows, holdings,
 * assumptions); nothing leaves the device.
 */
import type { AppConfig } from '../config/appConfig';
import { toNumber } from '../data/types';
import type { Holding } from './invest';
import type { AssumptionDef, Assumptions } from './scenario';

type Grid = string[][];

export type FeeCurrency = 'NZD' | 'USD' | 'AUD';

/** One way of investing on a platform (a fund, a plan, a market). */
export interface FeeOption {
  id: string;
  platform: string;
  option: string;
  /**
   * 'fund': a managed fund the platform runs or sells; 'shares': listed shares or ETFs you buy and sell yourself;
   * 'kiwisaver': a KiwiSaver scheme (only compared with other schemes, and moving between them is free).
   */
  kind: 'fund' | 'shares' | 'kiwisaver';
  /** Yearly fund or ETF fee (fraction of the balance). For shares, the fee of a low-cost world ETF you'd buy there. */
  fundFee: number;
  /** Yearly platform or admin fee (fraction of the balance). */
  adminFee: number;
  /** Subscription, NZ$ a month. */
  monthly: number;
  /** Brokerage per order as a fraction of the order, with a minimum, a cap (0 = none) and a flat part, in feeCurrency. */
  tradePct: number;
  tradeMin: number;
  tradeMax: number;
  tradeFlat: number;
  feeCurrency: FeeCurrency;
  /** Currency exchange fee each way (fraction), with a minimum per exchange in feeCurrency. */
  fxPct: number;
  fxMin: number;
  /** Fund buy and sell fee (fraction of each buy or sell). */
  buySellPct: number;
  /** Foreign dividends are changed into NZ$ (paying the FX fee) rather than kept or reinvested in their currency. */
  fxDividends: boolean;
  /** NZ$ of orders a month a plan covers (no brokerage on them), and of auto-invest orders. */
  covered: number;
  coveredAuto: number;
  offers: string;
  watch: string;
  source: string;
  asAt: string;
  /** Words matched against the Platform column of your holdings. */
  match: string[];
  /** The option you use on that platform. */
  yours: boolean;
}

/** Checked on this date from the sources on each row. */
export const FEES_CHECKED = '27 Nov 2026';

const S = {
  simplicity: 'https://simplicity.kiwi/learn/updates/were-cutting-fees-again',
  kernelFunds: 'https://intercom.help/kernelwealth/en/articles/5881438-how-much-does-it-cost-to-invest-in-funds',
  kernelShares: 'https://kernelwealth.co.nz/shares-etfs/',
  investnow: 'https://investnow.co.nz/fund-manager/investnow-foundation-series/',
  hatch: 'https://hatchinvest.nz/pricing',
  sharesies: 'https://www.sharesies.nz/pricing',
  ibkr: 'https://www.interactivebrokers.com.au/en/pricing/commissions-home.php',
};

/**
 * Built-in public fee schedules (used when the sheet has no Platform fees tab).
 * ETF fee for share platforms is a typical world ETF (0.06%); change it in the tab.
 * Columns as in the sheet tab, so this doubles as its template.
 */
export const BUILT_IN_FEES: Grid = [
  ['Platform', 'Option', 'Kind', 'Fund fee', 'Admin fee', 'Monthly', 'Trade %', 'Trade min', 'Trade max', 'Trade flat', 'Fee currency', 'FX %', 'FX min', 'Buy/sell %', 'Covered a month', 'Covered auto-invest', 'FX on dividends', 'Offers', 'Watch out', 'Source', 'As at', 'Match', 'Yours'],
  ['Simplicity', 'KiwiSaver (e.g. High Growth)', 'kiwisaver', '0.23%', '0%', '0', '0%', '0', '0', '0', 'NZD', '0%', '0', '0%', '0', '0', '',
    'Six diversified index funds, all 0.23% since 1 Oct 2026; no member fee', 'No single-sector funds in KiwiSaver', S.simplicity, 'Oct 2026', 'Simplicity', ''],
  ['Kernel', 'KiwiSaver (e.g. High Growth)', 'kiwisaver', '0.25%', '0%', '0', '0%', '0', '0', '0', 'NZD', '0%', '0', '0%', '0', '0', '',
    'Build your own mix from Kernel index funds (0.25–0.30% core, 0.45% specialty); no other fees', 'No bond funds in KiwiSaver', S.kernelFunds, 'Nov 2026', 'Kernel', ''],
  ['Sharesies', 'KiwiSaver (Smartshares Growth base fund)', 'kiwisaver', '0.51%', '0%', '0', '0%', '0', '0', '0', 'NZD', '0%', '0', '0%', '0', '0', '',
    'Base fund from 0.09% (Sharesies US500) to 1.49%; up to half in self-select picks (1% to buy up to $1,000, then 0.1%, plus 0.15% a year admin)', 'Funds holding US$ pay 0.5% FX on buys and sells', S.sharesies, 'Oct 2026', 'Sharesies', ''],
  ['Simplicity', 'Diversified fund (e.g. Growth)', 'fund', '0.23%', '0%', '0', '0%', '0', '0', '0', 'NZD', '0%', '0', '0%', '0', '0', '',
    'Six diversified index funds and KiwiSaver, all 0.23% since 1 Oct 2026; no member fee; PIE tax', 'Funds only, no single shares; you can\'t pick the mix inside a fund', S.simplicity, 'Oct 2026', 'Simplicity', ''],
  ['Kernel', 'Funds (Global 100, S&P 500, NZ 20)', 'fund', '0.25%', '0%', '0', '0%', '0', '0', '0', 'NZD', '0%', '0', '0%', '0', '0', '',
    'Index funds 0.25–0.30%, no brokerage, entry or exit fees; KiwiSaver with the same funds; PIE tax', 'Specialty funds 0.45%', S.kernelFunds, 'Nov 2026', 'Kernel', ''],
  ['Kernel', 'Plus plan: Total World fund', 'fund', '0.12%', '0%', '5', '0%', '0', '0', '0', 'NZD', '0%', '0', '0%', '0', '0', '',
    'Total World fund 0.12% (paid plans only); US shares at 0.6% FX, no brokerage', 'NZ$5 a month whatever the balance', S.kernelFunds, 'Nov 2026', 'Kernel', ''],
  ['Kernel', 'US shares and ETFs (Core)', 'shares', '0.06%', '0%', '0', '0%', '0', '0', '0', 'NZD', '1.5%', '0', '0%', '0', '0', 'yes',
    'US shares and ETFs from $1, no brokerage, traded in NZD', '1.5% FX each way on Core (0.6% Plus $5/m, 0.4% Premium $15/m)', S.kernelShares, 'Oct 2026', 'Kernel', ''],
  ['Kernel', 'US shares and ETFs (Plus)', 'shares', '0.06%', '0%', '5', '0%', '0', '0', '0', 'NZD', '0.6%', '0', '0%', '0', '0', 'yes',
    'As Core with 0.6% FX; also opens the Total World fund', 'NZ$5 a month', S.kernelShares, 'Oct 2026', 'Kernel', ''],
  ['Kernel', 'US shares and ETFs (Premium)', 'shares', '0.06%', '0%', '15', '0%', '0', '0', '0', 'NZD', '0.4%', '0', '0%', '0', '0', 'yes',
    'As Core with 0.4% FX', 'NZ$15 a month', S.kernelShares, 'Oct 2026', 'Kernel', ''],
  ['InvestNow', 'Foundation Series Total World', 'fund', '0.06%', '0%', '0', '0%', '0', '0', '0', 'NZD', '0%', '0', '0.5%', '0', '0', '',
    'Hundreds of managed funds from many managers, no account or admin fee; Foundation Series US 500 0.03%, diversified 0.37%; term deposits; KiwiSaver', 'Foundation core funds charge 0.5% on each buy and sell; no shares; cash earns no interest', S.investnow, 'Nov 2026', 'InvestNow, Invest Now', ''],
  ['Hatch', 'US shares and ETFs', 'shares', '0.06%', '0%', '0', '0%', '0', '0', '3', 'USD', '0.5%', '0', '0%', '0', '0', '',
    'US shares and ETFs, US$3 an order up to 300 shares, free dividend reinvestment, no account fees', '0.5% FX each way (lower above NZ$100k deposited); US only; US$0.50 a year US tax filing', S.hatch, 'Oct 2026', 'Hatch', ''],
  ['Sharesies', 'Pay as you go (US shares)', 'shares', '0.06%', '0%', '0', '1.9%', '0', '5', '0', 'USD', '0.5%', '0', '0%', '0', '0', '',
    'NZ, Australian and US shares, ETFs and managed funds (no fee on funds); KiwiSaver; Save account', '1.9% an order, capped US$5 (NZ$25 NZX, A$15 ASX); 0.5% FX', S.sharesies, 'Oct 2026', 'Sharesies', ''],
  ['Sharesies', '$3 plan (covers NZ$500 a month)', 'shares', '0.06%', '0%', '3', '1.9%', '0', '5', '0', 'USD', '0.5%', '0', '0%', '500', '1000', '',
    'As pay as you go, with NZ$500 of orders a month (NZ$1,000 auto-invest) free of brokerage', 'Orders above the cover pay the capped fees', S.sharesies, 'Oct 2026', 'Sharesies', ''],
  ['Sharesies', '$7 plan (covers NZ$1,000 a month)', 'shares', '0.06%', '0%', '7', '1.9%', '0', '5', '0', 'USD', '0.5%', '0', '0%', '1000', '3000', '',
    'As pay as you go, with NZ$1,000 of orders a month (NZ$3,000 auto-invest) free of brokerage', 'Orders above the cover pay the capped fees', S.sharesies, 'Oct 2026', 'Sharesies', ''],
  ['Sharesies', '$15 plan (covers NZ$5,000 a month)', 'shares', '0.06%', '0%', '15', '1.9%', '0', '5', '0', 'USD', '0.5%', '0', '0%', '5000', '10000', '',
    'NZ$5,000 of orders a month (NZ$10,000 auto-invest) free of brokerage, market depth and live US data', 'Orders above the cover pay the capped fees', S.sharesies, 'Oct 2026', 'Sharesies', ''],
  ['IBKR', 'US shares and ETFs (fixed)', 'shares', '0.06%', '0%', '0', '0.01%', '1', '0', '0', 'USD', '0.002%', '2', '0%', '0', '0', '',
    'Global markets incl. US and ASX, very low commissions and FX, no inactivity fee', 'No NZX; US-listed ETFs are FIF and lose 15% US tax on dividends; USD 2 minimum per FX conversion', S.ibkr, 'Nov 2026', 'IBKR, Interactive', ''],
];

function header(grid: Grid): { at: (re: RegExp) => number; rows: Grid } {
  const hi = grid.findIndex((r) => r.some((c) => /^platform$/i.test((c ?? '').trim())));
  if (hi < 0) return { at: () => -1, rows: [] };
  const head = grid[hi].map((h) => (h ?? '').trim());
  return { at: (re) => head.findIndex((h) => re.test(h)), rows: grid.slice(hi + 1) };
}

const frac = (s: string) => {
  const n = toNumber(s);
  if (!Number.isFinite(n)) return 0;
  // "0.5" typed without % means 0.5%; a fraction like 0.005 stays as it is.
  return /%/.test(s) ? n : n >= 0.1 ? n / 100 : n;
};
const num = (s: string) => {
  const n = toNumber(s);
  return Number.isFinite(n) ? n : 0;
};

/** Fee rows from the sheet tab, or the built-in ones when the tab is missing or empty. */
export function readFees(grid: Grid | undefined): { options: FeeOption[]; builtIn: boolean } {
  const fromSheet = grid?.length ? parseFees(grid) : [];
  if (fromSheet.length) return { options: fromSheet, builtIn: false };
  return { options: parseFees(BUILT_IN_FEES), builtIn: true };
}

export function parseFees(grid: Grid): FeeOption[] {
  const { at, rows } = header(grid);
  const c = {
    platform: at(/^platform$/i), option: at(/^option|^product|^plan/i), kind: at(/^kind|^type/i),
    fund: at(/^fund fee|^etf fee|^management/i), admin: at(/^admin|^platform fee/i), monthly: at(/^monthly|subscription/i),
    tradePct: at(/^trade %|^brokerage %/i), tradeMin: at(/^trade min/i), tradeMax: at(/^trade max|^trade cap/i), tradeFlat: at(/^trade flat|^per order/i),
    cur: at(/currency/i), fx: at(/^fx %|^fx fee|^exchange/i), fxMin: at(/^fx min/i), buySell: at(/^buy\/?sell|^transaction/i),
    covered: at(/^covered a month|^covered$/i), coveredAuto: at(/^covered auto/i), fxDiv: at(/dividend/i), offers: at(/^offers|^what/i), watch: at(/^watch|^downside|^cons/i), source: at(/^source/i),
    asAt: at(/^as at|^checked|^date/i), match: at(/^match/i), yours: at(/^yours|^current|^mine/i),
  };
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  const out: FeeOption[] = [];
  for (const r of rows) {
    const platform = get(r, c.platform);
    if (!platform || platform.startsWith('#')) continue;
    const option = get(r, c.option) || platform;
    const cur = get(r, c.cur).toUpperCase();
    const match = (get(r, c.match) || platform).split(/[,;]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    out.push({
      id: `${platform}|${option}`,
      platform,
      option,
      kind: /kiwi/i.test(get(r, c.kind)) ? 'kiwisaver' : /share|etf|broker/i.test(get(r, c.kind)) ? 'shares' : 'fund',
      fundFee: frac(get(r, c.fund)),
      adminFee: frac(get(r, c.admin)),
      monthly: num(get(r, c.monthly)),
      tradePct: frac(get(r, c.tradePct)),
      tradeMin: num(get(r, c.tradeMin)),
      tradeMax: num(get(r, c.tradeMax)),
      tradeFlat: num(get(r, c.tradeFlat)),
      feeCurrency: cur === 'USD' || cur === 'AUD' ? cur : 'NZD',
      fxPct: frac(get(r, c.fx)),
      fxMin: num(get(r, c.fxMin)),
      buySellPct: frac(get(r, c.buySell)),
      covered: num(get(r, c.covered)),
      coveredAuto: num(get(r, c.coveredAuto)),
      fxDividends: /^(y|yes|x|true|1|✓)$/i.test(get(r, c.fxDiv)),
      offers: get(r, c.offers),
      watch: get(r, c.watch),
      source: get(r, c.source),
      asAt: get(r, c.asAt),
      match,
      yours: /^(y|yes|x|true|1|✓)$/i.test(get(r, c.yours)),
    });
  }
  return out;
}

export const PLATFORM_DEFS: AssumptionDef[] = [
  { key: 'balance', label: 'Money to compare', min: 0, max: 2_000_000, step: 1000, default: 100_000, format: 'money' },
  { key: 'newMoney', label: 'New money invested a year', min: 0, max: 200_000, step: 500, default: 12_000, format: 'money' },
  { key: 'orders', label: 'Buy orders a year', min: 1, max: 104, step: 1, default: 12, format: 'number' },
  { key: 'auto', label: 'New money goes in by auto-invest', min: 0, max: 1, step: 1, default: 0, format: 'toggle' },
  { key: 'foreign', label: 'Share bought in foreign currency (share platforms)', min: 0, max: 1, step: 0.05, default: 0.8, format: 'percent' },
  { key: 'dividends', label: 'Dividend yield (foreign shares)', min: 0, max: 0.06, step: 0.0025, default: 0.02, format: 'percent' },
  { key: 'exit', label: 'Count selling and changing back to NZ$ at the end', min: 0, max: 1, step: 1, default: 1, format: 'toggle' },
  { key: 'years', label: 'Years to compare over', min: 1, max: 30, step: 1, default: 10, format: 'number' },
  { key: 'growth', label: 'Growth a year', min: 0, max: 0.12, step: 0.005, default: 0.06, format: 'percent' },
  { key: 'usd', label: 'NZ$ for one US$', min: 1.2, max: 2.4, step: 0.01, default: 1.72, format: 'number' },
];

export interface Rates {
  usd: number;
  aud: number;
}

const toNzd = (amount: number, cur: FeeCurrency, r: Rates) => amount * (cur === 'USD' ? r.usd : cur === 'AUD' ? r.aud : 1);

/** Brokerage on one order of `amount` NZ$. */
export function orderFee(o: FeeOption, amount: number, r: Rates): number {
  if (amount <= 0) return 0;
  let fee = amount * o.tradePct;
  if (o.tradeMin > 0) fee = Math.max(fee, toNzd(o.tradeMin, o.feeCurrency, r));
  if (o.tradeMax > 0) fee = Math.min(fee, toNzd(o.tradeMax, o.feeCurrency, r));
  return fee + toNzd(o.tradeFlat, o.feeCurrency, r);
}

/** Currency exchange on `amount` NZ$ of foreign purchases, done in `times` exchanges. */
export function fxFee(o: FeeOption, amount: number, times: number, r: Rates): number {
  if (amount <= 0 || o.fxPct <= 0) return 0;
  const n = Math.max(1, times);
  return n * Math.max((amount / n) * o.fxPct, toNzd(o.fxMin, o.feeCurrency, r));
}

export interface Usage {
  balance: number;
  newMoney: number;
  orders: number;
  /** Share of share-platform buys in a foreign currency. */
  foreign: number;
  /** Yearly dividend yield of the foreign shares (for FX on dividends changed into NZ$). */
  dividends?: number;
  /** New money goes in by auto-invest (plans cover more of it). */
  auto?: boolean;
}

export interface YearCost {
  holding: number;
  subscription: number;
  brokerage: number;
  fx: number;
  buySell: number;
  total: number;
}

/** What one year on an option costs for a balance and the new money put in that year. */
export function yearCost(o: FeeOption, u: Usage, r: Rates): YearCost {
  const holding = u.balance * (o.fundFee + o.adminFee);
  const subscription = 12 * o.monthly;
  const orders = Math.max(1, Math.round(u.orders));
  const each = u.newMoney / orders;
  const cover = u.auto && o.coveredAuto > 0 ? o.coveredAuto : o.covered;
  const coveredShare = cover > 0 && u.newMoney > 0 ? Math.min(1, (cover * 12) / u.newMoney) : 0;
  const brokerage = u.newMoney > 0 ? orders * orderFee(o, each, r) * (1 - coveredShare) : 0;
  const foreign = o.kind === 'shares' ? u.foreign : 0;
  const divFx = o.fxDividends ? u.balance * foreign * (u.dividends ?? 0) * o.fxPct : 0;
  const fx = fxFee(o, u.newMoney * foreign, orders, r) + divFx;
  const buySell = u.newMoney * o.buySellPct;
  return { holding, subscription, brokerage, fx, buySell, total: holding + subscription + brokerage + fx + buySell };
}

/** One-off cost of selling `balance` on `from` (in `lines` holdings) and buying it again on `to`. */
export function switchCost(from: FeeOption | null, to: FeeOption, balance: number, lines: number, foreign: number, r: Rates): number {
  if (balance <= 0 || (from && from.id === to.id)) return 0;
  // KiwiSaver moves between schemes by transfer, with no selling fees.
  if (to.kind === 'kiwisaver') return 0;
  // Moving between options on the same platform (e.g. a plan) usually needs no selling.
  if (from && from.platform === to.platform && from.kind === to.kind) return 0;
  const n = Math.max(1, Math.round(lines));
  const side = (o: FeeOption) => n * orderFee(o, balance / n, r) + fxFee(o, balance * (o.kind === 'shares' ? foreign : 0), n, r) + balance * o.buySellPct;
  return (from ? side(from) : 0) + side(to);
}

/** Selling `balance` in `lines` holdings and changing the foreign part back into NZ$. */
export function exitCost(o: FeeOption, balance: number, lines: number, foreign: number, r: Rates): number {
  if (balance <= 0) return 0;
  const n = Math.max(1, Math.round(lines));
  const f = o.kind === 'shares' ? foreign : 0;
  return (o.kind === 'shares' ? n * orderFee(o, balance / n, r) : 0) + fxFee(o, balance * f, n, r) + balance * o.buySellPct;
}

/**
 * Total fees over `years`, with the balance growing and new money added each year;
 * with `exit`, also selling it all and changing it back to NZ$ at the end.
 */
export function totalOver(o: FeeOption, u: Usage, years: number, growth: number, r: Rates, exit = false, lines = 1): number {
  let b = u.balance, sum = 0;
  for (let y = 0; y < years; y++) {
    sum += yearCost(o, { ...u, balance: b }, r).total;
    b = b * (1 + growth) + u.newMoney;
  }
  return sum + (exit ? exitCost(o, b, lines, u.foreign, r) : 0);
}

/**
 * The balance above which `to` costs less a year than `from` (for the same new money).
 * 0 when it is already cheaper at any balance, Infinity when it never is.
 */
export function breakevenBalance(from: FeeOption, to: FeeOption, u: Usage, r: Rates): number {
  const at = (o: FeeOption, b: number) => yearCost(o, { ...u, balance: b }, r).total;
  const fixedFrom = at(from, 0), fixedTo = at(to, 0);
  // Costs rise in a straight line with the balance (fund, platform and dividend FX fees).
  const rateFrom = (at(from, 1e6) - fixedFrom) / 1e6, rateTo = (at(to, 1e6) - fixedTo) / 1e6;
  if (fixedTo <= fixedFrom && rateTo <= rateFrom) return 0;
  if (rateTo >= rateFrom) return Infinity;
  return (fixedTo - fixedFrom) / (rateFrom - rateTo);
}

/** Your holdings by platform, each matched to a fee option (or null when none matches). */
export interface Yours {
  platform: string;
  value: number;
  lines: number;
  foreign: number;
  option: FeeOption | null;
}

const isForeign = (h: Holding) => !!h.currency && !/^nzd\b|^nz\b|new zealand/i.test(h.currency.trim());

export function matchHoldings(holdings: Holding[], options: FeeOption[]): Yours[] {
  const by = new Map<string, Holding[]>();
  for (const h of holdings) by.set(h.platform, [...(by.get(h.platform) ?? []), h]);
  return [...by.entries()]
    .map(([platform, hs]) => {
      const p = platform.toLowerCase();
      const names = hs.map((h) => h.name).join(' ').toLowerCase();
      // KiwiSaver only matches KiwiSaver rows; the provider may be named in the platform or in the holdings' names.
      const ks = /kiwi ?saver/.test(p);
      const rows = options.filter((o) => (o.kind === 'kiwisaver') === ks);
      const byPlatform = rows.filter((o) => o.match.some((m) => p.includes(m)));
      const cands = byPlatform.length ? byPlatform : ks ? rows.filter((o) => o.match.some((m) => names.includes(m))) : [];
      const option = cands.find((o) => o.yours) ?? cands[0] ?? null;
      const value = hs.reduce((s, h) => s + h.value, 0);
      const foreignValue = hs.filter(isForeign).reduce((s, h) => s + h.value, 0);
      return { platform, value, lines: hs.length, foreign: value > 0 ? foreignValue / value : 0, option };
    })
    .sort((a, b) => b.value - a.value);
}

export interface Compared {
  option: FeeOption;
  year: YearCost;
  switchCost: number;
  /** Yearly saving against where the money is now (negative: costs more). */
  saving: number;
  /** Months for the saving to pay back the switch, Infinity when it never does, 0 when nothing to pay back. */
  payback: number;
  /** Fees over the horizon, including the switch. */
  total: number;
  /** Balance above which it beats where the money is now. */
  breakeven: number;
  current: boolean;
}

/**
 * Every option for one pot of money that sits on `current` (null = nowhere yet,
 * e.g. new money only), cheapest over the horizon first.
 */
export function compare(options: FeeOption[], current: FeeOption | null, u: Usage, a: { years: number; growth: number; lines: number; exit?: boolean }, r: Rates): Compared[] {
  const now = current ? yearCost(current, u, r).total : NaN;
  return options
    .map((o) => {
      const year = yearCost(o, u, r);
      const sw = current ? switchCost(current, o, u.balance, a.lines, u.foreign, r) : 0;
      const saving = current ? now - year.total : 0;
      const payback = sw <= 0 ? 0 : saving > 0 ? (sw / saving) * 12 : Infinity;
      return {
        option: o,
        year,
        switchCost: sw,
        saving,
        payback,
        total: totalOver(o, u, a.years, a.growth, r, a.exit, a.lines) + sw,
        breakeven: current ? breakevenBalance(current, o, u, r) : 0,
        current: !!current && o.id === current.id,
      };
    })
    .sort((x, y) => x.total - y.total || Number(y.current) - Number(x.current));
}

/** Money on one platform today, in a fee option. */
export interface Pot {
  option: FeeOption;
  value: number;
  lines: number;
  foreign: number;
  label: string;
}

/**
 * Like compare, for money spread over several pots: "now" is a row of its own
 * (fees where each pot is), and moving means selling every pot that isn't
 * already on that option. New money is split by value. `u.balance` scales the pots.
 */
export function comparePots(options: FeeOption[], pots: Pot[], u: Usage, a: { years: number; growth: number; exit?: boolean }, r: Rates): Compared[] {
  const live = pots.filter((p) => p.value > 0);
  if (live.length <= 1) {
    const p = live[0];
    return compare(options, p?.option ?? null, p ? { ...u, foreign: p.foreign } : u, { ...a, lines: p?.lines ?? 1 }, r);
  }
  const sum = live.reduce((s, p) => s + p.value, 0);
  const scale = sum > 0 ? u.balance / sum : 0;
  const parts = live.map((p) => ({ p, u: { ...u, balance: p.value * scale, newMoney: u.newMoney * (p.value / sum), foreign: p.foreign } }));
  const add = (f: (x: (typeof parts)[0]) => YearCost): YearCost => {
    const t: YearCost = { holding: 0, subscription: 0, brokerage: 0, fx: 0, buySell: 0, total: 0 };
    for (const x of parts) {
      const c = f(x);
      for (const k of Object.keys(t) as (keyof YearCost)[]) t[k] += c[k];
    }
    return t;
  };
  // A subscription is paid once per platform option, however many pots use it.
  const subs = new Map(parts.map((x) => [x.p.option.id, 12 * x.p.option.monthly]));
  const nowYear = add((x) => ({ ...yearCost(x.p.option, x.u, r), subscription: 0, total: yearCost(x.p.option, x.u, r).total - 12 * x.p.option.monthly }));
  nowYear.subscription = [...subs.values()].reduce((s, v) => s + v, 0);
  nowYear.total += nowYear.subscription;
  const nowTotal = parts.reduce((s, x) => s + totalOver(x.p.option, x.u, a.years, a.growth, r, a.exit, x.p.lines) - 12 * x.p.option.monthly * a.years, 0) + nowYear.subscription * a.years;
  const nowOption: FeeOption = {
    ...live[0].option, id: 'now', platform: 'Where it is now', option: live.map((p) => p.label).join(', '), yours: true,
  };
  const foreign = live.reduce((s, p) => s + p.value * p.foreign, 0) / (sum || 1);
  const all = { ...u, foreign };
  const rows: Compared[] = options.map((o) => {
    const year = yearCost(o, all, r);
    const sw = parts.reduce((s, x) => s + switchCost(x.p.option, o, x.u.balance, x.p.lines, x.p.foreign, r), 0);
    const saving = nowYear.total - year.total;
    return {
      option: o, year, switchCost: sw, saving,
      payback: sw <= 0 ? 0 : saving > 0 ? (sw / saving) * 12 : Infinity,
      total: totalOver(o, all, a.years, a.growth, r, a.exit, Math.max(1, ...live.map((p) => p.lines))) + sw,
      breakeven: NaN,
      current: false,
    };
  });
  rows.push({ option: nowOption, year: nowYear, switchCost: 0, saving: 0, payback: 0, total: nowTotal, breakeven: NaN, current: true });
  return rows.sort((x, y) => x.total - y.total || Number(y.current) - Number(x.current));
}

export interface Advice {
  kind: 'stay' | 'move' | 'start';
  best: Compared;
  /** Saved over the horizon against staying, after the switch cost. */
  saved: number;
}

/** Stay or move: the cheapest over the horizon; small wins (under `minSaving` a year) say stay. */
export function advise(rows: Compared[], minSaving = 50): Advice | null {
  if (!rows.length) return null;
  const cur = rows.find((r) => r.current);
  const best = rows[0];
  if (!cur) return { kind: 'start', best, saved: 0 };
  const saved = cur.total - best.total;
  if (best.current || best.saving < minSaving || saved <= 0) return { kind: 'stay', best: cur, saved: 0 };
  return { kind: 'move', best, saved };
}

/** For each balance, the cheapest option a year (for the cheapest-by-balance table). */
export function cheapestByBalance(options: FeeOption[], u: Usage, balances: number[], r: Rates): { balance: number; option: FeeOption; cost: number }[] {
  return balances.map((b) => {
    const ranked = options.map((o) => ({ o, c: yearCost(o, { ...u, balance: b }, r).total })).sort((x, y) => x.c - y.c);
    return { balance: b, option: ranked[0].o, cost: ranked[0].c };
  });
}

/** Defaults: settings can set the exchange rate (platform_usd) and orders a year (platform_orders). */
export function platformDefaults(cfg: AppConfig, yours: Yours[]): Assumptions {
  const out: Assumptions = {};
  for (const d of PLATFORM_DEFS) out[d.key] = d.default;
  const matched = yours.filter((y) => y.option);
  const total = matched.reduce((s, y) => s + y.value, 0);
  if (total > 0) out.balance = Math.min(2_000_000, Math.round(total / 1000) * 1000);
  const shares = matched.filter((y) => y.option?.kind === 'shares');
  const sv = shares.reduce((s, y) => s + y.value, 0);
  if (sv > 0) out.foreign = Math.round((shares.reduce((s, y) => s + y.value * y.foreign, 0) / sv) * 20) / 20;
  const usd = toNumber(cfg.settings.platform_usd);
  if (Number.isFinite(usd) && usd > 0) out.usd = usd;
  const orders = toNumber(cfg.settings.platform_orders);
  if (Number.isFinite(orders) && orders > 0) out.orders = orders;
  const nm = toNumber(cfg.settings.platform_new_money);
  if (Number.isFinite(nm) && nm >= 0) out.newMoney = nm;
  return out;
}

export function rates(a: Assumptions): Rates {
  // NZ$ for one A$, taken as about two thirds of the US$ rate; only caps in A$ use it.
  return { usd: a.usd, aud: a.usd * 0.66 };
}

/**
 * Yearly cost on each platform at each balance (its cheapest option there), for the
 * trade-off chart. Lines in the order of the platforms in `options`.
 */
export function costCurves(options: FeeOption[], u: Usage, balances: number[], r: Rates): { platform: string; costs: number[]; fx: number[]; best: string[] }[] {
  const platforms = [...new Set(options.map((o) => o.platform))];
  return platforms.map((platform) => {
    const os = options.filter((o) => o.platform === platform);
    const at = balances.map((b) => os.map((o) => ({ o, c: yearCost(o, { ...u, balance: b }, r) })).sort((x, y) => x.c.total - y.c.total)[0]);
    return { platform, costs: at.map((x) => x.c.total), fx: at.map((x) => x.c.fx), best: at.map((x) => x.o.option) };
  });
}

/** Balances for the chart: 0 to a round number above twice `around`, in `n` steps. */
export function chartBalances(around: number, n = 40): number[] {
  const top = Math.max(50_000, around * 2);
  const unit = top > 500_000 ? 50_000 : top > 100_000 ? 10_000 : 5000;
  const max = Math.ceil(top / unit) * unit;
  return Array.from({ length: n + 1 }, (_, i) => Math.round((max * i) / n));
}

/** The options a pot can move to: KiwiSaver schemes for KiwiSaver, everything else otherwise. */
export function optionsFor(options: FeeOption[], kiwisaver: boolean): FeeOption[] {
  return options.filter((o) => (o.kind === 'kiwisaver') === kiwisaver);
}
