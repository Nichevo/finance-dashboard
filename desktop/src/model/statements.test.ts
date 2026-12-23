import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { bankFile, wiseZip } from '../sample/files';
import { fakeRows } from '../sample/world';
import { COLUMNS, facts, readFile, readStatement } from './statements';

const rows = fakeRows('2026-11', '2026-12');

describe('card statement', () => {
  const file = bankFile(rows, 'card', '2026-12-01', '2026-12-31');
  const [s] = readFile(file.name, file.bytes);

  it('reads the card, the dates and every row', () => {
    expect(s).toMatchObject({ kind: 'card', account: '1234', from: '2026-12-01', to: '2026-12-31', problems: [] });
    expect(s.balance).toBeUndefined();
    expect(s.rows).toEqual(rows.filter((r) => r.kind === 'card' && r.date >= '2026-12-01').map((r) => r.raw));
  });

  it('works out the payee, the amount and an id that stays the same between downloads', () => {
    const raw = ['2026/12/05', '2026/12/03', '2026120502', 'DEBIT', '0123', 'FRESHMART 0412          RIVERTON', '95.20'];
    expect(facts('card', raw)).toMatchObject({ id: 'card|2026120502|9520', date: '2026-12-05', amount: 95.2, who: 'FRESHMART 0412 RIVERTON', match: 'FRESHMART 0412 RIVERTON' });
    // A spreadsheet keeps the number without its padding, and pasting may drop a space.
    const pasted = ['2026/12/05', '2026/12/03', '2026120502.0', 'DEBIT', '123', 'FRESHMART 0412 RIVERTON', '95.2'];
    expect(facts('card', pasted).id).toBe(facts('card', raw).id);
    expect(facts('card', pasted).match).toBe(facts('card', raw).match);
  });
});

describe('bank account statement', () => {
  it('reads the account, the balance and rows without a payee', () => {
    const file = bankFile(rows, 'account', '2026-12-01', '2026-12-31');
    const [s] = readFile(file.name, file.bytes);
    expect(s).toMatchObject({ kind: 'account', account: '4500', from: '2026-12-01', to: '2026-12-31', problems: [] });
    expect(s.balance?.asOf).toBe('2026-12-31');
    const loan = s.rows.find((r) => r[5].startsWith('LOAN - PRINCIPAL'))!;
    expect(facts('account', loan)).toMatchObject({ who: 'LOAN - PRINCIPAL 0091', note: '', amount: -850 });
  });

  it('leaves out a line without a date or amount, and says so', () => {
    const text = `${COLUMNS.account.join(',')}\n\n2026/12/01,2026120101,D/C,,Someone,Hello,12.00\nTotal,,,,,,\n`;
    const s = readStatement(text)!;
    expect(s.rows).toHaveLength(1);
    expect(s.problems).toEqual(['Line 4 has no date or amount, so it was left out.']);
  });

  it('reads rows copied out of a spreadsheet, with tabs between the cells', () => {
    const s = readStatement(`${COLUMNS.card.join('\t')}\n2026/12/01\t2026/11/30\t2026120101\tDEBIT\t123\tCITY PARKING\t4.50\n`)!;
    expect(s.kind).toBe('card');
    expect(s.rows[0][6]).toBe('4.50');
  });
});

describe('Wise', () => {
  it('reads every currency in the zip, and empty ones too', () => {
    const zip = wiseZip(rows, '2026-12-01', '2026-12-31');
    const all = readFile(zip.name, zip.bytes);
    expect(all.map((s) => [s.account, s.rows.length])).toEqual([['EUR', 0], ['NZD', 3], ['USD', 2]]);
    expect(all[1].rows[0][COLUMNS.wise.indexOf('Merchant')]).toBe('Corner Cafe');
  });

  it('lines up older files that have fewer columns', () => {
    const head = '"TransferWise ID",Date,Amount,Currency,Description,"Payment Reference","Running Balance","Exchange From","Exchange To","Exchange Rate","Payer Name","Payee Name","Payee Account Number",Merchant,"Total fees"';
    const s = readFile('statement_USD_2020-03-01_2021-03-01.csv', strToU8(`${head}\nCARD-1,05-04-2020,-12.5,USD,"Card transaction, small",,80.5,,,,,,,Pixelforge,0\n`))[0];
    expect(s).toMatchObject({ kind: 'wise', account: 'USD', from: '2020-04-05', problems: [] });
    expect(s.rows[0]).toHaveLength(COLUMNS.wise.length);
    expect(facts('wise', s.rows[0])).toMatchObject({ id: 'wise|CARD-1|USD|-1250|8050', date: '2020-04-05', who: 'Pixelforge', note: 'Card transaction, small' });
  });
});

it('ignores files that aren’t statements', () => {
  expect(readFile('notes.csv', strToU8('a,b\n1,2\n'))).toEqual([]);
  expect(readFile('photos.zip', zipSync({ 'a.csv': strToU8('x,y\n'), 'b.txt': strToU8('hi') }))).toEqual([]);
});
