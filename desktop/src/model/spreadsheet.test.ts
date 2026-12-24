import { describe, expect, it } from 'vitest';
import { loadedBook, sheetCopy } from '../sample/loaded';
import { emptyBook, rowMonth, spent, type Book } from './book';
import { fromSerial, monthRange } from './dates';
import { figuresOf } from './figures';
import { constant, readLinear } from './linear';
import { makeXlsx } from './makeXlsx';
import { enter } from './planEdit';
import { shape } from './shape';
import { madeFrom, spreadsheetOf } from './spreadsheet';
import { colLetters, colNumber, openWorkbook, type Grid, type Workbook } from './xlsx';

const NOW = '2026-12-01T09:30:00.000Z';
const book = loadedBook(sheetCopy({ typed: { 'Fuel|2026-05': 12.5 } }));
const open = (b: Book) => openWorkbook(spreadsheetOf(b, 'v7', NOW));
const made = spreadsheetOf(book, 'v7', NOW);
const wb = openWorkbook(made);
const rows = wb.sheet('Bank rows')!;
const planning = wb.sheet('Planning')!;
const years = wb.sheet('Years')!;

const find = (tab: Grid, is: (row: number, col: number, v: unknown) => boolean) => [...tab.cells()].find(([r, c, x]) => is(r, c, x.v))!;
const columnOf = (tab: Grid, name: string) => find(tab, (r, _, v) => r === 2 && v === name)[1];
const rowOf = (tab: Grid, label: string) => find(tab, (_, c, v) => c === 1 && v === label)[0];
const monthRow = (month: string) => find(planning, (r, c, v) => c === 1 && r > 2 && fromSerial(Number(v)).startsWith(month))[0];

/** What a formula comes to from what is in the other cells, as another program would work it out. */
function workOut(formula: string, tab: Grid, file: Workbook): number {
  const cells = (ref: string): number[] => {
    const [, other, c1, r1, c2 = c1, r2 = r1] = ref.replace(/\$/g, '').match(/^(?:(\w+)!)?([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/)!;
    const grid = other ? file.sheet(other)! : tab;
    const out: number[] = [];
    for (let r = Number(r1); r <= Number(r2); r++) {
      for (let c = colNumber(c1); c <= colNumber(c2); c++) if (grid.number(r, c) !== null) out.push(grid.number(r, c)!);
    }
    return out;
  };
  const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
  // Dividing by nothing is the only thing that can go wrong in these.
  const a = readLinear(formula.replace(/^IFERROR\((.*),""\)$/, '$1'), (text) => {
    const ifs = text.match(/^SUMIFS\('Bank rows'!\$H:\$H,'Bank rows'!\$I:\$I,(?:"=(.*?)"|([A-Z]+)\$2),'Bank rows'!\$B:\$B,\$A(\d+)\)/);
    if (ifs) {
      const name = (ifs[2] ? tab.text(2, colNumber(ifs[2])) : ifs[1].replace(/~/g, '')).toLowerCase();
      const list = file.sheet('Bank rows')!;
      let n = 0;
      for (let r = 2; r <= list.lastRow; r++) if (list.text(r, 9).toLowerCase() === name && list.number(r, 2) === tab.number(Number(ifs[3]), 1)) n += list.number(r, 8)!;
      return { length: ifs[0].length, is: constant(n) };
    }
    const fn = text.match(/^(SUM|AVERAGE)\(([^)]*)\)/);
    if (fn) return { length: fn[0].length, is: constant(sum(cells(fn[2])) / (fn[1] === 'SUM' ? 1 : cells(fn[2]).length || 1)) };
    const one = text.match(/^\$?[A-Z]+\$?\d+/);
    return one && { length: one[0].length, is: constant(sum(cells(one[0]))) };
  });
  return a!.plus;
}

/** Works every formula out again, and gives back how many there are. */
function check(file: Workbook): number {
  let formulas = 0;
  for (const name of ['Planning', 'Years']) {
    const tab = file.sheet(name)!;
    for (const [r, c, x] of tab.cells()) {
      if (!x.f) continue;
      formulas++;
      expect([name, r, c, workOut(x.f, tab, file)]).toEqual([name, r, c, expect.closeTo(x.v as number, 5)]);
    }
  }
  return formulas;
}

describe('the spreadsheet copy', () => {
  it('has tabs for the planning table, the years and the rows', () => {
    expect(wb.names).toEqual(['Planning', 'Years', 'Bank rows', 'About this copy']);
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

  it('has the groups with their totals in front, and folds away like the planning table', () => {
    const bands = [...planning.cells()].filter(([r, , x]) => r === 1 && x.v).map(([, , x]) => x.v);
    expect(bands).toEqual(['Totals', 'Percentages and averages', 'Expense types', 'Income', 'Home', 'Food', 'Car', 'Fun', 'Life', 'Savings', 'Other', 'Not in totals']);
    const at = find(planning, (r, _, v) => r === 1 && v === 'Food')[1];
    expect([0, 1, 2].map((i) => planning.text(2, at + i))).toEqual(['Total', 'Groceries', 'Lunches']);
    expect([0, 1, 2].map((i) => planning.folds.get(at + i) ?? 0)).toEqual([0, 1, 1]);
  });

  it('works out every figure with a formula that gives the tool’s own', () => {
    expect(check(wb)).toBeGreaterThan(1000);
    const f = figuresOf(book);
    for (const [name, key] of [['Groceries', 'groceries'], ['Left over', '= left over'], ['Must-haves', '= must-haves']]) {
      for (const m of ['2025-10', '2026-11', '2026-12', '2028-12']) expect(planning.number(monthRow(m), columnOf(planning, name))).toBeCloseTo(f.at(m, key)!, 6);
    }
  });

  it('has the percentages and averages, over the same months as in the tool', () => {
    const column = columnOf(planning, 'All spending, % of income, 6 months');
    const [spending, income] = ['All spending', 'All income'].map((name) => columnOf(planning, name));
    const row = monthRow('2026-11');
    const sums = [spending, income].map((c) => `SUM(${colLetters(c)}${row - 5}:${colLetters(c)}${row})`);
    expect(planning.formula(row, column)).toBe(`IFERROR(${sums[0]}/${sums[1]},"")`);
    expect(planning.number(row, column)).toBeCloseTo(figuresOf(book).sum(monthRange('2026-06', '2026-11'), '= all spending') / figuresOf(book).sum(monthRange('2026-06', '2026-11'), '= all income'), 6);
    // There aren't six months yet.
    expect(planning.get(monthRow('2026-02'), column)?.v).toBeUndefined();
    expect(planning.formula(row, columnOf(planning, 'All spending, 12-month average'))).toBe(`SUM(${colLetters(spending)}${row - 11}:${colLetters(spending)}${row})/12`);
    expect(years.formula(rowOf(years, 'Budget 2027'), column)).toMatch(/^IFERROR\([A-Z]+(\d+)\/[A-Z]+\1,""\)$/);
  });

  it('folds hidden columns away, one level further down than the others', () => {
    const at = columnOf(planning, 'Flatmate share');
    expect([planning.hidden.has(at), planning.folds.get(at), planning.folds.get(at - 1)]).toEqual([true, 2, 1]);
    expect([...planning.hidden].map((c) => planning.text(2, c))).toEqual(['Flatmate share', 'Gym', 'Transfers']);
    expect(planning.formula(monthRow('2025-10'), at)).toMatch(/^SUMIFS\(/);
  });

  it('adds up the bank rows for months that are over, and keeps what was typed in instead', () => {
    const at = (month: string, name: string) => [monthRow(month), columnOf(planning, name)] as const;
    expect(planning.formula(...at('2026-06', 'Fuel'))).toMatch(/^SUMIFS\(/);
    expect([planning.formula(...at('2026-05', 'Fuel')), planning.number(...at('2026-05', 'Fuel'))]).toEqual(['', 12.5]);
    expect(planning.formula(...at('2026-06', 'Groceries'))).toMatch(/\)-40$/);
    expect(planning.formula(...at('2026-06', 'Salary'))).toMatch(/^-SUMIFS\(/);
  });

  it('keeps the rules for the months ahead as formulas', () => {
    const row = monthRow('2027-05');
    const formula = (name: string) => planning.formula(row, columnOf(planning, name));
    const letter = (name: string) => formula(name).match(/[A-Z]+(?=\d)/)![0];
    expect(formula('Power')).toBe(`${letter('Power')}${row - 12}`);
    expect(formula('Groceries')).toBe(`AVERAGE(${letter('Groceries')}${row - 12}:${letter('Groceries')}${row - 1})`);
    expect(formula('Lunches')).toBe('12*15+40');
    expect([formula('Parking'), planning.number(row, columnOf(planning, 'Parking'))]).toEqual(['', 20]);
    expect(planning.text(monthRow('2027-02'), columnOf(planning, 'Comment'))).toBe('New fridge');
  });

  it('adds up the years, with the budget for each and what is left of it', () => {
    const at = (label: string, name: string) => years.number(rowOf(years, label), columnOf(years, name))!;
    expect(at('Left 2026', 'Groceries')).toBeCloseTo(7000 - at('2026', 'Groceries'), 6);
    // More income than planned is good, and so is less spending.
    expect(at('Left 2027', 'Salary')).toBeCloseTo(at('2027', 'Salary') - 151500, 6);
    expect(at('Next 12 months', 'Parking')).toBe(240);
  });

  it('is still right after the plan was changed here', () => {
    let b = shape(book, [
      { do: 'add', key: '= kids', name: 'Kids', is: 'group', income: false, like: '= life' },
      { do: 'add', key: 'school', name: 'School', is: 'category', income: false, under: '= kids' },
      { do: 'move', key: 'lunches', under: '= kids' },
      { do: 'rename', key: 'pets', name: 'What? *Pets*' },
    ]);
    b = enter(b, [{ when: '2027-01', key: 'school', entry: '12*3' }, { when: '2027-02', key: 'school', entry: 'last month*1.1' }, { when: '2027', key: 'school', entry: 500 }]);
    const file = open(b);
    expect(check(file)).toBeGreaterThan(1000);
    const tab = file.sheet('Planning')!;
    expect(tab.formula(3, columnOf(tab, 'What? *Pets*'))).toContain('"=What~? ~*Pets~*"');
  });

  it('writes a number where a rule looks back further than there are months', () => {
    const tab = open(enter(book, [{ when: '2027-01', key: 'fuel', entry: '2 years ago*1.5' }])).sheet('Planning')!;
    const at = [monthRow('2027-01'), columnOf(tab, 'Fuel')] as const;
    expect([tab.formula(...at), tab.number(...at)]).toEqual(['', 0]);
  });

  it('keeps a row in the month it was moved to, and marks what is still to decide', () => {
    const [a, b, c] = book.rows.filter((r) => rowMonth(r) === '2026-05');
    const some = { ...book, rows: [{ ...a, month: '2026-07' }, { ...b, category: undefined }, { ...c, category: '' }] };
    const tab = open(some).sheet('Bank rows')!;
    const at = (who: string) => [2, 3, 4].find((r) => tab.text(r, 4) === who)!;
    const moved = [2, 3, 4].find((r) => !tab.formula(r, 2))!;
    expect(fromSerial(tab.number(moved, 2)!)).toBe('2026-07-01');
    expect(tab.text(at(b.who), 9)).toBe('To decide');
    expect([2, 3, 4].map((r) => tab.text(r, 9))).toContain('');
  });

  it('looks for the category itself when its name has a sign in it that means something in a formula', () => {
    const [a, b, c] = book.rows;
    const some: Book = { ...emptyBook(), rows: [{ ...a, category: '?' }, { ...b, category: '>50 "gifts"' }, { ...c, category: '2' }], typed: { [rowMonth(a)]: { '# other': 1 } } };
    const tab = open(some).sheet('Planning')!;
    const formulaOf = (name: string) => tab.formula(3, columnOf(tab, name)).match(/\$I:\$I,(.*),'Bank rows'!\$B/)?.[1];
    expect([formulaOf('?'), formulaOf('>50 "gifts"')]).toEqual(['"=~?"', '"=>50 ""gifts"""']);
    expect(formulaOf('2')).toMatch(/^[B-D]\$2$/);
  });

  it('knows its own copies from ones that were changed in another program', () => {
    expect(madeFrom(made)).toBe('v7');
    expect(madeFrom(makeXlsx([{ name: 'Mine', rows: [] }], { program: 'Microsoft Excel', from: 'v7' }))).toBeNull();
    expect(madeFrom(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('copes with an empty book', () => {
    expect(open(emptyBook()).sheet('Bank rows')!.lastRow).toBe(1);
  });
});
