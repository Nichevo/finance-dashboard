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
  const table = (t: Record<string, number[]>) => [
    ['Month end', ...Object.keys(t)],
    ...dates.map((d, i) => [d, ...Object.values(t).map((v) => v[i].toFixed(2))]),
  ];

  const holdings: Grid = [
    ['Platform', 'Fund or holding', 'Value (NZD)', 'Value date', 'Asset class', 'Currency exposure'],
    ['Retirement', 'Growth fund – overseas shares (unhedged half)', money(41000), '30/09/2026', 'Global shares', 'Global mix, unhedged'],
    ['Retirement', 'Growth fund – overseas shares (hedged half)', money(41000), '30/09/2026', 'Global shares', 'NZD'],
    ['Retirement', 'Growth fund – home shares', money(21000), '30/09/2026', 'NZ shares', 'NZD'],
    ['Retirement', 'Growth fund – cash', money(12000), '30/09/2026', 'Cash / term deposit', 'NZD'],
    ['Platform A', 'World index fund', money(25000), '24/10/2026', 'Global shares', 'Global mix, unhedged'],
    ['Platform A', 'US index fund', money(7000), '24/10/2026', 'US shares', 'USD'],
    ['Platform A', 'Home market fund', money(3000), '24/10/2026', 'NZ shares', 'NZD'],
    ['Bank', 'Term deposit', money(50000), '30/09/2026', 'Cash / term deposit', 'NZD'],
    ['Shares', 'Example Co shares', money(12000), '30/09/2026', 'NZ shares', 'NZD'],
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
  return { 'Index data': table(cols), 'Fund growth': table(funds), Picker: picker, Holdings: holdings, Returns: returns, Gaps: gapsTab };
}
