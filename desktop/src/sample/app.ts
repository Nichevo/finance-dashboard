/** What the finance app reads: the made-up sheet with the tab that tells the app where everything is, and a second workbook. */
import { makeXlsx } from '../model/makeXlsx';
import { googleCopy, makeTab, PLAN_COLUMNS, type FakeFile, type FakeSheetOptions } from './files';
import { THINGS_AT_HOME, THINGS_IN, whatIfs } from './whatIfs';
import type { FakeRow } from './world';

const HEAD = ['Type', 'Key', 'Label', 'Tab', 'Header', 'Occurrence', 'Parent', 'Group', 'Formula', 'Value', 'Notes'];
const setting = (key: string, value: string) => ['setting', key, '', '', '', '', '', '', '', value];
const field = (key: string, header: string, tab = 'Plan', occurrence = '1') => ['field', key, header, tab, header, occurrence];
const dataset = (key: string, tab: string, range: string, workbook = '') => ['dataset', key, '', tab, range, '', '', '', '', workbook];

/** Such as "all_spending" for "All spending". */
export const fieldOf = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '_');

/** The names of the columns of details that the app reads as well. */
const DETAILS = ['Price a unit', 'Units', 'Read by'];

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
  ...PLAN_COLUMNS.map((c) => field(fieldOf(c.name), c.name)),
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
  dataset('assets', THINGS_AT_HOME, `A3:H${THINGS_IN[1] + 1}`),
  dataset('funds', 'Fund prices', 'A1:C60', 'funds_workbook'),
  dataset('kinds', 'Fund list', 'A1:B20', 'funds_workbook'),
  dataset('fees', 'Fees', 'A1:B20', 'funds_workbook'),
  setting('asset_columns', 'bought=Bought; ended=Gone; life=Lasts; paid=Paid'),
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

/** The second workbook. It has no tab with fees, although the app asks for one. */
export function fundsCopy(price = 104.5): FakeFile {
  const tabs = [
    makeTab('Fund prices', (put) => {
      ['Day', 'Kiwi Leaders Fund', 'World Fund'].forEach((v, c) => put(1, c + 1, v));
      for (let n = 0; n < 24; n++) {
        put(n + 2, 1, 45323 + n * 30, undefined, 'yyyy-mm-dd');
        put(n + 2, 2, 100 + n * 0.75, undefined, '0.00');
        put(n + 2, 3, n === 23 ? price : 100 + n, undefined, '0.00');
      }
    }),
    makeTab('Fund list', (put) => [['Fund', 'Fee'], ['Kiwi Leaders Fund', 0.0021], ['World Fund', 0.0031]].forEach((line, r) => line.forEach((v, c) => put(r + 1, c + 1, v, undefined, r && c ? '0.00%' : undefined)))),
  ];
  return { name: 'Sample funds.xlsx', bytes: makeXlsx(tabs) };
}
