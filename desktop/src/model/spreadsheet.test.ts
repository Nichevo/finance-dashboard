import { describe, expect, it } from 'vitest';
import { loadedBook, sheetCopy } from '../sample/loaded';
import { FAKE_SHARES, fakePrices } from '../sample/shares';
import { emptyBook, rowMonth, spent, type Book } from './book';
import { fromSerial, monthRange } from './dates';
import { figuresOf } from './figures';
import { number, parse, work, type ReadPart } from './formula';
import { addHolding, enterWorth, GROWTH } from './holdingEdit';
import { worthsOf } from './holdings';
import { makeXlsx } from './makeXlsx';
import { enter } from './planEdit';
import { readPrices, wantedPrices } from './prices';
import { shape } from './shape';
import { placeShares } from './sharesTab';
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
const details = wb.sheet('Breakdowns')!;

const find = (tab: Grid, is: (row: number, col: number, v: unknown) => boolean) => [...tab.cells()].find(([r, c, x]) => is(r, c, x.v))!;
const columnOf = (tab: Grid, name: string) => find(tab, (r, _, v) => r === 2 && v === name)[1];
const rowOf = (tab: Grid, label: string) => find(tab, (_, c, v) => c === 1 && v === label)[0];
const monthRow = (month: string) => find(planning, (r, c, v) => c === 1 && r > 2 && fromSerial(Number(v)).startsWith(month))[0];

/** What a formula comes to from what is in the other cells, as another program would work it out. */
function workOut(formula: string, tab: Grid, file: Workbook): number | undefined {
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
  const part: ReadPart = (text) => {
    const ifs = text.match(/^SUMIFS\('Bank rows'!\$H:\$H,'Bank rows'!\$I:\$I,(?:"=(.*?)"|(?:(\w+)!)?([A-Z]+)\$2)((?:,'Bank rows'!\$[A-Z]:\$[A-Z],(?:"[<>]=?"&)?\$[A-Z]\d+)+)\)/);
    if (ifs) {
      const name = (ifs[3] ? (ifs[2] ? file.sheet(ifs[2])! : tab).text(2, colNumber(ifs[3])) : ifs[1].replace(/~/g, '')).toLowerCase();
      const list = file.sheet('Bank rows')!;
      const rules = [...ifs[4].matchAll(/!\$([A-Z]):\$[A-Z],(?:"([<>]=?)"&)?\$([A-Z])(\d+)/g)].map(([, col, is = '=', c, r]) => ({ col: colNumber(col), is, to: tab.number(Number(r), colNumber(c))! }));
      const fits = (r: number) => rules.every(({ col, is, to }) => (is === '=' ? list.number(r, col) === to : is === '>' ? list.number(r, col)! > to : list.number(r, col)! <= to));
      let n = 0;
      for (let r = 2; r <= list.lastRow; r++) if (list.text(r, 9).toLowerCase() === name && fits(r)) n += list.number(r, 8)!;
      return { length: ifs[0].length, is: number(n) };
    }
    const fn = text.match(/^(SUM|AVERAGE)\(([^)]*)\)/);
    if (fn) return { length: fn[0].length, is: number(sum(cells(fn[2])) / (fn[1] === 'SUM' ? 1 : cells(fn[2]).length || 1)) };
    const one = text.match(/^(?:\w+!)?\$?[A-Z]+\$?\d+/)?.[0];
    return one ? { length: one.length, is: cells(one).length ? number(cells(one)[0]) : { is: 'cell', of: null, back: 0 } } : null;
  };
  // Dividing by nothing is the only thing that can go wrong in these.
  return work(parse(formula.replace(/^IFERROR\((.*),""\)$/, '$1'), part)!, () => undefined);
}

/** Works every formula out again, and gives back how many there are. */
function check(file: Workbook): number {
  let formulas = 0;
  for (const name of file.names.filter((n) => n !== 'Bank rows')) {
    const tab = file.sheet(name)!;
    for (const [r, c, x] of tab.cells()) {
      if (!x.f) continue;
      formulas++;
      expect([name, r, c, workOut(x.f, tab, file)]).toEqual([name, r, c, typeof x.v === 'number' ? expect.closeTo(x.v, 5) : undefined]);
    }
  }
  return formulas;
}

describe('the spreadsheet copy', () => {
  it('has tabs for the planning table, the years, what is behind the figures, the holdings and the rows', () => {
    expect(wb.names).toEqual(['Planning', 'Years', 'Breakdowns', 'Holdings', 'Returns', 'Bank rows', 'Notes', 'About this copy']);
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
    expect(planning.formula(...at('2026-06', 'Groceries'))).toMatch(new RegExp(`\\)-Breakdowns!${colLetters(columnOf(details, 'Cat food'))}${monthRow('2026-06')}$`));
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
    const empty = open(emptyBook());
    expect(empty.sheet('Bank rows')!.lastRow).toBe(1);
    expect(empty.names).toEqual(['Planning', 'Years', 'Bank rows', 'About this copy']);
  });
});

describe('what is behind the figures', () => {
  const f = figuresOf(book);
  const at = (name: string, month: string) => [monthRow(month), columnOf(details, name)] as const;
  const letter = (name: string) => colLetters(columnOf(details, name));

  it('is on a tab of its own, in the same rows as the planning table', () => {
    expect([...details.cells()].filter(([r, , x]) => r === 1 && x.v).map(([, , x]) => x.v)).toEqual(['Salary', 'Power', 'Groceries', 'Fuel', 'Pets']);
    expect(Array.from({ length: 5 }, (_, i) => details.text(2, i + 2))).toEqual(['In Planning', 'Raise', 'In Planning', 'Days', 'Price a unit']);
    for (const m of ['2025-10', '2026-11', '2028-12']) expect([m, details.number(monthRow(m), 1)]).toEqual([m, planning.number(monthRow(m), 1)]);
    const head = find(details, (r, _, v) => r === 1 && v === 'Power')[1];
    expect([details.formula(monthRow('2026-05'), head), details.number(monthRow('2026-05'), head)]).toEqual([`Planning!${colLetters(columnOf(planning, 'Power'))}${monthRow('2026-05')}`, f.at('2026-05', 'power')]);
    expect([0, 1, 2].map((i) => details.folds.get(head + i) ?? 0)).toEqual([0, 1, 1]);
  });

  it('has the numbers that were typed in, and formulas for the others', () => {
    const row = monthRow('2026-06');
    expect([details.formula(...at('Meter', '2026-06')), details.number(...at('Meter', '2026-06'))]).toEqual(['', f.at('2026-06', '# meter')]);
    expect(details.formula(...at('Units', '2026-06'))).toBe(`${letter('Meter')}${row}-${letter('Meter')}${row - 1}`);
    expect(details.formula(...at('Price a litre', '2026-06'))).toBe(`IF(${letter('Litres')}${row}>0,Planning!${colLetters(columnOf(planning, 'Fuel'))}${row}/${letter('Litres')}${row},"")`);
    expect(details.text(...at('Read by', '2026-06'))).toBe('Them');
    // Nothing yet is no 0.
    expect([details.formula(...at('Price a litre', '2027-06')), details.value(...at('Price a litre', '2027-06'))]).toEqual([expect.stringMatching(/^IF\(/), '']);
  });

  it('writes each of them the way that you see it in the tool', () => {
    expect(['Price a unit', 'Price a day', 'Meter', 'Litres', 'Raise'].map((name) => details.format(...at(name, '2026-04')))).toEqual(['"$"#,##0.0000', '"$"#,##0.00', '#,##0', '#,##0.0', '0.0%']);
  });

  it('is what the forecasts look at', () => {
    expect(planning.formula(monthRow('2028-02'), columnOf(planning, 'Power'))).toBe(`Breakdowns!${letter('Bill')}${monthRow('2028-02')}`);
    const salary = colLetters(columnOf(planning, 'Salary'));
    const above = `${salary}${monthRow('2028-04') - 1}`;
    expect(planning.formula(monthRow('2028-04'), columnOf(planning, 'Salary'))).toBe(`${above}+${above}*Breakdowns!${letter('Raise')}${monthRow('2028-04')}`);
  });

  it('can look at what everything is worth, and at the year before', () => {
    const b = enter(book, [{ when: '2027-03', key: 'loan interest', entry: 'if([$ house loan] last month < 0, 12 months of [loan]/24, average 3)' }]);
    const file = open(b);
    const tab = file.sheet('Planning')!;
    const [row, column] = [monthRow('2027-03'), columnOf(tab, 'Loan interest')];
    const [own, loan] = [colLetters(column), colLetters(columnOf(tab, 'Loan'))];
    // The tab with the holdings has one more row at the top, so that this is the month before.
    expect(tab.formula(row, column)).toMatch(new RegExp(`^IF\\(Holdings![A-Z]+${row}<0,SUM\\(${loan}${row - 11}:${loan}${row}\\)/24,AVERAGE\\(${own}${row - 3}:${own}${row - 1}\\)\\)$`));
  });
});

describe('the holdings in it', () => {
  const w = worthsOf(book);
  const one = (name: string) => book.holdings.find((h) => h.name === name)!;
  const tab = wb.sheet('Holdings')!;
  const blockAt = (t: Grid, name: string) => find(t, (r, _, v) => r === 1 && v === name)[1];
  /** The column with this heading in a block. */
  const columnIn = (t: Grid, block: string, name: string) => {
    for (let c = blockAt(t, block); ; c++) if (t.text(2, c) === name) return c;
  };
  const rowFor = (t: Grid, month: string) => find(t, (r, c, v) => c === 1 && r > 3 && fromSerial(Number(v)).startsWith(month))[0];
  const cellOf = (t: Grid, block: string, name: string, month: string) => {
    const [row, col] = [rowFor(t, month), columnIn(t, block, name)];
    return { row, letter: colLetters(col), v: t.number(row, col), f: t.formula(row, col) };
  };
  const planned = (name: string, month: string) => `Planning!${colLetters(columnOf(planning, name))}${monthRow(month)}`;

  it('have the same values, with a formula wherever one goes on from another', () => {
    for (const m of w.months) expect([m, cellOf(tab, 'Totals', 'Wealth', m).v]).toEqual([m, expect.closeTo(w.of(book.holdings.filter((h) => h.is !== 'apart' && h.is !== 'rate')).worth(m)!, 6)]);
    const fund = cellOf(tab, 'Investments', 'Index fund', '2026-11');
    expect([fund.v, fund.f]).toEqual([w.at('2026-11', '$ index fund'), '']);
    // Typed as an amount in another currency.
    const shares = cellOf(tab, 'Investments', 'US shares', '2026-11');
    expect(shares.f).toMatch(new RegExp(`^[\\d.]+/${cellOf(tab, 'Exchange rates', 'USD', '2026-11').letter}${shares.row}$`));
    const next = cellOf(tab, 'Investments', 'Index fund', '2027-05');
    const above = `${next.letter}${next.row - 1}`;
    expect(next.f).toBe(`${above}+${above}*${next.letter}$3/12+${planned('Index fund', '2027-05')}+${planned('Fund from work', '2027-05')}`);
    // What is paid off after the day of the values is in those of the month after.
    const loan = cellOf(tab, 'Loans and cards', 'House loan', '2027-05');
    expect(loan.f).toBe(`${loan.letter}${loan.row - 1}+${planned('Loan', '2027-04')}`);
    expect([tab.number(3, columnIn(tab, 'Investments', 'Index fund')), tab.text(3, 1)]).toEqual([0.072, 'Expected a year']);
    expect([fromSerial(tab.number(rowFor(tab, '2025-11'), 2)!), tab.formula(rowFor(tab, '2025-11'), 2), tab.formula(rowFor(tab, '2026-11'), 2)]).toEqual(['2025-11-19', '', `A${rowFor(tab, '2026-11')}+20`]);
  });

  it('have what was paid in up to the day of the values, from the bank rows of those days', () => {
    for (const name of ['Index fund', 'Retirement fund', 'US shares']) {
      for (const m of w.months) expect([name, m, cellOf(tab, 'Paid in so far', name, m).v]).toEqual([name, m, expect.closeTo(w.of([one(name)]).added(null, m), 6)]);
    }
    const [from, later, ahead] = ['2025-10', '2026-06', '2027-05'].map((m) => cellOf(tab, 'Paid in so far', 'Index fund', m));
    expect(from.f).toBe(`${cellOf(tab, 'Investments', 'Index fund', '2025-10').letter}${from.row}`);
    expect(later.f).toBe(`${later.letter}${later.row - 1}+SUMIFS('Bank rows'!$H:$H,'Bank rows'!$I:$I,Planning!${colLetters(columnOf(planning, 'Index fund'))}$2,'Bank rows'!$A:$A,">"&$B${later.row - 1},'Bank rows'!$A:$A,"<="&$B${later.row})+${planned('Fund from work', '2026-06')}`);
    expect(ahead.f).toBe(`${ahead.letter}${ahead.row - 1}+${planned('Index fund', '2027-05')}+${planned('Fund from work', '2027-05')}`);
    const [worth, paid, gain] = [cellOf(tab, 'Investments', 'Total', '2026-12'), cellOf(tab, 'Paid in so far', 'Total', '2026-12'), cellOf(tab, 'Paid in so far', 'Gain', '2026-12')];
    expect([gain.f, gain.v]).toEqual([`${worth.letter}${worth.row}-${paid.letter}${paid.row}`, expect.closeTo(worth.v! - paid.v!, 6)]);
  });

  it('have their returns by year on a tab of their own', () => {
    const returns = wb.sheet('Returns')!;
    const at = (label: string, name: string) => returns.get(rowOf(returns, label), columnOf(returns, name))?.v;
    const fund = w.of([one('Index fund')]);
    expect([at('2026', 'Index fund'), at('Return a year, so far', 'Index fund')]).toEqual([fund.earned('2025-12', '2026-12')!.rate, fund.earned(null, '2026-12')!.rate]);
    expect(at('Gain so far', 'All of them')).toBeCloseTo(w.of(book.holdings.filter((h) => h.is === 'investment')).growth(null, '2026-12'), 6);
    expect([at('Return, last 12 months', 'House loan'), at('Paid in so far', 'House loan')]).toEqual([w.of([one('House loan')]).earned('2025-12', '2026-12')!.rate, undefined]);
    // Halfway through a year, that year is only about its months so far.
    const some = { ...book, worth: Object.fromEntries(Object.entries(book.worth).filter(([m]) => m <= '2026-08')) };
    expect(rowOf(open(some).sheet('Returns')!, '2026 so far')).toBeGreaterThan(0);
  });

  it('fold away when they are hidden in the tool', () => {
    for (const block of ['Investments', 'Paid in so far']) {
      const at = columnIn(tab, block, 'Old fund');
      expect([tab.hidden.has(at), tab.folds.get(at), tab.folds.get(at + 1), tab.folds.get(blockAt(tab, block)) ?? 0]).toEqual([true, 2, 1, 0]);
    }
  });

  it('are still right with what was typed in here, and with money that went both ways', () => {
    const more = (date: string, category: string, amount: number) => ({ ...book.rows.find((r) => r.kind === 'account')!, id: `${date}${category}`, date, category, amount: -amount, month: undefined });
    let b: Book = { ...book, rows: [...book.rows, more('2026-05-25', 'Index fund', 400), more('2026-08-03', 'Index fund', -250)], typed: { ...book.typed, '2026-03': { ...book.typed['2026-03'], 'index fund': 75 } }, extra: { ...book.extra, '2026-04': { ...book.extra['2026-04'], 'index fund': 30 } } };
    b = addHolding(b, { name: 'Gold', is: 'investment', paid: ['gifts', 'dividends'], plus: 15 }).book;
    b = enterWorth(b, [
      { when: '2026-07', key: '$ gold', entry: 900 }, { when: '2026-10', key: '$ gold', entry: '500+450' }, { when: GROWTH, key: '$ gold', entry: 0.04 },
      { when: '2026-09', key: '$ index fund', entry: null }, { when: '2027-03', key: '$ index fund', entry: 40000 }, { when: '2027-04', key: '$ us shares', entry: '7000/usd' },
    ], '2026-12-24');
    const file = open(b);
    expect(check(file)).toBeGreaterThan(1500);
    const [now, t] = [worthsOf(b), file.sheet('Holdings')!];
    expect([cellOf(t, 'Investments', 'Gold', '2026-10').f, cellOf(t, 'Investments', 'Index fund', '2026-09').f]).toEqual(['500+450', expect.stringMatching(/^G\d+\+G\d+\*G\$3\/12\+Planning!/)]);
    expect([cellOf(t, 'Investments', 'Index fund', '2027-03').v, cellOf(t, 'Investments', 'US shares', '2027-04').f]).toEqual([40000, expect.stringMatching(/^7000\/[A-Z]+\d+$/)]);
    for (const key of ['$ gold', '$ index fund']) {
      const h = b.holdings.find((x) => x.key === key)!;
      for (const m of now.months.filter((x) => now.at(x, key) !== undefined)) expect([key, m, cellOf(t, 'Paid in so far', h.name, m).v]).toEqual([key, m, expect.closeTo(now.of([h]).added(null, m), 6)]);
    }
  });
});

describe('the shares in it', () => {
  const { shares } = placeShares(book, FAKE_SHARES);
  const withThem: Book = { ...book, shares };
  const prices = readPrices(fakePrices(wantedPrices(withThem, null).symbols.filter((s) => s !== 'QZZX'), new Date(2026, 11, 22, 12)))!;
  const file = openWorkbook(spreadsheetOf(withThem, 'v7', NOW, prices));
  const tab = file.sheet('Shares')!;

  it('works out what each of them is worth, and each holding', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((c) => tab.text(1, c))).toEqual(['In', 'Name', 'Symbol', 'Units', 'Price on 22 December 2026', 'Currency', 'One NZ$ buys', 'Worth (NZ$)']);
    for (const row of [2, 3, 4, 6]) expect(workOut(tab.get(row, 8)!.f!, tab, file)).toBeCloseTo(tab.number(row, 8)!, 8);
    // One without a price stays empty, for you to type it in.
    expect([tab.text(5, 3), tab.get(5, 5), tab.get(5, 8)]).toEqual(['QZZX', undefined, undefined]);
    expect([tab.text(8, 1), tab.get(8, 8)!.f, tab.text(9, 1), tab.get(9, 8)!.f]).toEqual(['Index fund', 'SUMIF(A$2:A$6,A8,H$2:H$6)', 'US shares', 'SUMIF(A$2:A$6,A9,H$2:H$6)']);
    expect(tab.number(8, 8)).toBeCloseTo(tab.number(2, 8)! + tab.number(3, 8)!, 8);
  });

  it('has them without prices as well, and no tab when there are none', () => {
    const bare = open(withThem).sheet('Shares')!;
    expect([bare.text(1, 5), bare.number(2, 4), bare.get(2, 5)]).toEqual(['Price', 4200, undefined]);
    expect(wb.sheet('Shares')).toBeNull();
  });
});
