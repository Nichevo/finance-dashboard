/** Made-up tabs of the kind that look at the plan and ask "what if": stopping work early, a loan, and a few rates. And a list of things. */
import { monthRange, toSerial } from '../model/dates';
import type { OutTab } from '../model/makeXlsx';
import { makeTab } from './files';

/** What the made-up planning tab has: a cell by the name of its column, and its value. */
export interface FakePlanned {
  /** Such as "Plan!K16", for a month or for all of a year ("2027"). */
  cell(name: string, when: string): string;
  value(name: string, when: string): number;
  /** What the bank account paid for a category in a month. */
  paid(category: string, month: string): number;
}

export const FAKE_AGE = 45;
export const FAKE_STOP = 59;
const [RETURN, PUT_IN, INFLATION, OWED] = [0.05, 12000, 0.02, 138000];
const [HEAD, NOTE, INPUT] = ['33547F', 'FFF7CC', 'E6F2F6'];

/** A plan by year, from this one to the age of 90. */
function stopWorking({ cell, value }: FakePlanned): OutTab {
  // What the loan takes off everything that there is, it doesn't take off the savings.
  const [spending, saved] = [value('All spending', '2027'), value('Wealth', '2025-12') + OWED];
  const tab = makeTab('Stop early', (put) => {
    put(1, 1, 'What if I stop working early?');
    const inputs: [string, number, string | undefined, string | undefined][] = [
      ['Age now', FAKE_AGE, undefined, undefined],
      ['Return a year', RETURN, undefined, '0.0%'],
      ['Spending a year', spending, cell('All spending', '2027'), '"$"#,##0'],
      ['Saved now', saved, `${cell('Wealth', '2025-12')}+'Loan faster'!B1`, '"$"#,##0'],
      ['Put in a year', PUT_IN, undefined, '"$"#,##0'],
      ['Stop at age', FAKE_STOP, undefined, undefined],
    ];
    inputs.forEach(([name, v, f, format], i) => {
      put(i + 3, 1, name);
      put(i + 3, 2, v, f, format);
    });
    ['Age', 'Year', 'At the start', 'Put in', 'Spent', 'Growth', 'At the end'].forEach((name, i) => put(10, i + 1, name));
    let end = saved;
    for (let n = 0; n <= 90 - FAKE_AGE; n++) {
      const [row, age, start] = [n + 11, FAKE_AGE + n, end];
      const [added, spent] = age < FAKE_STOP ? [PUT_IN, 0] : [0, spending * (1 + INFLATION) ** n];
      const grown = (start + added / 2 - spent / 2) * RETURN;
      end = start + added - spent + grown;
      const money = '"$"#,##0';
      put(row, 1, age, n ? `A${row - 1}+1` : 'B3');
      put(row, 2, 2026 + n, n ? `B${row - 1}+1` : undefined);
      put(row, 3, start, n ? `G${row - 1}` : '$B$6', money);
      put(row, 4, added, `IF(A${row}<$B$8,$B$7,0)`, money);
      put(row, 5, spent, `IF(A${row}<$B$8,0,$B$5*(1+${INFLATION})^(B${row}-$B$11))`, money);
      put(row, 6, grown, `(C${row}+D${row}/2-E${row}/2)*$B$4`, money);
      put(row, 7, end, `C${row}+D${row}-E${row}+F${row}`, money);
    }
  });
  tab.rows[0]![0] = { ...tab.rows[0]![0], look: 'head' };
  for (let r = 2; r < 8; r++) tab.rows[r]![1] = { ...tab.rows[r]![1], fill: INPUT };
  tab.rows[9] = tab.rows[9]!.map((c) => ({ ...c, look: 'band', fill: HEAD }));
  // An empty cell can have a colour too.
  tab.rows[2]![3] = { fill: NOTE };
  return { ...tab, widths: [22, 14], freeze: { rows: 10, columns: 1 } };
}

const [RATE, YEARS, EXTRA] = [0.06, 20, 200];

/** A loan by month, with what the bank account paid of it so far. */
function loan({ paid }: FakePlanned): OutTab {
  const often = YEARS * 12;
  const each = (OWED * (RATE / 12)) / (1 - (1 + RATE / 12) ** -often);
  const tab = makeTab('Loan faster', (put) => {
    const inputs: [string, number, string | undefined, string | undefined][] = [['Owed', OWED, undefined, '"$"#,##0'], ['Rate a year', RATE, undefined, '0.00%'], ['Years', YEARS, undefined, undefined], ['Each month', each, '-PMT(B2/12,B3*12,B1)', '"$"#,##0.00'], ['Extra each month', EXTRA, undefined, '"$"#,##0.00']];
    inputs.forEach(([name, v, f, format], i) => {
      put(i + 1, 1, name);
      put(i + 1, 2, v, f, format);
    });
    ['Month', 'Owed', 'Interest', 'Paid off', 'From the bank'].forEach((name, i) => put(7, i + 1, name));
    let owed = OWED;
    monthRange('2025-10', '2027-12').forEach((month, n) => {
      const row = n + 8;
      const interest = (owed * RATE) / 12;
      const off = Math.min(owed, each + EXTRA - interest);
      put(row, 1, toSerial(`${month}-01`), n ? `EDATE(A${row - 1},1)` : undefined, 'mmm yyyy');
      put(row, 2, owed, n ? `B${row - 1}-D${row - 1}` : '$B$1', '"$"#,##0.00');
      put(row, 3, interest, `B${row}*$B$2/12`, '"$"#,##0.00');
      put(row, 4, off, `MIN(B${row},$B$4+$B$5-C${row})`, '"$"#,##0.00');
      put(row, 5, paid('Loan', month), `-SUMPRODUCT((Bank!$W$2:$W$2000=$A${row})*(Bank!$V$2:$V$2000="Loan")*Bank!$U$2:$U$2000)`, '"$"#,##0.00');
      owed -= off;
    });
  });
  return { ...tab, freeze: { rows: 7, columns: 1 } };
}

/** What only Google can fetch, the way that its export writes that. */
const rates = (): OutTab =>
  makeTab('Rates now', (put) => {
    put(1, 1, 'US dollar');
    put(1, 2, 0.59, 'IFERROR(__xludf.DUMMYFUNCTION("GOOGLEFINANCE(""CURRENCY:NZDUSD"")"),0.59)', '0.0000');
    put(2, 1, 'NZ$100 is');
    put(2, 2, 59, 'B1*100', '0.00');
  });

/** What there is at home, room by room, so new things go in between the others. */
const THINGS: [room: string, item: string, bought: string, paid: number, lasts: number, gone?: string, why?: string][] = [
  ['Kitchen', 'Fridge', '2019-03-09', 1899, 14],
  ['Kitchen', 'Dishwasher', '2021-07-17', 1249, 10],
  ['Kitchen', 'Kettle', '2020-05-02', 89, 5],
  ['Laundry', 'Washing machine', '2018-11-24', 1099, 12],
  ['Laundry', 'Dryer', '2022-06-11', 1350, 12],
  ['Lounge', 'Sofa', '2017-02-18', 2400, 15],
  ['Lounge', 'Television', '2023-11-25', 1595, 9],
  ['Lounge', 'Heat pump', '2020-04-30', 2650, 15],
  ['Garage', 'Lawn mower', '2013-10-08', 549, 12],
  ['Garage', 'Drill', '2022-12-26', 219, 10],
  // Nobody remembers when this one was bought.
  ['Garage', 'Ladder', '', 129, 20],
  ['Laundry', 'Old dryer', '2009-08-15', 980, 10, '2022-06-11', 'Died'],
  ['Kitchen', 'Kettle', '2009-03-21', 65, 5, '2014-08-10', 'Leaked'],
  ['Kitchen', 'Kettle', '2014-08-10', 79, 5, '2020-05-02', 'Broken'],
  ['Garage', 'Drill', '2010-05-29', 149, 10, '2016-10-15', 'Burnt out'],
  ['Garage', 'Drill', '2016-10-15', 189, 10, '2022-12-26', 'Battery died'],
  ['Lounge', 'Television', '2012-12-08', 1290, 9, '2023-11-25', 'Sold'],
];
const TO_BUY: [room: string, item: string, about: number, lasts: number][] = [
  ['Kitchen', 'Toaster', 79, 6],
  ['Lounge', 'Bookcase', 420, 20],
  ['Garage', 'Workbench', 350, 20],
];
/** What was done to keep them going, in a table beside the list. */
const UPKEEP: [item: string, what: string, day: string, cost: number, by: string, again?: number][] = [
  ['Heat pump', 'Service', '2022-04-08', 165, 'Warm Air Co', 2],
  ['Fridge', 'New door seal', '2023-05-20', 140, 'Fix-It Fred'],
  ['Heat pump', 'Service', '2024-04-12', 180, 'Warm Air Co', 2],
  ['Lawn mower', 'Oil and blades', '2025-10-11', 95, 'Mower Barn', 1],
  ['Dishwasher', 'New pump', '2026-02-14', 210, 'Fix-It Fred'],
  ['Heat pump', 'New filters', '2026-06-20', 48, 'Warm Air Co', 1],
];
export const THINGS_AT_HOME = 'Things at home';
/** The first row and the last one of the list. */
export const THINGS_IN = [4, THINGS.length + 3] as const;

function things(): OutTab {
  const today = toSerial('2026-12-01');
  const money = '"$"#,##0';
  const [first, last] = THINGS_IN;
  const tab = makeTab(THINGS_AT_HOME, (put) => {
    put(1, 1, 'What wears out, and what that costs a year');
    put(1, 6, today, 'TODAY()', 'd mmm yyyy');
    put(1, 7, THINGS.reduce((n, [, , , paid, lasts]) => n + paid / lasts, 0), `SUM(G${first}:G${last})`, money);
    const head = ['Room', 'Item', 'Bought', 'Paid', 'Lasts', 'Years', 'A year', 'Gone', 'Why'];
    head.forEach((name, i) => put(3, i + 1, name));
    THINGS.forEach(([room, item, bought, paid, lasts, gone, why], n) => {
      const row = first + n;
      put(row, 1, room);
      put(row, 2, item);
      if (bought) put(row, 3, toSerial(bought), undefined, 'd/mm/yyyy');
      put(row, 4, paid, undefined, money);
      put(row, 5, lasts);
      // An empty date is day 0 for a sheet, at the end of 1899.
      put(row, 6, ((gone ? toSerial(gone) : today) - (bought ? toSerial(bought) : 0)) / 365.25, `(IF(H${row}<>"",H${row},$F$1)-C${row})/365.25`, '0.0');
      put(row, 7, paid / lasts, `D${row}/E${row}`, money);
      if (gone) put(row, 8, toSerial(gone), undefined, 'd/mm/yyyy');
      if (why) put(row, 9, why);
    });
    // An empty column keeps the two tables apart.
    const beside = head.length + 2;
    put(2, beside, 'Upkeep');
    ['Item', 'What was done', 'Done on', 'Cost', 'By', 'Again after (years)'].forEach((name, i) => put(3, beside + i, name));
    UPKEEP.forEach(([item, what, day, cost, by, again], n) => {
      const row = first + n;
      [item, what].forEach((v, i) => put(row, beside + i, v));
      put(row, beside + 2, toSerial(day), undefined, 'd/mm/yyyy');
      put(row, beside + 3, cost, undefined, money);
      put(row, beside + 4, by);
      if (again) put(row, beside + 5, again);
    });
    put(last + 3, 1, 'To buy');
    head.slice(0, 5).forEach((name, i) => put(last + 4, i + 1, name));
    TO_BUY.forEach(([room, item, about, lasts], n) => {
      put(last + 5 + n, 1, room);
      put(last + 5 + n, 2, item);
      put(last + 5 + n, 4, about, undefined, money);
      put(last + 5 + n, 5, lasts);
    });
    const rooms = last + TO_BUY.length + 6;
    put(rooms, 1, 'By room');
    [...new Set(THINGS.map(([room]) => room))].forEach((room, n) => {
      const row = rooms + 1 + n;
      put(row, 1, room);
      put(row, 4, THINGS.filter((t) => t[0] === room).reduce((sum, t) => sum + t[3], 0), `SUMIF($A$${first}:$A$${last},A${row},$D$${first}:$D$${last})`, money);
    });
  });
  tab.rows[0]![0] = { ...tab.rows[0]![0], look: 'head' };
  tab.rows[2] = tab.rows[2]!.map((c) => c && { ...c, look: 'band', fill: HEAD });
  return { ...tab, widths: [14, 20, 13, 11, 9, 13, 11, 13, 16, 4, 14, 18, 13, 9, 14, 18], freeze: { rows: 3, columns: 2 } };
}

export const whatIfs = (plan: FakePlanned): OutTab[] => [stopWorking(plan), loan(plan), rates(), things()];
