/** Made-up tabs of the kind that look at the plan and ask "what if": stopping work early, a loan, and a few rates. */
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
export const FAKE_STOP = 60;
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

export const whatIfs = (plan: FakePlanned): OutTab[] => [stopWorking(plan), loan(plan), rates()];
