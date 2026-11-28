/**
 * FAKE holdings workbook for development, tests and screenshots. Funds,
 * platforms and figures are made up; the shape matches what the Investments
 * screen reads (see the "dataset" rows in sampleConfig).
 */
import type { Grid } from '../data/source';
import { money } from './sampleSheet';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export const SAMPLE_HOLDINGS_ID = 'sample-holdings-workbook-0000';

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const iso = (y: number, m: number) => {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${last}`;
};

export function sampleHoldings(): Record<string, Grid> {
  const rand = seeded(11);
  const n = 42;
  // Monthly returns: world, all-world, US, home market, cash, and three funds.
  const cols = {
    idx_world: [100], idx_all_world: [100], idx_us500: [100], idx_world_hedged: [100], idx_home_market: [100],
    idx_half_hedged: [100], idx_mix_no_home: [100], idx_mix_market: [100], idx_mix_funds: [100], idx_growth_fund: [100],
  } as Record<string, number[]>;
  const funds = { total_all: [100], fund_world: [100], fund_us: [100], fund_home: [100], fund_growth: [100] } as Record<string, number[]>;
  const dates: string[] = [];
  let y = 2023, m = 4;
  for (let i = 0; i < n; i++) {
    dates.push(iso(y, m));
    m++;
    if (m > 12) { m = 1; y++; }
    if (i === 0) continue;
    const world = 0.014 + (rand() - 0.5) * 0.07;
    const us = world + 0.002 + (rand() - 0.5) * 0.02;
    const all = world - 0.0005 + (rand() - 0.5) * 0.01;
    const hedged = world - 0.003 + (rand() - 0.5) * 0.02;
    const home = 0.002 + (rand() - 0.5) * 0.05;
    const cash = 0.003;
    const half = (world + hedged) / 2;
    const step = (k: string, r: number, t = cols) => t[k].push(t[k][t[k].length - 1] * (1 + r));
    step('idx_world', world); step('idx_all_world', all); step('idx_us500', us); step('idx_world_hedged', hedged);
    step('idx_home_market', home); step('idx_half_hedged', half);
    step('idx_mix_no_home', 0.9 * half + 0.1 * cash);
    step('idx_mix_market', 0.71 * half + 0.185 * home + 0.105 * cash);
    step('idx_mix_funds', 0.71 * (half + 0.0003) + 0.185 * home + 0.105 * cash);
    step('idx_growth_fund', 0.71 * (half + 0.0003) + 0.185 * home + 0.105 * cash + 0.0002);
    step('fund_world', all - 0.0002, funds); step('fund_us', us - 0.0001, funds); step('fund_home', home, funds);
    step('fund_growth', cols.idx_growth_fund[i] / cols.idx_growth_fund[i - 1] - 1, funds);
    step('total_all', 0.5 * (funds.fund_growth[i] / funds.fund_growth[i - 1] - 1) + 0.3 * all + 0.1 * us + 0.1 * home, funds);
  }
  // Exchange rate (foreign units per home unit inverted: home per USD) and cash rates.
  const fx: number[] = [], homeRate: number[] = [], foreignRate: number[] = [];
  for (let i = 0; i < n; i++) {
    fx.push(1.6 + 0.08 * Math.sin(i / 6) + (rand() - 0.5) * 0.03 + i * 0.002);
    homeRate.push(i < 24 ? 5.5 : Math.max(2.25, 5.5 - (i - 24) * 0.25));
    foreignRate.push(i < 28 ? 5.3 : 4.2);
  }
  const table = (t: Record<string, number[]>, extra: Record<string, number[]> = {}) => [
    ['Month end', ...Object.keys(t), ...Object.keys(extra)],
    ...dates.map((d, i) => [d, ...Object.values(t).map((v) => v[i].toFixed(2)), ...Object.values(extra).map((v) => v[i].toFixed(4))]),
  ];

  const holdings: Grid = [
    ['Platform', 'Fund or holding', 'Value (NZD)', 'Value date', 'Asset class', 'Currency exposure', 'Fees % pa', 'Notes', 'Sector', 'Region', 'Units', 'Cost (NZD)', 'Bought'],
    ['Retirement', 'Growth fund – overseas shares (unhedged half)', money(41000), '30/09/2026', 'Global shares', 'Global mix, unhedged', '0.25%', '', '', '', '', '', ''],
    ['Retirement', 'Growth fund – overseas shares (hedged half)', money(41000), '30/09/2026', 'Global shares', 'NZD', '0.25%', '', '', '', '', '', ''],
    ['Retirement', 'Growth fund – home shares', money(21000), '30/09/2026', 'NZ shares', 'NZD', '0.25%', '', '', '', '', '', ''],
    ['Retirement', 'Growth fund – cash', money(12000), '30/09/2026', 'Cash / term deposit', 'NZD', '0.25%', '', '', '', '', '', ''],
    ['Platform A', 'World index fund', money(25000), '24/10/2026', 'Global shares', 'Global mix, unhedged', '0.07%', '', '', '', '', money(21000), ''],
    ['Platform A', 'US index fund', money(7000), '24/10/2026', 'US shares', 'USD', '0.03%', '', '', '', '', money(5500), ''],
    ['Platform A', 'Home market fund', money(3000), '24/10/2026', 'NZ shares', 'NZD', '0.50%', '', '', '', '', '', ''],
    ['Bank', 'Term deposit', money(50000), '30/09/2026', 'Cash / term deposit', 'NZD', '0.00%', '', '', '', '', '', ''],
    ['Shares', 'Example Co shares', money(12000), '30/09/2026', 'NZ shares', 'NZD', '0.00%', '', 'Health Care', 'New Zealand', '', '', ''],
    ['Broker', 'Sample Health (SMH) – ordinary shares', money(9000), '20/11/2026', 'NZ shares', 'NZD', '0.00%', 'Price live in the sheet', 'Health Care', 'New Zealand', '300', money(6000), '14/03/2023'],
    ['Broker', 'Sample Health (SMH) – staff share scheme', money(6000), '20/11/2026', 'NZ shares', 'NZD', '0.00%', 'Price live in the sheet', 'Health Care', 'New Zealand', '200', money(4100), '2/08/2024'],
    ['Broker', 'Sample Rockets (SRKT) – 12 shares', money(2400), '20/11/2026', 'US shares', 'USD', '0.00%', '', 'Industrials', 'United States', '12', money(2900), ''],
    ['Broker', 'Sample Copper Miners ETF (SCOP) – 20 units', money(1500), '20/11/2026', 'Global shares', 'USD', '0.65%', '', 'Materials', 'Canada', '20', money(1200), ''],
  ];
  const picker: Grid = [
    ['id', 'label', 'group', 'method', 'show'],
    ['total_all', 'All my funds (current mix)', 'Totals', "Today's mix, rebalanced monthly.", 'yes'],
    ['fund_growth', 'Growth fund', 'Retirement', 'Actual unit price.', 'yes'],
    ['fund_world', 'World index fund', 'Platform A', 'Estimated from an all-world ETF.', 'yes'],
    ['fund_us', 'US index fund', 'Platform A', 'Estimated from an S&P 500 ETF.', 'yes'],
    ['fund_home', 'Home market fund', 'Platform A', 'Listed price plus dividends.', 'no'],
  ];
  const returns: Grid = [
    ['Holding', 'Platform', 'Value 12 months ago', '12-month return', 'Global shares same 12 months', 'Gap (% points)', 'Approx $ effect vs global shares', 'How measured'],
    ['World index fund', 'Platform A', money(22000), pct(0.137), pct(0.14), pct(-0.003), money(-66), 'Platform report'],
    ['US index fund', 'Platform A', money(6000), pct(0.164), pct(0.14), pct(0.024), money(144), 'Platform report'],
    ['Home market fund', 'Platform A', money(3100), pct(-0.04), pct(0.14), pct(-0.18), money(-558), 'Platform report'],
    ['Growth fund', 'Retirement', money(100000), pct(0.118), pct(0.14), pct(-0.022), money(-2200), 'Unit price'],
    [],
    ['Global shares benchmark: an all-world ETF in NZD', '', '', '', pct(0.14), '', '', ''],
  ];
  const gapsTab: Grid = [
    ['Category', 'Kind', 'Your $', 'Your %', 'Global market %', 'Gap'],
    ...[
      ['Information Technology', 'Sector', 40000, 0.33], ['Health Care', 'Sector', 30000, 0.085], ['Financials', 'Sector', 20000, 0.16],
      ['Industrials', 'Sector', 15000, 0.1], ['Other sectors', 'Sector', 45000, 0.325],
      ['United States', 'Region', 80000, 0.62], ['New Zealand (listed)', 'Region', 35000, 0.001], ['Europe & UK', 'Region', 20000, 0.13],
      ['Emerging markets', 'Region', 5000, 0.1], ['Other regions', 'Region', 10000, 0.149],
    ].map(([c, k, d, w]) => [String(c), String(k), money(Number(d)), '', pct(Number(w)), '']),
    ['Market weights are made up for the sample.'],
    ['Example Co shares (included in Health Care and New Zealand above)', 'Adjustment', '12000'],
  ];
  const snapshots: Grid = [
    ['Snapshot date', 'Total investments $', 'Largest company', 'Largest company % of all', 'Top 10 companies % of all', 'US % of shares', 'Home % of shares', 'Tech % of shares', 'Notes', 'Sector distance, with direct shares', 'Region distance, with direct shares', 'Sector distance, without direct shares', 'Region distance, without direct shares'],
    ['2026-07-12', money(205000), 'Example Co', '6.1%', '24.0%', '55.2%', '21.0%', '30.1%', 'First snapshot.', '11.20%', '22.40%', '6.10%', '15.30%'],
    ['2026-09-20', money(211500), 'Example Co', '5.9%', '24.6%', '56.0%', '20.4%', '30.8%', '', '10.80%', '21.90%', '5.90%', '14.80%'],
    ['2026-11-02', money(216000), 'Example Co', '5.6%', '25.1%', '56.9%', '19.6%', '31.5%', 'Added the US index fund to the look-through.', '10.10%', '21.20%', '5.40%', '14.20%'],
  ];
  const fundUpdates: Grid = [
    ['Quarter end', 'World fund top 10 %', 'World fund 1y return', 'Its own index 1y', 'World shares in NZD 1y', 'Notes'],
    ['2025-03-31', '27.1%', '12.40%', '12.30%', '11.90%', ''],
    ['2025-06-30', '28.4%', '15.80%', '16.00%', '15.40%', ''],
    ['2025-09-30', '30.2%', '27.90%', '28.00%', '27.10%', ''],
    ['2025-12-31', '30.9%', '24.10%', '24.30%', '23.20%', ''],
    ['2026-03-31', '31.4%', '9.80%', '9.90%', '9.10%', ''],
    ['2026-06-30', '32.0%', '14.20%', '14.10%', '13.60%', 'Sample figures.'],
  ];
  const topCompanies: Grid = [
    ['Company', 'Sector', 'Country', 'Via funds $', 'Direct $', 'Total $', '% of all investments', 'Cumulative %'],
    ...[
      ['Example Co', 'Health Care', 'NZ', 900, 12000], ['Chipmaker A', 'Information Technology', 'US', 7400, 0],
      ['Software B', 'Information Technology', 'US', 6100, 0], ['Phone maker C', 'Information Technology', 'US', 5600, 0],
      ['Online shop D', 'Consumer Discretionary', 'US', 3900, 0], ['Search E', 'Communication Services', 'US', 3500, 0],
      ['Power company F', 'Utilities', 'NZ', 2600, 0], ['Airport G', 'Industrials', 'NZ', 2300, 0],
    ].reduce<{ rows: string[][]; cum: number }>((acc, [c, sec, ctry, f, d]) => {
      const tot = Number(f) + Number(d), share = tot / 216000;
      acc.cum += share;
      acc.rows.push([String(c), String(sec), String(ctry), money(Number(f)), money(Number(d)), money(tot), pct(share), pct(acc.cum)]);
      return acc;
    }, { rows: [], cum: 0 }).rows,
  ];
  const cats = ['Information Technology', 'Health Care', 'Financials', 'Industrials', 'Other sectors', 'United States', 'New Zealand (listed)', 'Europe & UK', 'Emerging markets', 'Other regions'];
  const fundMixes: Grid = [
    ['Fund', 'Platform', 'Fee % a year', 'Tax type', 'Shares % of fund', 'Mix source', ...cats],
    ['World index fund', 'Platform A (you hold)', '0.10%', 'PIE', '100%', 'Made up', ...[0.33, 0.085, 0.16, 0.1, 0.325, 0.62, 0.001, 0.13, 0.1, 0.149].map(pct)],
    ['US index fund', 'Platform A (you hold)', '0.05%', 'PIE', '100%', 'Made up', ...[0.4, 0.09, 0.12, 0.08, 0.31, 1, 0, 0, 0, 0].map(pct)],
    ['Emerging markets fund', 'Platform A', '0.30%', 'PIE', '100%', 'Made up', ...[0.24, 0.04, 0.22, 0.07, 0.43, 0, 0, 0, 1, 0].map(pct)],
    ['Europe fund', 'Platform B', '0.25%', 'PIE', '100%', 'Made up', ...[0.08, 0.15, 0.2, 0.16, 0.41, 0, 0, 1, 0, 0].map(pct)],
    ['Balanced fund', 'Platform B', '0.35%', 'PIE', '60%', 'Made up', ...[0.3, 0.1, 0.16, 0.1, 0.34, 0.6, 0.05, 0.15, 0.08, 0.12].map(pct)],
  ];
  const hedgeChoices: Grid = [
    ['Where', 'Fund pair', 'Unhedged option', 'Unhedged fee', 'Hedged option', 'Hedged fee', 'Notes'],
    ['Retirement fund', 'Growth', 'No choice', '', 'No choice', '', 'Fixed at about half hedged.'],
    ['Platform A', 'World', 'World index fund', '0.10%', 'Hedged world index fund', '0.10%', 'Same holdings; small buy fee on both.'],
    ['Platform A', 'US', 'US index fund', '0.05%', 'Hedged US index fund', '0.05%', ''],
  ];
  const plan: Grid = [
    ['key', 'value', 'label', 'source', '', 'risk', 'kind', 'text'],
    ['age_now', '40', 'Your age now', 'Made up', '', 'Currency', 'Already protecting you', 'Most of what you own is in your home currency, so only a small part of your net worth moves with foreign currencies.'],
    ['fx_share', '0.11', 'Share of net worth that moves with foreign currencies', 'Formula', '', 'Currency', 'Where you are exposed', 'A 10% rise in your currency would cut the unhedged overseas holdings.'],
    ['hedged_share', '0.4', 'Hedged share of overseas shares', 'Formula', '', 'Currency', 'Rule', 'Hedge 30% while far from retirement, more as it gets closer.'],
    ['hedge_target', '0.3', 'Target hedged share for your age', 'Rule', '', 'Inflation and interest rates', 'Already protecting you', 'Shares and property have tended to keep pace with inflation.'],
    ['td_real', '-0.01', 'Term deposits after tax and inflation', 'Formula', '', 'Inflation and interest rates', 'Where you are exposed', 'Term deposits earn less than inflation after tax.'],
    ['withdraw_rate', '0.042', 'Withdrawal rate at retirement', 'Formula', '', 'Market crash near retirement', 'Rule', 'Build a cash buffer of two years of spending before retiring.'],
    ['house_value', '700000', 'House value', 'Made up'],
  ];
  return {
    'Index data': table(cols, { USDNZD: fx, 'Home cash rate %': homeRate, 'US cash rate %': foreignRate }),
    'Fund growth': table(funds),
    Picker: picker, Holdings: holdings, Returns: returns, Gaps: gapsTab,
    Snapshots: snapshots, 'Fund updates': fundUpdates, 'Top companies': topCompanies, 'Fund mixes': fundMixes,
    'Hedging choices': hedgeChoices, Plan: plan,
    'Scenario inputs': [
      ['Made-up inputs for the job-loss scenarios.'],
      ['Setting', 'Value', 'Notes', 'Key'],
      ['Years with employer now', '8', '', 'rd_years'],
      ["Weeks' pay for the first year", '4', '', 'rd_first'],
      ["Weeks' pay for each further year", '2', '', 'rd_per_year'],
      ['Maximum weeks', '20', '', 'rd_cap'],
      ['Notice (weeks)', '4', '', 'rd_notice'],
      ['Leave owed (weeks)', '2', '', 'rd_leave'],
      ['Tax on the lump sum', '33%', '', 'rd_tax'],
      [],
      ['Lean food (share of the cheaper option)', '80%', '', 'lean_food'],
      ['Lean travel', '40%', '', 'lean_travel'],
      ['Lean misc', '60%', '', 'lean_misc'],
      ['Lean fun money', '30%', '', 'lean_fun'],
    ],
  };
}
