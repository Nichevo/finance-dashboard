/**
 * FAKE spreadsheet for development, tests and screenshots.
 *
 * It has the same shape as a real household sheet (a monthly plan tab with a
 * header row lower down, repeated headers, year rows, a bank tab) plus an
 * AppConfig tab that maps it. Every number comes from a fixed seed. Never
 * paste real figures or real column names into this folder.
 */
import type { Grid } from '../data/source';
import { BUILT_IN_FEES } from '../model/platforms';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const monthIndexOf = (y: number, m: number) => y * 12 + m - 1;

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
  'Fund A In', 'Fund B In', 'Retirement In', 'Gross Pay',
];

const ONE_OFFS = ['New laptop', 'Dentist', 'Holiday flights', 'Washing machine', 'Car service'];

export interface SampleOptions {
  firstYear?: number;
  lastYear?: number;
  /** Last month with bank data, "YYYY-MM". Later months are forecast. */
  lastActual?: string;
}

/**
 * FAKE yearly retirement plan, built with the same rule as the real one: full
 * pay until 55, 30% part-time until 60, a pension from 67, one inheritance,
 * a 6% return and two years of spending held at 3% from 58.
 */
export function retirementPlan(): Grid {
  const head = ['Age', 'Year', 'Income after tax', 'Pension', 'Investments', 'Added', 'Inheritance', 'Expenses', 'Left over', 'Food', 'Travel', 'Misc', 'Fun money', 'Food', 'Travel', 'Model total'];
  const rows: Grid = [head];
  let balance = 250000, full = 100000;
  for (let age = 40; age <= 80; age++) {
    const year = 2026 + (age - 40);
    if (age > 40) full *= 1.01;
    const income = age < 55 ? full : age < 60 ? full * 0.3 : 0;
    const pension = age >= 67 ? 20000 : 0;
    const expenses = 50000 * 1.005 ** (age - 40);
    const inheritance = age === 62 ? 100000 : 0;
    const added = age < 55 ? 20000 : 0;
    const left = income + pension + inheritance - expenses - added;
    // Parts of the spending model, and its cheaper option for food and travel.
    const parts = [0.2, 0.2, 0.08, 0.1].map((f) => money(expenses * f));
    rows.push([String(age), String(year), money(income), pension ? money(pension) : '', money(balance), added ? money(added) : '', inheritance ? money(inheritance) : '', money(expenses), money(left), ...parts, money(expenses * 0.15), money(expenses * 0.12), money(expenses * 0.85)]);
    const held = age + 2 >= 60 ? Math.min(balance, 2 * expenses) : 0;
    balance = (balance - held) * 1.06 + held * 1.03 + added + left;
  }
  return rows;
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
      // Two people from Mar of the last year: food steps up.
      set('Groceries', 900 + rand() * 180 + (y === lastYear && m >= 3 ? 320 : 0));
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
      // Payroll retirement contributions aren't counted as money added, so
      // they show up inside growth (as in many real sheets).
      set('Growth', growth + retireAdd);
      set('Addition', investNet);
      set('Fund A In', investNet * 0.6);
      set('Fund B In', investNet * 0.4);
      set('Retirement In', 0);
      set('Gross Pay', salary * 1.4);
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
  // Goal rows: a yearly target for some columns, blank for the rest, then the
  // sheet's own "vs goals" block (which the app ignores).
  plan.push([''], ['Goals/Budget:']);
  const GOALS: [string, number, number?][] = [
    ['Total Income', 98000], ['Total Expenses', 52000], ['Total Investments', 24000],
    ['Housing', 44000], ['Principal', 16000], ['Housing Share', 7200],
    ['Utilities', 3600], ['Car', 3400], ['Food', 13000], ['Fun', 2600], ['Life', 6500],
  ];
  for (const [y, scale] of [[lastYear - 2, 0.96], [lastYear - 1, 1]] as const) {
    const row = new Array<string>(H).fill('');
    row[0] = String(y);
    for (const [name, v, occ] of GOALS) row[col(name, occ)] = money(v * scale);
    plan.push(row);
  }
  plan.push([''], ['Actual vs Goals/Budget:'], [String(lastYear - 1), '-$120']);

  // Spending against what the investments could pay: a monthly track (spending
  // and income shown negative, as the real tab does) and a small grid.
  const track: Grid = [['', 'Adjustment', 'Spending', 'Investment income', '3-month average', '12-month average']];
  const spends: number[] = [];
  for (let i = 0; i < plan.length; i++) {
    const r = plan[i];
    const p = /^([A-Z][a-z]{2})\/(\d{4})$/.exec(r[0] ?? '');
    if (!p || monthIndexOf(Number(p[2]), MON.indexOf(p[1]) + 1) > monthIndexOf(ay, am)) continue;
    const spend = Number(r[col('Total Expenses')].replace(/[$,]/g, ''));
    const invested = Number(r[col('Fund A')].replace(/[$,]/g, '')) + Number(r[col('Fund B')].replace(/[$,]/g, ''));
    spends.push(spend);
    const n = spends.length;
    const avg3 = spends.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, n);
    const avg12 = n >= 12 ? spends.slice(-12).reduce((a, b) => a + b, 0) / 12 : NaN;
    track.push([r[0], '', money(-spend), money(-(invested * 0.04) / 12), money(-avg3), Number.isFinite(avg12) ? money(-avg12) : '']);
  }
  const grid: Grid = [['', 'Target', '45', '50', '55', '60']];
  for (let m = 0; m < 12; m++) grid.push([MON[m], '-4800', '-$700', '-$1,600', '-$2,900', '-$4,700']);
  const spendTab: Grid = track.map((r, i) => [...r, '', ...(grid[i] ?? [])]);
  for (let i = track.length; i < grid.length; i++) spendTab.push(['', '', '', '', '', '', '', ...grid[i]]);

  // Bank tab: a card table and an account table side by side, each with its
  // own Month column. Card spending is positive; account spending is negative.
  // Merchants and places are made up.
  const bank: Grid = [['Date', 'Description', 'Amount', 'Category', 'Month', '', 'Tran Type', 'Payee', 'Memo', 'Amount', 'Category', 'Month']];
  const CARD: [string, string, number][] = [
    ['FRESHMART 0412 RIVERTON', 'Groceries', 95],
    ['FRESH MART LAKESIDE', 'Groceries', 70],
    ['GREENGROCER CO RIVERTON', 'Groceries', 35],
    ['CORNER CAFE RIVERTON', 'Lunches', 18],
    ['NOODLE BARLAKESIDE', 'Lunches', 22],
    ['STREAMFLIX.COM 12.99 US DOLLAR at a Conversion Rate of 0.6012 incl fee', 'Streaming', 22],
    ['FUELSTOP 88 LAKESIDE', 'Fuel', 75],
    ['PAYPAL *CRAFTSUPPLY', 'Hobbies', 60],
  ];
  const mm = (n: number) => String(n).padStart(2, '0');
  const firstBank = monthIndexOf(ay - 1, 1);
  const lastBank = monthIndexOf(ay, am);
  const rows: string[][] = [];
  for (let i = firstBank; i <= lastBank; i++) {
    const y = Math.floor(i / 12), m = (i % 12) + 1;
    const month = `01/${mm(m)}/${y}`;
    const grow = y === ay ? 1.08 : 1;
    for (const [desc, cat, base] of CARD) {
      const times = cat === 'Groceries' ? 3 : cat === 'Lunches' ? 2 : 1;
      for (let k = 0; k < times; k++) {
        const d = mm(1 + Math.floor(rand() * 27));
        const noise = 0.7 + rand() * 0.6;
        // Streaming is a subscription: the same price every month (it went up this year).
        rows.push([`${d}/${mm(m)}/${y}`, desc, money(base * grow * (cat === 'Streaming' ? 1 : noise)), cat, month, '']);
      }
    }
    rows[rows.length - 1].push('BILLPAY', 'City Power', 'Bill payment to CITY POWER 12-3456-0012345-00', money(-(120 + rand() * 60)), 'Power', month);
    rows[rows.length - 2].push('A/P', 'A Friend', 'Dinner', money(-40), 'Lunches', month);
  }
  rows.push(['03/' + mm(am) + '/' + ay, 'FRESHMART REFUND', money(-15), 'Groceries', `01/${mm(am)}/${ay}`, '']);
  for (const r of rows) bank.push(r.length === 6 ? [...r, '', '', '', '', '', ''] : r);

  return { Plan: plan, Bank: bank, 'Retirement plan': retirementPlan(), 'Spend track': spendTab, Reference: referenceTab(), Watchlist: [['Company', 'Ticker', 'Note', 'Follow'], ['Robot maker H', 'RBTH', 'Thinking of buying', ''], ['Chipmaker A', 'CHPA', 'Also in my funds', 'no'], ['Sample Health', 'SMH.NZ', 'Held at the broker', '']], 'Company notes': companyNotesTab(), 'Company figures': companyFiguresTab(), 'Platform fees': platformFeesTab(), 'Yearly returns': yearlyReturnsTab(), Purchases: purchasesTab(), Tax: taxTab(), AppConfig: sampleConfig() };
}

/** FAKE notes on a made-up company, as Claude or a local model would write them from its annual report. */
/** Made-up yearly returns for the Years tab's own series (the last year marked * is so far). */
export function yearlyReturnsTab(): Grid {
  const y = new Date().getFullYear();
  const cash = [3.1, 3.0, 2.6, 1.0, 0.6, 3.2, 5.8, 5.6, 3.9, 3.0];
  const fund = [8.2, 14.5, -3.1, 17.0, 9.4, 12.2, -9.8, 11.0, 13.5, 7.1];
  return [['Year', 'NZ cash', 'Sample fund'], ...cash.map((c, i) => [`${y - 9 + i}${i === 9 ? '*' : ''}`, String(c), String(fund[i])])];
}

export function companyNotesTab(): Grid {
  const src = 'https://example.com/annual-report-2025.pdf';
  return [
    ['Company', 'Ticker', 'Date', 'Kind', 'Headline', 'Detail', 'Source', 'Period', 'Written by'],
    ['Robot maker H', 'RBTH', '2025-08-27', 'Summary', 'Growth came back after a flat year', 'Orders for warehouse robots picked up in the second half; a new service plan now brings in a fifth of revenue.', src, 'FY2025', 'Claude'],
    ['Robot maker H', 'RBTH', '2025-08-27', 'Change', 'More of its revenue repeats every year', 'Service revenue rose from 12% to 20% of the total.', src, 'FY2025', 'Claude'],
    ['Robot maker H', 'RBTH', '2025-08-27', 'Change', 'Took on debt to build a second factory', 'Borrowing rose from nothing to about a third of equity.', src, 'FY2025', 'Claude'],
    ['Robot maker H', 'RBTH', '2025-08-27', 'Outlook', 'Expects revenue growth of 10–15% next year', 'Guidance given with the results; assumes the second factory opens on time.', src, 'FY2025', 'Claude'],
    ['Robot maker H', 'RBTH', '2025-08-27', 'Risk', 'Two customers are 40% of sales', 'Up from 30% the year before.', src, 'FY2025', 'Claude'],
    ['Robot maker H', 'RBTH', '2025-09-10', 'View', 'Analysts see the service plan as the main reason to own it', 'A summary of public commentary after the results; views differ on the debt.', 'https://example.com/analysis', 'FY2025', 'Claude'],
    ['Robot maker H', 'RBTH', '2025-03-03', 'Event', 'New chief executive started', 'Came from a logistics software company.', 'https://example.com/ceo', '', 'Me'],
    ['Robot maker H', 'RBTH', '2024-08-29', 'Summary', 'A flat year', 'Customers delayed orders while interest rates were high.', src, 'FY2024', 'Claude'],
  ];
}

/** FAKE figures from annual reports: staff numbers and revenue by market, for the sample company. */
export function companyFiguresTab(): Grid {
  const src = 'https://example.com/annual-report-2025.pdf';
  const rows: Grid = [['Company', 'Ticker', 'Period', 'Metric', 'Group', 'Value', 'Unit', 'Source', 'Written by']];
  const staff: [string, number][] = [['FY2022', 1850], ['FY2023', 2010], ['FY2024', 1980], ['FY2025', 2240]];
  for (const [p, v] of staff) rows.push(['Robot maker H', 'RBTH', p, 'Employees', '', String(v), 'people', src, 'Claude']);
  const markets: [string, [string, number][]][] = [
    ['FY2024', [['North America', 410], ['Europe', 260], ['Asia Pacific', 150], ['Other', 40]]],
    ['FY2025', [['North America', 470], ['Europe', 270], ['Asia Pacific', 210], ['Other', 45]]],
  ];
  for (const [p, parts] of markets) for (const [g, v] of parts) rows.push(['Robot maker H', 'RBTH', p, 'Revenue by market', g, String(v), 'USD m', src, 'Claude']);
  rows.push(['Robot maker H', 'RBTH', 'FY2025', 'Revenue by segment', 'Robots', '760', 'USD m', src, 'Claude']);
  rows.push(['Robot maker H', 'RBTH', 'FY2025', 'Revenue by segment', 'Service plans', '235', 'USD m', src, 'Claude']);
  rows.push(['Robot maker H', 'RBTH', 'FY2025', 'Order backlog', '', '1300', 'USD m', src, 'Claude']);
  rows.push(['Sample Health', 'SMH.NZ', 'FY2025', 'Imputation', '', '100', '%', src, 'Claude']);
  return rows;
}

/** FAKE list of things owned, with purchase dates and expected life. */
export function purchasesTab(): Grid {
  return [
    ['Bought and replaced', '', '', '', '', '', '', ''],
    ['Room', 'Item', 'Brand', 'Purchase Date', 'End Date', 'Expected Life', 'Status', 'Market Price', 'Paid (NZD)', 'Replacement Cost (NZD)'],
    ['Laundry', 'Dryer', 'Brand A', '01/Mar/2012', '20/May/2020', '10', 'Died and replaced', '', '$700', ''],
    ['Laundry', 'Dryer', 'Brand B', '20/May/2020', '', '10', '', '$1,200', '$1,000', ''],
    ['Kitchen', 'Fridge', 'Brand C', '01/Jun/2015', '', '12', '', '$2,100', '$1,800', '$2,300'],
    ['Kitchen', 'Dishwasher', 'Brand D', '15/Aug/2017', '', '10', '', '$1,100', '$950', ''],
    ['Living room', 'TV', 'Brand E', '01/Nov/2013', '', '10', 'Moved to spare room', '', '$1,500', ''],
    ['Bedroom', 'Bed', 'Brand F', '30/Apr/2022', '', '15', '', '$1,800', '$1,600', ''],
    ['Office', 'Laptop', 'Brand G', '10/Jan/2021', '', '5', '', '$2,400', '$2,200', ''],
    // Nobody remembers when this one was bought.
    ['Garage', 'Ladder', 'Brand H', '', '', '20', '', '', '$129', ''],
  ];
}

/** FAKE tax tab in IRD's layout: one row per payer or statement per tax year. */
export function taxTab(): Grid {
  const head = ['Tax Year', 'Income type', 'Payer', 'Date', 'Gross income', 'Tax deducted', 'Tax credits', 'Expenses', 'Document', 'Notes'];
  const row = (year: number, type: string, payer: string, date: string, gross?: number, deducted?: number, credits?: number, expenses?: number, doc = '') =>
    [String(year), type, payer, date, ...[gross, deducted, credits, expenses].map((v) => (v == null ? '' : money(v))), doc, ''];
  const year = (y: number, f: number) => [
    row(y, 'Employment', 'Employer', '', 98000 * f, 22600 * f, undefined, undefined, 'summary of earnings'),
    row(y, 'Interest', 'Bank A', '', 420 * f, 139 * f, undefined, undefined, 'statement'),
    row(y, 'Dividends', 'Company X', `05/Jul/${y - 1}`, 310 * f, 9 * f, 87 * f, undefined, 'advice'),
    row(y, 'Dividends', 'Company X', `12/Dec/${y - 1}`, 280 * f, 8 * f, 78 * f),
    row(y, 'Overseas income', 'Company Y', `20/Sep/${y - 1}`, 95 * f, undefined, 14 * f),
    row(y, 'PIE', 'Fund A', '', 1900 * f, 530 * f),
    row(y, 'Rental', 'Flat', '', 18000 * f, undefined, undefined, 14500 * f),
    row(y, 'Donations', 'Charity', `10/Mar/${y}`, 150),
  ];
  return [
    head,
    ...year(2025, 0.95),
    row(2025, 'Filed result', 'IRD', '', -310),
    ...year(2026, 1),
    row(2026, 'Filed result', 'IRD', '', 120),
    // This tax year so far: the July dividend is in; the December one has a row but no figures yet.
    row(2027, 'Dividends', 'Company X', '04/Jul/2026', 330, 10, 92),
    row(2027, 'Dividends', 'Company X', ''),
    row(2027, 'Interest', 'Bank B', '', 60, 20),
  ];
}

/**
 * Platform fees tab: the public built-in fee rows, with Match pointing the sample's
 * made-up platform names at two of them and the plan in use ticked.
 */
export function platformFeesTab(): Grid {
  const head = BUILT_IN_FEES[0];
  const mi = head.indexOf('Match'), yi = head.indexOf('Yours');
  return BUILT_IN_FEES.map((r, i) => {
    if (i === 0) return [...r];
    const row = [...r];
    if (row[0] === 'InvestNow') row[mi] = 'Platform A';
    if (row[0] === 'Sharesies') row[mi] = 'Broker';
    if (row[1].startsWith('$7')) row[yi] = 'yes';
    return row;
  });
}

/** FAKE reference figures (made-up values in the real tab's shape). */
export function referenceTab(): Grid {
  return [
    ['Key', 'Figure', 'Value', 'As at', 'Source', 'Group'],
    ['pension_age_law', 'Pension age (law)', '65', '2026', 'Made up', 'Retirement'],
    ['pension_age_plan', 'Pension age you plan with', '67', '2026', 'Your assumption', 'Retirement'],
    ['nzs_age', 'Pension age (law)', '65', '2026', 'Made up', 'Pension'],
    ['nzs_single_alone', 'Pension, single living alone (a year, after tax)', '28000', 'Apr 2026', 'Made up', 'Pension'],
    ['nzs_single_sharing', 'Pension, single sharing (a year, after tax)', '26000', 'Apr 2026', 'Made up', 'Pension'],
    ['nzs_couple', 'Pension, couple both qualify (a year, after tax, together)', '43000', 'Apr 2026', 'Made up', 'Pension'],
    ['nzs_couple_each', 'Pension, couple, each (a year, after tax)', '21500', 'Apr 2026', 'Made up', 'Pension'],
    ['nzs_residency', 'Pension residency rule', '10 years since age 20, rising to 20 years by 2042', '2026', 'Made up', 'Pension'],
    ['ks_payroll_rate', 'Payroll retirement contributions (share of gross)', '5%', '2026', 'Made up', 'Retirement fund'],
    ['cpi_latest', 'Inflation, latest year', '3%', '2026', 'Made up', 'Inflation'],
    ['cpi_2005', 'Inflation, 2005', '2.9%', '2005', 'Made up', 'Inflation'],
    ['cpi_2006', 'Inflation, 2006', '2.4%', '2006', 'Made up', 'Inflation'],
    ['cpi_2007', 'Inflation, 2007', '3.1%', '2007', 'Made up', 'Inflation'],
    ['cpi_2008', 'Inflation, 2008', '3.6%', '2008', 'Made up', 'Inflation'],
    ['cpi_2009', 'Inflation, 2009', '1.8%', '2009', 'Made up', 'Inflation'],
    ['cpi_2010', 'Inflation, 2010', '3.9%', '2010', 'Made up', 'Inflation'],
    ['cpi_2011', 'Inflation, 2011', '2.0%', '2011', 'Made up', 'Inflation'],
    ['cpi_2012', 'Inflation, 2012', '1.1%', '2012', 'Made up', 'Inflation'],
    ['cpi_2013', 'Inflation, 2013', '1.4%', '2013', 'Made up', 'Inflation'],
    ['cpi_2014', 'Inflation, 2014', '0.9%', '2014', 'Made up', 'Inflation'],
    ['cpi_2015', 'Inflation, 2015', '0.4%', '2015', 'Made up', 'Inflation'],
    ['cpi_2016', 'Inflation, 2016', '1.2%', '2016', 'Made up', 'Inflation'],
    ['cpi_2017', 'Inflation, 2017', '1.7%', '2017', 'Made up', 'Inflation'],
    ['cpi_2018', 'Inflation, 2018', '1.9%', '2018', 'Made up', 'Inflation'],
    ['cpi_2019', 'Inflation, 2019', '1.8%', '2019', 'Made up', 'Inflation'],
    ['cpi_2020', 'Inflation, 2020', '1.5%', '2020', 'Made up', 'Inflation'],
    ['cpi_2021', 'Inflation, 2021', '5.4%', '2021', 'Made up', 'Inflation'],
    ['cpi_2022', 'Inflation, 2022', '6.9%', '2022', 'Made up', 'Inflation'],
    ['cpi_2023', 'Inflation, 2023', '4.5%', '2023', 'Made up', 'Inflation'],
    ['cpi_2024', 'Inflation, 2024', '2.5%', '2024', 'Made up', 'Inflation'],
    ['cpi_2025', 'Inflation, 2025', '2.8%', '2025', 'Made up', 'Inflation'],
    ['plan_return', "The plan's return", '6%', '2026', 'Plan setting', 'Assumptions'],
    ['cost_stress', 'Cost stress: spending rises faster by', '1.5%', '2026', 'Assumption', 'Assumptions'],
    ['severe_fall', 'Severe market fall in one year', '-40%', '2026', 'Assumption', 'Assumptions'],
    ['visa_fee', 'Visa fee', '1500', '2026', 'Made up', 'Partner'],
  ];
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
    f('gross_pay', 'Pay before tax', 'Gross Pay'),
    f('fund_a_in', 'Fund A added', 'Fund A In'),
    f('fund_b_in', 'Fund B added', 'Fund B In'),
    f('retirement_in', 'Retirement fund added', 'Retirement In'),
    ['field', 'bank_month_card', 'Card month', 'Bank', 'Month', '1', '', '', '', '', ''],
    ['field', 'card_desc', 'Card description', 'Bank', 'Description', '', '', '', '', '', ''],
    ['field', 'card_amount', 'Card amount', 'Bank', 'Amount', '1', '', '', '', '', ''],
    ['field', 'card_category', 'Card category', 'Bank', 'Category', '1', '', '', '', '', ''],
    ['field', 'bank_month_account', 'Account month', 'Bank', 'Month', '2', '', '', '', '', ''],
    ['field', 'acct_type', 'Account type', 'Bank', 'Tran Type', '', '', '', '', '', ''],
    ['field', 'acct_payee', 'Account payee', 'Bank', 'Payee', '', '', '', '', '', ''],
    ['field', 'acct_memo', 'Account memo', 'Bank', 'Memo', '', '', '', '', '', ''],
    ['field', 'acct_amount', 'Account amount', 'Bank', 'Amount', '2', '', '', '', '', ''],
    ['field', 'acct_category', 'Account category', 'Bank', 'Category', '2', '', '', '', '', ''],
    ['banktable', 'card', 'Card', '', '', '', '', 'card', 'month=bank_month_card; amount=card_amount; category=card_category; text=card_desc', 'positive', ''],
    ['banktable', 'account', 'Account', '', '', '', '', 'account', 'month=bank_month_account; amount=acct_amount; category=acct_category; type=acct_type; payee=acct_payee; memo=acct_memo', 'negative', ''],
    ['bankcat', 'groceries', '', '', '', '', '', '', '', 'Groceries', ''],
    ['bankcat', 'lunches', '', '', '', '', '', '', '', 'Lunches, Takeaways', ''],
    ['bankcat', 'streaming', '', '', '', '', '', '', '', 'Streaming', ''],
    ['bankcat', 'fuel', '', '', '', '', '', '', '', 'Fuel', ''],
    ['bankcat', 'hobbies', '', '', '', '', '', '', '', 'Hobbies', ''],
    ['bankcat', 'power', '', '', '', '', '', '', '', 'Power', ''],
    ['merchant', 'FreshMart', '', '', '', '', '', '', '', 'fresh ?mart', ''],
    ['merchant', 'Streamflix', '', '', '', '', '', '', '', 'streamflix', ''],
    ['task', 'statements', 'Download and paste the bank statements', '', '', '', '', 'monthly', '', '', 'Card and account'],
    ['task', 'balances', 'Update investment totals', '', '', '', '', 'monthly', '', '21', 'Holdings workbook'],
    ['task', 'review', 'Review insurance cover', '', '', '', '', 'yearly', '', 'Mar', ''],
    ['task', 'super', 'Check retirement fund statement', '', '', '', '', 'quarterly', '', '', ''],
    ['setting', 'holdings_spreadsheet_id', '', '', '', '', '', '', '', 'sample-holdings-workbook-0000', ''],
    ['dataset', 'series', '', 'Index data', 'A1:Z200', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'funds', '', 'Fund growth', 'A1:Z200', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'subjects', '', 'Picker', 'A1:E40', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'holdings', '', 'Holdings', 'A1:N80', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'returns12m', '', 'Returns', 'A1:H40', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'gaps', '', 'Gaps', 'A1:F40', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['benchmark', 'idx_world', 'World shares', '', '', '', '', '', '', '', ''],
    ['benchmark', 'idx_all_world', 'All-world shares', '', '', '', '', '', '', '', ''],
    ['benchmark', 'idx_us500', 'US 500', '', '', '', '', '', '', '', ''],
    ['benchmark', 'idx_half_hedged', 'Global shares, half hedged', '', '', '', '', 'yardstick', '', '', ''],
    ['benchmark', 'idx_growth_fund', 'Growth fund', '', '', '', '', 'yardstick', '', '', ''],
    ['setting', 'gap_from', '', '', '', '', '', '', '', 'idx_half_hedged', ''],
    ['setting', 'gap_to', '', '', '', '', '', '', '', 'idx_growth_fund', ''],
    ['gapstep', 'cash', 'Cash slice', '', '', '', '', '', 'idx_mix_no_home - idx_half_hedged', '', ''],
    ['gapstep', 'home', 'Home shares slice instead of global', '', '', '', '', '', 'idx_mix_market - idx_mix_no_home', '', ''],
    ['gapstep', 'index', "The fund's own index vs market indices", '', '', '', '', '', 'idx_mix_funds - idx_mix_market', '', ''],
    ['gapstep', 'other', 'Rebalancing and other', '', '', '', '', '', 'idx_growth_fund - idx_mix_funds', '', ''],
    ['setting', 'home_currency_exposure', '', '', '', '', '', '', '', 'NZD', ''],
    ['setting', 'target_mix', '', '', '', '', '', '', '', 'Global shares=60; US shares=5; NZ shares=15; Cash / term deposit=20', 'Target mix by asset class (%)'],
    ['setting', 'drift_alert', '', '', '', '', '', '', '', '5', 'Points off target before Home flags it'],
    ['setting', 'gaps_adjust_categories', '', '', '', '', '', '', '', 'Health Care, New Zealand (listed)', ''],
    ['dataset', 'snapshots', '', 'Snapshots', 'A1:M40', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'fundupdates', '', 'Fund updates', 'A1:F80', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'topcos', '', 'Top companies', 'A1:H12', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'fundmixes', '', 'Fund mixes', 'A1:P40', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'hedgechoices', '', 'Hedging choices', 'A1:G30', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'hedgeinputs', '', 'Plan', 'A1:D60', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['dataset', 'hedgeplan', '', 'Plan', 'F1:H60', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['benchmark', 'idx_mix_no_home', 'Growth mix, no home shares', '', '', '', '', 'yardstick', '', '', ''],
    ['benchmark', 'idx_mix_market', 'Growth mix on market indices', '', '', '', '', 'yardstick', '', '', ''],
    ['benchmark', 'idx_mix_funds', "Growth mix on the fund's own funds", '', '', '', '', 'yardstick', '', '', ''],
    ['setting', 'idx_check_columns', '', '', '', '', '', '', '', 'World fund 1y return | Its own index 1y | World shares in NZD 1y', ''],
    ['benchmark', 'idx_world_hedged', 'World shares, hedged', '', '', '', '', 'yardstick', '', '', ''],
    ['setting', 'hedge_unhedged', '', '', '', '', '', '', '', 'idx_world', ''],
    ['setting', 'hedge_hedged', '', '', '', '', '', '', '', 'idx_world_hedged', ''],
    ['setting', 'fx_column', '', '', '', '', '', '', '', 'USDNZD', ''],
    ['setting', 'fx_invert', '', '', '', '', '', '', '', 'yes', ''],
    ['setting', 'home_rate_column', '', '', '', '', '', '', '', 'Home cash rate %', ''],
    ['setting', 'foreign_rate_column', '', '', '', '', '', '', '', 'US cash rate %', ''],
    ['dataset', 'plan', '', 'Retirement plan', 'A1:P60', '', '', '', '', '', 'Yearly retirement plan in this sheet'],
    ['setting', 'plan_columns', '', '', '', '', '', '', '', 'age=Age; year=Year; income=Income after tax; pension=Pension; investments=Investments; added=Added; inheritance=Inheritance; expenses=Expenses; leftover=Left over; food=Food; travel=Travel; misc=Misc; fun=Fun money; low_food=Food#2; low_travel=Travel#2; model=Model total', ''],
    ['dataset', 'spend_track', '', 'Spend track', 'A1:F100', '', '', '', '', '', 'Monthly spending and what 4% of investments would pay'],
    ['dataset', 'spend_grid', '', 'Spend track', 'H1:M13', '', '', '', '', '', 'Monthly target and projected 4% income by age'],
    ['target', 'income_total', 'Income', '', '', '', '', 'more', 'income_total', '', ''],
    ['target', 'expenses_total', 'Spending', '', '', '', '', '', 'expenses_total', '', ''],
    ['target', 'invest_net', 'Investing', '', '', '', '', 'more', 'invest_net', '', ''],
    ['target', 'housing', 'Housing', '', '', '', '', '', 'housing - principal - housing_share', '', ''],
    ['target', 'food', 'Food', '', '', '', '', '', 'food', '', ''],
    ['target', 'utilities', 'Utilities', '', '', '', '', '', 'utilities', '', ''],
    ['target', 'car', 'Car', '', '', '', '', '', 'car', '', ''],
    ['target', 'fun', 'Fun', '', '', '', '', '', 'fun', '', ''],
    ['target', 'life', 'Life', '', '', '', '', '', 'life', '', ''],
    ['target', 'travel', 'Travel', '', '', '', '', '', 'travel', '', 'No goal set, so not shown'],
    ['setting', 'whatif_return', '', '', '', '', '', '', '', '0.08', ''],
    ['dataset', 'scenario_inputs', '', 'Scenario inputs', 'A1:D20', '', '', '', '', 'holdings_spreadsheet_id', ''],
    ['setting', 'gross_annual_pay', '', '', '', '', '', '', '', '120000', ''],
    ['setting', 'pension_planning_age', '', '', '', '', '', '', '', '65', ''],
    ['setting', 'hedge_tiles', '', '', '', '', '', '', '', 'fx_share:%, hedged_share:%, hedge_target:%, td_real:%, withdraw_rate:%', ''],
    ['setting', 'merchant_places', '', '', '', '', '', '', '', 'Riverton, Lakeside', ''],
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
    ['csp', 'rent', 'Rent / Mortgage', '', '', '', 'need', 'fixed', 'housing - principal - housing_share', '', 'Conscious spending plan lines'],
    ['csp', 'utilities', 'Utilities', '', '', '', 'need', 'fixed', 'power + water + internet', '', ''],
    ['csp', 'insurance', 'Insurance', '', '', '', 'need', 'fixed', 'car_insurance + life_insurance', '', ''],
    ['csp', 'transport', 'Car / Transportation', '', '', '', 'need', 'fixed', 'fuel', '', ''],
    ['csp', 'groceries', 'Groceries', '', '', '', 'need', 'fixed', 'groceries - groceries_share', '', ''],
    ['csp', 'subscriptions', 'Subscriptions', '', '', '', 'want', 'fixed', 'streaming', '', ''],
    ['csp', 'invest', 'Investing', '', '', '', '', 'invest', 'invest_net', '', ''],
    ['csp', 'vacations', 'Vacations', '', '', '', 'want', 'savings', 'travel', '', ''],
    ['csp', 'house', 'Paying off the house', '', '', '', '', 'savings', 'principal', '', ''],
    ['bucket', 'nc', 'Needs, continuous', '', '', '', '', 'nc', 'needs_cont', '', ''],
    ['bucket', 'no', 'Needs, one-off', '', '', '', '', 'no', 'needs_oneoff', '', ''],
    ['bucket', 'wc', 'Wants, continuous', '', '', '', '', 'wc', 'wants_cont', '', ''],
    ['bucket', 'wo', 'Wants, one-off', '', '', '', '', 'wo', 'wants_oneoff', '', ''],
    ['bucket', 'wp', 'Wants, premium', '', '', '', '', 'wp', 'wants_premium', '', ''],
    ['balance', 'fund_a', 'Fund A', '', '', '', '', '', 'fund_a_in', '', ''],
    ['balance', 'fund_b', 'Fund B', '', '', '', '', '', 'fund_b_in', '', ''],
    ['setting', 'payroll_balance', '', '', '', '', '', '', '', 'retirement', 'Payroll contributions go here'],
    ['dataset', 'reference', '', 'Reference', 'A1:F40', '', '', '', '', '', 'Reference figures'],
    ['dataset', 'platformfees', '', 'Platform fees', 'A1:Z40', '', '', '', '', '', 'Fees of investment platforms (Investments → Platforms)'],
    ['dataset', 'watchlist', '', 'Watchlist', 'A1:D30', '', '', '', '', '', 'Companies to research'],
    ['dataset', 'yearlyreturns', '', 'Yearly returns', 'A1:Z200', '', '', '', '', '', 'Your own yearly return series for Companies → Years (made up)'],
    ['dataset', 'companynotes', '', 'Company notes', 'A1:I500', '', '', '', '', '', 'Notes from annual reports and other sources, for followed companies'],
    ['dataset', 'companyfigures', '', 'Company figures', 'A1:J2000', '', '', '', '', '', 'Figures from annual reports: staff, revenue by market or segment, other numbers'],
    ['setting', 'company_platforms', '', '', '', '', '', '', '', 'Shares', 'Shares held here get the company drill-down'],
    ['setting', 'company_top_count', '', '', '', '', '', '', '', '5', ''],
    ['setting', 'market_dates', '', '', '', '', '', '', '', sampleDates(), 'Made-up economic dates'],
    ['setting', 'ocr', '', '', '', '', '', '', '', '2.25', 'Made-up cash rate'],
    ['setting', 'ocr_next', '', '', '', '', '', '', '', sampleDay(40), ''],
    ['setting', 'mortgage_rates', '', '', '', '', '', '', '', 'Floating 6.2; 1 year 5.1; 2 years 5.3', 'Made-up mortgage rates'],
    ['setting', 'gdt', '', '', '', '', '', '', '', `${sampleDay(-2)} +1.4; ${sampleDay(-16)} -0.6; ${sampleDay(-30)} +2.1`, 'Made-up dairy auctions'],
    ['setting', 'ocr_track', '', '', '', '', '', '', '', `${sampleDay(120).slice(0, 7)} 2.0; ${sampleDay(390).slice(0, 7)} 2.0`, 'Made-up cash rate track'],
    ['dataset', 'tax', '', 'Tax', 'A1:J40', '', '', '', '', '', 'Tax in IRD layout'],
    ['dataset', 'assets', '', 'Purchases', 'A1:J40', '', '', '', '', '', 'Things owned'],
    ['setting', 'partner_from', '', '', '', '', '', '', '', 'Mar/2027', ''],
    ['setting', 'partner_food', '', '', '', '', '', '', '', 'food', ''],
    ['balance', 'retirement', 'Retirement fund', '', '', '', '', 'locked', 'retirement_in', '', ''],
    ['balance', 'home_loan', 'Home loan', '', '', '', '', 'debt', '', '', ''],
  ];
}

/** A date `days` from today, for made-up upcoming events. */
function sampleDay(days: number): string {
  return new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
}

/** FAKE economic dates over the next month, for the market update. */
function sampleDates(): string {
  return [[3, 'US jobs report'], [9, 'US inflation (CPI)'], [12, 'US Federal Reserve rate decision'], [20, 'NZ GDP'], [26, 'Australian inflation (CPI)']]
    .map(([d, t]) => `${sampleDay(d as number)} ${t}`).join('; ');
}
