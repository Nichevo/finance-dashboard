/** What the finance app reads: the made-up sheet with the tab that tells the app where everything is. */
import { googleCopy, makeTab, PLAN_COLUMNS, type FakeFile, type FakeSheetOptions } from './files';
import { LIST } from './investments';
import { THINGS_AT_HOME, THINGS_IN, whatIfs } from './whatIfs';
import type { FakeRow } from './world';

const HEAD = ['Type', 'Key', 'Label', 'Tab', 'Header', 'Occurrence', 'Parent', 'Group', 'Formula', 'Value', 'Notes'];
const setting = (key: string, value: string) => ['setting', key, '', '', '', '', '', '', '', value];
const field = (key: string, header: string, tab = 'Plan', occurrence = '1', parent = '', group = '') => ['field', key, header, tab, header, occurrence, parent, group];
const dataset = (key: string, tab: string, range: string, workbook = '') => ['dataset', key, '', tab, range, '', '', '', '', workbook];

/** Such as "all_spending" for "All spending". */
export const fieldOf = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '_');

/** The names of the columns of details that the app reads as well. */
const DETAILS = ['Price a unit', 'Units', 'Read by'];

/** The groups that the app splits spending up into, and the columns in them. */
const GROUPS = PLAN_COLUMNS.filter((c) => ['Home', 'Food', 'Car', 'Fun', 'Life'].includes(c.name));
const NEEDS = PLAN_COLUMNS.find((c) => c.name === 'Must-haves')!.of!;
const inGroup = (name: string) => GROUPS.find((g) => g.of!.includes(name));
/** What a detail is a part of, and whether it is a need. */
const partOf = (name: string) => (inGroup(name) ? [fieldOf(inGroup(name)!.name), NEEDS.includes(name) ? 'nc' : 'wc'] : []);

const CONFIG = [
  HEAD,
  setting('header_row:Plan', '3'),
  setting('header_row:Bank', '1'),
  setting('years_marker', 'By year:'),
  setting('goals_marker', 'Budget:'),
  setting('actual_month_fields', 'card_month, account_month, wise_month'),
  setting('plan_columns', 'age=Age; year=Year; investments=At the start; added=Put in; expenses=Spent'),
  setting('funds_workbook', 'https://docs.google.com/spreadsheets/d/made-up-funds/edit'),
  field('month', 'Month'),
  ...PLAN_COLUMNS.map((c) => field(fieldOf(c.name), c.name, 'Plan', '1', ...partOf(c.name))),
  ...DETAILS.map((d) => field(fieldOf(d), d)),
  field('fund_worth', 'Index fund', 'Plan', '2'),
  field('retirement_worth', 'Retirement fund'),
  field('index_worth', 'Index fund', 'Plan', '3'),
  field('bonus_worth', 'Bonus saver', 'Plan', '3'),
  field('shares_worth', 'US shares'),
  ...['retirement', 'index', 'bonus', 'shares'].map((k) => ['balance', `${k}_worth`, k, '', '', '', '', 'fund']),
  field('not_there', 'Not there'),
  field('card_month', 'Month', 'Bank', '1'),
  field('card_text', 'Description', 'Bank', '1'),
  field('card_amount', 'Amount', 'Bank', '1'),
  field('card_category', 'Category', 'Bank', '1'),
  field('account_month', 'Month', 'Bank', '2'),
  field('account_amount', 'Amount', 'Bank', '2'),
  field('account_category', 'Category', 'Bank', '2'),
  field('wise_month', 'Month', 'Bank', '3'),
  field('wise_dollars', 'In dollars', 'Bank'),
  dataset('later', 'Later', 'A1:C20'),
  dataset('plan', 'Stop early', 'A10:G56'),
  dataset('assets', THINGS_AT_HOME, `A3:I${THINGS_IN[1] + 1}`),
  dataset('funds', 'Unit prices', 'A1:C60', 'funds_workbook'),
  dataset('owned', LIST, 'A1:E30', 'funds_workbook'),
  dataset('kinds', 'Fund list', 'A1:B20', 'funds_workbook'),
  dataset('fees', 'Fees', 'A1:B20', 'funds_workbook'),
  setting('asset_columns', 'bought=Bought; ended=Gone; status=Why; life=Lasts; paid=Paid'),
  ['source', 'pay', 'Pay', '', '', '', '', '', 'salary'],
  ...GROUPS.map((g) => ['category', fieldOf(g.name), g.name, '', '', '', '', 'mixed', fieldOf(g.name)]),
  ['target', 'saved', 'Put away', '', '', '', '', 'more', 'savings + loan'],
  ['banktable', 'card', '', '', '', '', '', 'card', 'month=card_month; amount=card_amount; category=card_category; text=card_text'],
  ...PLAN_COLUMNS.filter((c) => c.is === 'bank' && inGroup(c.name)).map((c) => ['bankcat', fieldOf(c.name), '', '', '', '', '', '', '', c.name]),
];

/** The made-up Google sheet with everything that the app needs in it. */
export function appSheet(rows: FakeRow[], options: FakeSheetOptions = {}): FakeFile {
  const config = makeTab('AppConfig', (put) => CONFIG.forEach((line, r) => line.forEach((v, c) => v && put(r + 1, c + 1, /^\d+$/.test(v) ? Number(v) : v))));
  const later = makeTab('Later', (put) => {
    ['Age', 'Savings', 'Growth'].forEach((v, c) => put(1, c + 1, v));
    for (let n = 0; n < 12; n++) [[50 + n], [52000 * 1.05 ** n, undefined, '"$"#,##0'], [0.05, undefined, '0.0%']].forEach(([v, f, format], c) => put(n + 2, c + 1, v as number, f as undefined, format as string));
  });
  return { ...googleCopy(rows, { ...options, tabs: (plan) => [config, later, ...whatIfs(plan)] }), name: 'Sample finances.xlsx' };
}
