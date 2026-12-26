/** The second made-up workbook that the app reads: a list of what someone has, what that comes to by kind, and prices of earlier days. */
import { addDays, fromSerial, toSerial } from '../model/dates';
import { makeXlsx } from '../model/makeXlsx';
import { makeTab, type FakeFile } from './files';
import { FAKE_SHARES, fakeClose } from './shares';

export const LIST = 'What I have';
const BY_KIND = 'By kind';
/** The day that the copy has its prices from. */
const DAY = '2026-12-18';
const [HEAD, MONEY] = ['33547F', '"$"#,##0'];

/** A list with every unit price of a fund. */
export const FUND_LIST = 'https://files.example/unit-prices/nzshare.csv';

/** The way it comes out of Google Sheets, which leaves its own functions in there as text. */
const asSaved = (formula: string, v: number | string) => `IFERROR(__xludf.DUMMYFUNCTION("${formula.replace(/"/g, '""')}"),${typeof v === 'number' ? v : `"${v}"`})`;

/** What cannot be bought and sold on an exchange is typed in. */
const TYPED: [where: string, what: string, value: number, kind: string][] = [
  ['Bonus saver', 'Savings', 7900, 'Savings'],
  ['Retirement fund', 'Growth fund', 46300, 'Fund'],
  ['Retirement fund', 'Balanced fund', 12750, 'Fund'],
  ['Index fund', 'World Fund', 9480, 'Fund'],
];

/** A line with the formula for its value, and what that came to on the day of the copy. */
const LINES = FAKE_SHARES.map(({ at, name, units, google, symbol }) => {
  const [exchange] = google.split(':');
  const code = { ASX: 'AUD', NASDAQ: 'USD', NYSE: 'USD', CURRENCY: 'USD' }[exchange];
  const dollars = code ? 1 / fakeClose(`NZD${code}=X`, DAY) : 1;
  const isMoney = exchange === 'CURRENCY';
  const f = isMoney ? `${units}*GOOGLEFINANCE("${google}")` : `${units}*GOOGLEFINANCE("${google}")${code ? `*GOOGLEFINANCE("CURRENCY:${code}NZD")` : ''}`;
  return { at, name, units, f, v: units * dollars * (isMoney ? 1 : fakeClose(symbol, DAY)), kind: isMoney ? 'Savings' : 'Shares' };
});

/** `price` is the last one of a fund. It has no tab with fees, although the app asks for one. */
export function investmentsCopy(price = 104.5): FakeFile {
  const rows = [...TYPED.map(([, , v, kind]) => ({ v, kind })), ...LINES];
  const all = rows.reduce((n, r) => n + r.v, 0);
  const list = makeTab(LIST, (put) => {
    ['Held with', 'What', 'Value', 'Sort of thing', 'Units'].forEach((v, i) => put(1, i + 1, v));
    TYPED.forEach(([where, what, value, kind], i) => [where, what, value, kind].forEach((v, c) => put(i + 2, c + 1, v, undefined, c === 2 ? MONEY : undefined)));
    LINES.forEach(({ at, name, units, f, v, kind }, i) => {
      const row = TYPED.length + i + 2;
      put(row, 1, at);
      put(row, 2, name);
      put(row, 3, v, asSaved(f, v), MONEY);
      put(row, 4, kind);
      // How many there are is only typed once, in the formula.
      put(row, 5, units, asSaved(`IFERROR(VALUE(REGEXEXTRACT(FORMULATEXT(C${row}),"^=([0-9.]+)\\*")),"")`, units), '#,##0.###');
    });
  });
  const kinds = makeTab(BY_KIND, (put) => {
    ['Sort of thing', 'Value', 'Part'].forEach((v, i) => put(1, i + 1, v));
    ['Shares', 'Fund', 'Savings'].forEach((kind, i) => {
      const [row, v] = [i + 2, rows.reduce((n, r) => (r.kind === kind ? n + r.v : n), 0)];
      put(row, 1, kind);
      // In Google, these go on to the end of the list. A download ends them at the last row of the tab that they are in.
      put(row, 2, v, `SUMIFS('${LIST}'!C$2:C8,'${LIST}'!D$2:D8,A${row})`, MONEY);
      put(row, 3, v / all, `B${row}/B$5`, '0.0%');
    });
    put(5, 1, 'All');
    put(5, 2, all, `SUM('${LIST}'!C$2:C8)`, MONEY);
  });
  const prices = makeTab('Unit prices', (put) => {
    ['Day', 'Kiwi Leaders Fund', 'World Fund'].forEach((v, c) => put(1, c + 1, v));
    for (let n = 0; n < 24; n++) {
      put(n + 2, 1, 45323 + n * 30, undefined, 'yyyy-mm-dd');
      put(n + 2, 2, 100 + n * 0.75, undefined, '0.00');
      put(n + 2, 3, n === 23 ? price : 100 + n, undefined, '0.00');
    }
  });
  const history = makeTab('Prices by week', (put) => {
    const { google, symbol } = FAKE_SHARES[2];
    put(1, 1, 'Date', asSaved(`GOOGLEFINANCE("${google}","close",DATE(2026,1,1),TODAY(),"WEEKLY")`, 'Date'));
    put(1, 2, 'Close', asSaved('COMPUTED_VALUE', 'Close'));
    for (let n = 0; n < 50; n++) {
      const day = toSerial('2026-01-09') + n * 7;
      put(n + 2, 1, day, asSaved('COMPUTED_VALUE', day), 'yyyy-mm-dd');
      put(n + 2, 2, fakeClose(symbol, fromSerial(day)), asSaved('COMPUTED_VALUE', fakeClose(symbol, fromSerial(day))), '0.00');
    }
  });
  const rates = makeTab('Month ends', (put) => {
    ['Month end', 'US dollar', 'NZ Share fund'].forEach((v, c) => put(1, c + 1, v));
    ['2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28'].forEach((day, i) => {
      const row = i + 2;
      const v = day < DAY ? 1 / fakeClose('NZDUSD=X', addDays(day, 1)) : '';
      put(row, 1, toSerial(day), undefined, 'd mmm yyyy');
      put(row, 2, v, asSaved(`IFERROR(LET(g,GOOGLEFINANCE("CURRENCY:USDNZD","price",A${row}-5,A${row}+1),INDEX(g,ROWS(g),2)),"")`, v), '0.0000');
      const unit = day < DAY ? fakeClose('NZ-SHARE.SIMP', day) : '';
      if (day < '2027-01-01') put(row, 3, unit, asSaved(`VLOOKUP(A${row},IMPORTDATA("${FUND_LIST}"),2)`, unit), '0.0000');
    });
  });
  for (const tab of [list, kinds, rates]) tab.rows[0] = tab.rows[0]!.map((c) => ({ ...c, look: 'band', fill: HEAD }));
  kinds.rows[4] = kinds.rows[4]!.map((c) => ({ ...c, look: 'head' }));
  const fees = makeTab('Fund list', (put) => [['Fund', 'Fee'], ['Kiwi Leaders Fund', 0.0021], ['World Fund', 0.0031]].forEach((line, r) => line.forEach((v, c) => put(r + 1, c + 1, v, undefined, r && c ? '0.00%' : undefined))));
  return {
    name: 'Investments - sample.xlsx',
    bytes: makeXlsx([{ ...list, widths: [20, 26, 12, 14, 10], freeze: { rows: 1, columns: 0 } }, { ...kinds, widths: [14, 14, 10] }, prices, history, { ...rates, widths: [14, 12, 16] }, fees]),
  };
}
