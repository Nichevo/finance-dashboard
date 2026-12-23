import { describe, expect, it } from 'vitest';
import { googleCopy } from '../sample/files';
import { fakeRows } from '../sample/world';
import { emptyBook, rowMonth, spent } from './book';
import { fromSerial } from './dates';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { makeXlsx } from './makeXlsx';
import { madeFrom, spreadsheetOf } from './spreadsheet';
import { catKey } from './text';
import { addUp, figure } from './totals';
import { colNumber, openWorkbook } from './xlsx';

const NOW = '2026-12-01T09:30:00.000Z';
const sheet = googleCopy(fakeRows(), { typed: { 'Fuel|2026-05': 12.5 } });
const { book } = mergeGoogle(emptyBook(), readGoogleCopy(openWorkbook(sheet.bytes)), 'copy.xlsx', NOW);
const made = spreadsheetOf(book, 'v7', NOW);
const wb = openWorkbook(made);
const rows = wb.sheet('Bank rows')!;
const months = wb.sheet('Monthly totals')!;

describe('the spreadsheet copy', () => {
  it('has a tab for the totals, the forecasts and the rows', () => {
    expect(wb.names).toEqual(['Monthly totals', 'Forecast', 'Bank rows', 'About this copy']);
    expect(wb.sheet('About this copy')!.text(1, 1)).toBe('A copy of everything in your Finance Tool, made on 1 December 2026.');
  });

  it('has every row, oldest first', () => {
    expect(rows.lastRow).toBe(book.rows.length + 1);
    const dates = book.rows.map((_, i) => fromSerial(rows.number(i + 2, 1)!));
    expect(dates).toEqual([...dates].sort());
    let sum = 0;
    for (let r = 2; r <= rows.lastRow; r++) sum += rows.number(r, 8)!;
    expect(sum).toBeCloseTo(book.rows.reduce((n, r) => n + spent(r), 0), 6);
    expect(rows.formula(2, 2)).toBe('DATE(YEAR(A2),MONTH(A2),1)');
  });

  it('works out every monthly total with a formula that gives the tool’s own figure', () => {
    // Does by hand what the formulas say, from the rows tab alone.
    const sums = new Map<string, number>();
    for (let r = 2; r <= rows.lastRow; r++) {
      const key = `${rows.text(r, 9).toLowerCase()}|${rows.number(r, 2)}`;
      sums.set(key, (sums.get(key) ?? 0) + rows.number(r, 8)!);
    }
    const totals = addUp(book.rows);
    const income = new Set(book.plan.filter((c) => c.income).map((c) => catKey(c.name)));
    let checked = 0;
    for (const [row, col, cell] of months.cells()) {
      if (row === 1 || col < 4) continue;
      const name = months.text(1, col);
      const month = fromSerial(months.number(row, 1)!).slice(0, 7);
      const minus = income.has(catKey(name));
      checked++;
      expect(cell.v as number).toBeCloseTo(figure(book, totals, { name, income: minus }, month), 6);
      if (!cell.f) {
        expect([name, month, cell.v]).toEqual(['Fuel', '2026-05', 12.5]);
        continue;
      }
      const [, sign, heading, more] = cell.f.match(new RegExp(`^(-?)SUMIFS\\('Bank rows'!\\$H:\\$H,'Bank rows'!\\$I:\\$I,([A-Z]+)\\$1,'Bank rows'!\\$B:\\$B,\\$A${row}\\)([-+]40)?$`))!;
      expect([sign, colNumber(heading)]).toEqual([minus ? '-' : '', col]);
      const byHand = (sums.get(`${name.toLowerCase()}|${months.number(row, 1)}`) ?? 0) * (minus ? -1 : 1);
      expect(cell.v as number).toBeCloseTo(byHand + Number(more ?? 0), 6);
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('sums the planned categories only, spending apart from income', () => {
    const last = months.lastRow;
    const spending = book.plan.filter((c) => !c.income).length;
    expect(months.formula(last, 2)).toBe(`SUM(D${last}:${String.fromCharCode(67 + spending)}${last})`);
    const byName = (name: string) => months.number(last, [...months.cells()].find(([r, , c]) => r === 1 && c.v === name)![1])!;
    expect(months.number(last, 2)).toBeCloseTo(book.plan.filter((c) => !c.income).reduce((n, c) => n + byName(c.name), 0), 6);
    expect(months.number(last, 3)).toBeCloseTo(byName('Salary'), 6);
    expect(byName('Transfers')).not.toBeNaN();
  });

  it('keeps a row in the month it was moved to, and marks what is still to decide', () => {
    const [a, b, c] = book.rows.filter((r) => rowMonth(r) === '2026-05');
    const some = { ...book, rows: [{ ...a, month: '2026-07' }, { ...b, category: undefined }, { ...c, category: '' }] };
    const tab = openWorkbook(spreadsheetOf(some, '', NOW)).sheet('Bank rows')!;
    const at = (who: string) => [2, 3, 4].find((r) => tab.text(r, 4) === who)!;
    const moved = [2, 3, 4].find((r) => !tab.formula(r, 2))!;
    expect(fromSerial(tab.number(moved, 2)!)).toBe('2026-07-01');
    expect(tab.text(at(b.who), 9)).toBe('To decide');
    expect([2, 3, 4].map((r) => tab.text(r, 9))).toContain('');
  });

  it('looks for the category itself when its name has a sign in it that means something in a formula', () => {
    const [a, b, c] = book.rows;
    const some = { ...book, rows: [{ ...a, category: '?' }, { ...b, category: '>50 "gifts"' }, { ...c, category: '2' }], plan: [], typed: {} };
    const tab = openWorkbook(spreadsheetOf(some, '', NOW)).sheet('Monthly totals')!;
    const formulaOf = (name: string) => tab.formula(2, [4, 5, 6].find((col) => tab.text(1, col) === name)!).match(/\$I:\$I,(.*),'Bank rows'!\$B/)![1];
    expect(formulaOf('?')).toBe('"=~?"');
    expect(formulaOf('>50 "gifts"')).toBe('"=>50 ""gifts"""');
    expect(formulaOf('2')).toMatch(/^[DEF]\$1$/);
  });

  it('knows its own copies from ones that were changed in another program', () => {
    expect(madeFrom(made)).toBe('v7');
    expect(madeFrom(makeXlsx([{ name: 'Mine', rows: [] }], { program: 'Microsoft Excel', from: 'v7' }))).toBeNull();
    expect(madeFrom(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('copes with an empty book', () => {
    expect(openWorkbook(spreadsheetOf(emptyBook(), '', NOW)).sheet('Bank rows')!.lastRow).toBe(1);
  });
});
