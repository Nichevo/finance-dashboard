/**
 * FAKE spreadsheet for development, tests and screenshots.
 *
 * It has the same shape as a real household sheet (a monthly plan tab with a
 * header row lower down, repeated headers, year rows, a bank tab) plus an
 * AppConfig tab that maps it. Every number comes from a fixed seed. Never
 * paste real figures or real column names into this folder.
 */
import type { Grid } from '../data/source';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Formats like a spreadsheet would: "$1,234" and "-$228". */
export function money(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? '-' : ''}$${Math.abs(r).toLocaleString('en-US')}`;
}

/** Plan tab columns, in order. "Insurance" and "Total Investments" appear twice on purpose. */
const HEADERS = [
  'Month', 'Salary', 'Bonus', 'Rent In', 'Rent Tax', 'Housing', 'Principal', 'Housing Share',
  'Utilities', 'Power', 'Water', 'Internet', 'Car', 'Fuel', 'Insurance',
  'Food', 'Groceries', 'Groceries Share', 'Lunches', 'Fun', 'Streaming', 'Hobbies',
  'Life', 'Medical', 'Travel', 'Insurance', 'One-off', 'Comment',
  'Total Income', 'Total Investments', 'Total Expenses',
  'Needs - Continuous', 'Needs - Oneoff', 'Wants - Continuous', 'Wants - Oneoff', 'Wants - Premium', 'Wants',
  'Total Investments', 'Fund A', 'Fund B', 'Retirement Fund', 'Home Loan', 'Growth', 'Addition',
];

const ONE_OFFS = ['New laptop', 'Dentist', 'Holiday flights', 'Washing machine', 'Car service'];

export interface SampleOptions {
  firstYear?: number;
  lastYear?: number;
  /** Last month with bank data, "YYYY-MM". Later months are forecast. */
  lastActual?: string;
}

export function sampleSheet(opts: SampleOptions = {}): Record<string, Grid> {
  const { firstYear = 2023, lastYear = 2027, lastActual = '2026-09' } = opts;
  const rand = seeded(7);
  const [ay, am] = lastActual.split('-').map(Number);
  const H = HEADERS.length;
  const col = (name: string, occ = 1) => {
    let seen = 0;
    return HEADERS.findIndex((h) => h === name && ++seen === occ);
  };

  const plan: Grid = [
    ['Sample household plan (made-up numbers)'],
    [''],
    [...HEADERS],
  ];
  const yearTotals = new Map<number, number[]>();
  const yearEnd = new Map<number, number[]>();
  let fundA = 40000, fundB = 15000, retire = 60000, loan = -250000;
  const flowCols = HEADERS.map((_, i) => i).filter((i) => i > 0 && i < col('Total Investments', 2) && i !== col('Comment'));
  const balanceCols = [col('Fund A'), col('Fund B'), col('Retirement Fund'), col('Home Loan')];
  const flowExtra = [col('Total Investments', 2), col('Growth'), col('Addition')];

  for (let y = firstYear; y <= lastYear; y++) {
    for (let m = 1; m <= 12; m++) {
      const t = (y - firstYear) * 12 + m;
      const v = new Array<number>(H).fill(0);
      const set = (name: string, x: number, occ = 1) => (v[col(name, occ)] = Math.round(x));
      const salary = 6200 * (1 + 0.003 * t);
      set('Salary', salary);
      set('Bonus', m === 6 ? 4000 + rand() * 2000 : m % 3 === 0 ? 300 + rand() * 200 : 0);
      set('Rent In', 1400);
      set('Rent Tax', 280 + rand() * 40);
      const principal = 900 + t * 4;
      const share = 600;
      set('Principal', principal);
      set('Housing Share', share);
      set('Housing', 1700 + principal + share);
      set('Power', 140 + 60 * Math.cos(((m - 7) / 12) * 2 * Math.PI) + rand() * 20);
      set('Water', 70 + rand() * 15);
      set('Internet', 95);
      set('Utilities', v[col('Power')] + v[col('Water')] + v[col('Internet')]);
      set('Fuel', 160 + rand() * 60);
      set('Insurance', 85);
      set('Car', v[col('Fuel')] + v[col('Insurance')] + (m === 4 ? 650 : 0));
      set('Groceries', 900 + rand() * 180);
      set('Groceries Share', 250);
      set('Lunches', 180 + rand() * 90);
      set('Food', v[col('Groceries')] + v[col('Lunches')]);
      set('Streaming', 45);
      set('Hobbies', 120 + rand() * 200);
      set('Fun', v[col('Streaming')] + v[col('Hobbies')]);
      set('Medical', 40 + rand() * 120);
      set('Travel', m === 1 || m === 7 ? 1200 + rand() * 800 : 0);
      set('Insurance', 110, 2);
      set('Life', v[col('Medical')] + v[col('Travel')] + v[col('Insurance', 2)] + 60 + rand() * 80);
      const oneoff = rand() < 0.25 ? 300 + rand() * 1800 : 0;
      set('One-off', oneoff);
      set('Total Income', salary + v[col('Bonus')] + 1400 - v[col('Rent Tax')] + 40);
      const housingCat = v[col('Housing')] - principal - share;
      const foodCat = v[col('Food')] - 250;
      const named = housingCat + v[col('Utilities')] + v[col('Car')] + foodCat + v[col('Fun')] + v[col('Life')];
      const expenses = named + oneoff + 35;
      set('Total Expenses', expenses);
      const dayToDay = expenses - oneoff;
      set('Needs - Continuous', dayToDay * 0.58);
      set('Wants - Continuous', dayToDay * 0.34);
      set('Wants - Premium', dayToDay * 0.08);
      set('Needs - Oneoff', oneoff * 0.4);
      set('Wants - Oneoff', oneoff * 0.6);
      set('Wants', v[col('Wants - Continuous')] + v[col('Wants - Premium')] + v[col('Wants - Oneoff')]);
      const left = 350 + rand() * 300;
      const investNet = v[col('Total Income')] - expenses - principal - left;
      set('Total Investments', investNet);
      set('Total Investments', investNet + principal, 2);
      const growth = (fundA + fundB) * (0.004 + (rand() - 0.5) * 0.03) + retire * 0.004;
      const retireAdd = 450;
      fundA += investNet * 0.6 + growth * 0.4;
      fundB += investNet * 0.4 + growth * 0.25;
      retire += retireAdd + growth * 0.35;
      loan += principal;
      set('Growth', growth);
      set('Addition', investNet + retireAdd);
      set('Fund A', fundA);
      set('Fund B', fundB);
      set('Retirement Fund', retire);
      set('Home Loan', loan);

      const row = v.map((x) => money(x));
      row[0] = `${MON[m - 1]}/${y}`;
      row[col('Comment')] = oneoff ? ONE_OFFS[Math.floor(rand() * ONE_OFFS.length)] : '';
      plan.push(row);

      const tot = yearTotals.get(y) ?? new Array<number>(H).fill(0);
      for (const i of [...flowCols, ...flowExtra]) tot[i] += v[i];
      yearTotals.set(y, tot);
      yearEnd.set(y, v);
    }
  }
  plan.push([''], ['Year:']);
  for (let y = firstYear; y <= lastYear; y++) {
    const tot = yearTotals.get(y)!;
    const end = yearEnd.get(y)!;
    const row = tot.map((x) => money(x));
    for (const i of balanceCols) row[i] = money(end[i]);
    row[0] = String(y);
    row[col('Comment')] = '';
    plan.push(row);
  }
  plan.push([''], ['Goals/Budget:'], ['Day-to-day', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '$4,800']);

  // Bank tab: two tables side by side, each with its own Month column.
  const bank: Grid = [['Date', 'Description', 'Amount', 'Category', 'Month', '', 'Payee', 'Amount', 'Category', 'Month']];
  for (let i = 0; i < 40; i++) {
    const back = Math.floor(rand() * 18);
    let y = ay, m = am - back;
    while (m < 1) { m += 12; y--; }
    const d = String(1 + Math.floor(rand() * 27)).padStart(2, '0');
    const month = `01/${String(m).padStart(2, '0')}/${y}`;
    bank.push([`${d}/${String(m).padStart(2, '0')}/${y}`, `Shop ${1 + (i % 6)}`, money(-(10 + rand() * 120)), 'Groceries', month, '', '', '', '', '']);
  }
  bank.push(['', '', '', '', '', '', 'Utility Co', money(-180), 'Power', `01/${String(am).padStart(2, '0')}/${ay}`]);

  return { Plan: plan, Bank: bank, AppConfig: sampleConfig() };
}

/** The AppConfig tab for the sample sheet. A real sheet has its own copy. */
export function sampleConfig(): Grid {
  const f = (key: string, label: string, header: string, occ = '', parent = '', group = '') =>
    ['field', key, label, 'Plan', header, occ, parent, group, '', '', ''];
  return [
    ['Type', 'Key', 'Label', 'Tab', 'Header', 'Occurrence', 'Parent', 'Group', 'Formula', 'Value', 'Notes'],
    ['setting', 'header_row:Plan', '', '', '', '', '', '', '', '3', 'Headers are on row 3'],
    ['setting', 'years_marker', '', '', '', '', '', '', '', 'Year:', ''],
    ['setting', 'goals_marker', '', '', '', '', '', '', '', 'Goals/Budget:', ''],
    ['setting', 'actual_month_fields', '', '', '', '', '', '', '', 'bank_month_card, bank_month_account', ''],
    ['setting', 'day_to_day', '', '', '', '', '', '', '', 'needs_cont + wants_cont + wants_premium', ''],
    ['setting', 'currency', '', '', '', '', '', '', '', 'USD', ''],
    f('month', 'Month', 'Month'),
    f('salary', 'Salary', 'Salary'),
    f('bonus', 'Bonus', 'Bonus'),
    f('rent_in', 'Rent', 'Rent In'),
    f('rent_tax', 'Rent tax', 'Rent Tax'),
    f('housing', 'Housing', 'Housing'),
    f('principal', 'Principal', 'Principal'),
    f('housing_share', 'Housing share', 'Housing Share'),
    f('utilities', 'Utilities', 'Utilities'),
    f('power', 'Power', 'Power', '', 'utilities', 'nc'),
    f('water', 'Water', 'Water', '', 'utilities', 'nc'),
    f('internet', 'Internet', 'Internet', '', 'utilities', 'nc'),
    f('car', 'Car', 'Car'),
    f('fuel', 'Fuel', 'Fuel', '', 'car', 'nc'),
    f('car_insurance', 'Car insurance', 'Insurance', '1', 'car', 'nc'),
    f('food', 'Food', 'Food'),
    f('groceries', 'Groceries', 'Groceries', '', 'food', 'nc'),
    f('groceries_share', 'Groceries share', 'Groceries Share'),
    f('lunches', 'Lunches', 'Lunches', '', 'food', 'wc'),
    f('fun', 'Fun', 'Fun'),
    f('streaming', 'Streaming', 'Streaming', '', 'fun', 'wc'),
    f('hobbies', 'Hobbies', 'Hobbies', '', 'fun', 'wc'),
    f('life', 'Life', 'Life'),
    f('medical', 'Medical', 'Medical', '', 'life', 'nc'),
    f('travel', 'Travel', 'Travel', '', 'life', 'wo'),
    f('life_insurance', 'Life insurance', 'Insurance', '2', 'life', 'nc'),
    f('oneoff', 'One-off costs', 'One-off'),
    f('oneoff_comment', 'One-off note', 'Comment'),
    f('income_total', 'Income', 'Total Income'),
    f('invest_net', 'Investing', 'Total Investments', '1'),
    f('expenses_total', 'Spending', 'Total Expenses'),
    f('needs_cont', 'Needs, continuous', 'Needs - Continuous'),
    f('needs_oneoff', 'Needs, one-off', 'Needs - Oneoff'),
    f('wants_cont', 'Wants, continuous', 'Wants - Continuous'),
    f('wants_oneoff', 'Wants, one-off', 'Wants - Oneoff'),
    f('wants_premium', 'Wants, premium', 'Wants - Premium'),
    f('wants_total', 'Wants', 'Wants'),
    f('invest_total', 'Invested incl. principal', 'Total Investments', '2'),
    f('fund_a', 'Fund A', 'Fund A'),
    f('fund_b', 'Fund B', 'Fund B'),
    f('retirement', 'Retirement fund', 'Retirement Fund'),
    f('home_loan', 'Home loan', 'Home Loan'),
    f('invest_growth', 'Investment growth', 'Growth'),
    f('invest_addition', 'Money added', 'Addition'),
    ['field', 'bank_month_card', 'Card month', 'Bank', 'Month', '1', '', '', '', '', ''],
    ['field', 'bank_month_account', 'Account month', 'Bank', 'Month', '2', '', '', '', '', ''],
    ['source', 'salary', 'Salary', '', '', '', '', '', 'salary', '', ''],
    ['source', 'bonus', 'Bonus', '', '', '', '', '', 'bonus', '', ''],
    ['source', 'rental', 'Rental income', '', '', '', '', '', 'rent_in - rent_tax', '', ''],
    ['category', 'housing', 'Housing', '', '', '', '', 'need', 'housing - principal - housing_share', '', ''],
    ['category', 'food', 'Groceries and lunches', '', '', '', '', 'mixed', 'food - groceries_share', '', ''],
    ['category', 'utilities', 'Utilities', '', '', '', '', 'need', 'utilities', '', ''],
    ['category', 'car', 'Car', '', '', '', '', 'need', 'car', '', ''],
    ['category', 'fun', 'Entertainment', '', '', '', '', 'want', 'fun', '', ''],
    ['category', 'life', 'Life', '', '', '', '', 'mixed', 'life', '', ''],
    ['category', 'oneoff', 'One-off costs', '', '', '', '', 'want', 'oneoff', 'capped', ''],
    ['bucket', 'nc', 'Needs, continuous', '', '', '', '', 'nc', 'needs_cont', '', ''],
    ['bucket', 'no', 'Needs, one-off', '', '', '', '', 'no', 'needs_oneoff', '', ''],
    ['bucket', 'wc', 'Wants, continuous', '', '', '', '', 'wc', 'wants_cont', '', ''],
    ['bucket', 'wo', 'Wants, one-off', '', '', '', '', 'wo', 'wants_oneoff', '', ''],
    ['bucket', 'wp', 'Wants, premium', '', '', '', '', 'wp', 'wants_premium', '', ''],
    ['balance', 'fund_a', 'Fund A', '', '', '', '', '', '', '', ''],
    ['balance', 'fund_b', 'Fund B', '', '', '', '', '', '', '', ''],
    ['balance', 'retirement', 'Retirement fund', '', '', '', '', 'locked', '', '', ''],
    ['balance', 'home_loan', 'Home loan', '', '', '', '', 'debt', '', '', ''],
  ];
}
