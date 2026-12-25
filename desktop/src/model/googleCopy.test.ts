import { describe, expect, it } from 'vitest';
import { BUDGETS, DETAILS, googleCopy, PLAN_COLUMNS, planCell } from '../sample/files';
import { fakeRows } from '../sample/world';
import { loadedBook as bookOf, sheetCopy as load, TODAY } from '../sample/loaded';
import { compareWithGoogle, type Difference } from './compare';
import type { Book } from './book';
import { readGoogleCopy, type GoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { besidesParts } from './entry';
import { figuresOf } from './figures';
import { mainOf } from './planColumns';
import { bankTerms, withoutBank } from './planFormula';
import { addUp, total } from './totals';
import { colNumber, openWorkbook } from './xlsx';

const rows = fakeRows();
/** What is different in Google, without what only follows from something else. */
const causes = (book: Book, copy: GoogleCopy): Difference[] => compareWithGoogle(book, copy).months.flatMap((m) => m.differences).filter((d) => !d.follows);

describe('loading a copy of the Google sheet', () => {
  const copy = load();
  const before = rows.filter((r) => r.date < '2026-12-01');

  it('finds the three tables by the banks’ own column names', () => {
    expect(copy.tab).toBe('Bank');
    for (const kind of ['card', 'account', 'wise'] as const) expect(copy.rows.filter((r) => r.kind === kind)).toHaveLength(before.filter((r) => r.kind === kind).length);
    expect(copy.blocks.card).toMatchObject({ first: 2, nextRow: before.filter((r) => r.kind === 'card').length + 2 });
    expect(copy.blocks.card!.roles.slice(7)).toEqual(['category', 'month', 'balance', 'year']);
    expect(copy.blocks.account!.roles.slice(7)).toEqual(['category', 'month', 'week', 'details', 'balance', 'year']);
    expect(copy.blocks.wise!.roles.slice(0, 5)).toEqual(['month', 'category', 'nzd', 'rate:USD', 'rateKey']);
  });

  it('keeps each row’s category, and turns cells back into the file’s own text', () => {
    const want = new Map(before.map((r) => [r.kind + r.raw[r.kind === 'account' ? 1 : r.kind === 'card' ? 2 : 0] + r.raw[r.kind === 'wise' ? 4 : 0], r]));
    for (const t of copy.rows) {
      const w = want.get(t.kind + t.raw[t.kind === 'account' ? 1 : t.kind === 'card' ? 2 : 0] + t.raw[t.kind === 'wise' ? 4 : 0])!;
      expect(t.category).toBe(w.category);
      expect(t.date).toBe(w.date);
      expect(t.raw.slice(0, 2)).toEqual(w.raw.slice(0, 2));
    }
  });

  it('reads the memo table', () => {
    expect(copy.memoRules).toEqual([{ memo: 'LOAN - PRINCIPAL 0091', category: 'Loan' }, { memo: 'LOAN - INTEREST 0091', category: 'Loan interest' }]);
  });

  it('says so when there is no bank tab', () => {
    const wb = { names: ['A'], hidden: new Set<string>(), sheet: () => null };
    expect(() => readGoogleCopy(wb, TODAY)).toThrow(/No bank tables/);
  });
});

describe('the planning tab', () => {
  const { planning } = load();
  const column = (name: string) => planning.plan.find((c) => c.name === name)!;

  it('has every column in the sheet’s order, and knows what each of them holds', () => {
    expect(mainOf(planning.plan).map((c) => c.name)).toEqual(PLAN_COLUMNS.map((c) => c.name));
    for (const c of PLAN_COLUMNS) expect([c.name, column(c.name).holds, column(c.name).income]).toEqual([c.name, c.is === 'bank' || c.is === 'income' ? undefined : c.is, c.is === 'income']);
  });

  it('knows what the totals add up, and which columns fold away under them', () => {
    expect(column('Food')).toEqual({ key: '= food', name: 'Food', income: false, holds: 'total', adds: ['groceries', 'lunches'] });
    expect(column('Loan costs')).toMatchObject({ under: '= home', adds: ['loan', 'loan interest'] });
    expect(column('Loan').under).toBe('= loan costs');
    expect(column('Gift notes')).toMatchObject({ key: '# gift notes', under: '= life' });
    expect(column('Left over')).toMatchObject({ adds: ['salary'], takes: ['= home', '= food', '= car', '= fun', '= life', '= savings', '# one-off costs'] });
    expect(column('Must-haves')).toMatchObject({ under: '= all spending' });
    expect(['Salary', 'One-off costs', 'Comment', 'Left over'].map((n) => column(n).under)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('reads what the months ahead are filled with: numbers, sums, and rules that look back', () => {
    const { entered } = planning;
    expect(Object.keys(entered).filter((w) => w > '2026-11' && w.length > 4)).toHaveLength(25);
    expect(entered['2027-05']).toMatchObject({ salary: 'last month', power: 'last year', 'loan interest': 'average 3', groceries: 'average 12', lunches: '12*15+40', parking: 20 });
    expect(entered['2027-04'].salary).toBe('6350*2');
    expect(planning.words['2027-02']).toEqual({ '# comment': 'New fridge' });
    expect(planning.typed['2026-03']).toEqual({ '# car service': 240, '# bonus saver': 150, '# fund from work': 120 });
  });

  it('reads the budgets, and not the rows that only compare', () => {
    for (const [year, amounts] of Object.entries(BUDGETS)) {
      const names = new Map(planning.plan.map((c) => [c.key, c.name]));
      expect(Object.fromEntries(Object.entries(planning.entered[year]).map(([k, v]) => [names.get(k), v]))).toEqual(amounts);
    }
  });

  it('remembers where everything is', () => {
    const { place } = planning;
    expect(place).toMatchObject({ tab: 'Plan', over: '2026-11' });
    expect(planCell('Groceries', '2027-01')).toBe('S19');
    expect([place!.columns.groceries, place!.rows['2027-01']]).toEqual([19, 19]);
    expect(place!.rows['2027']).toBe(place!.rows['2026'] + 1);
  });
});

describe('numbers typed into the planning tab', () => {
  /** What is typed in for categories, without the columns that are always typed in. */
  const typedIn = (list: Book['typed']) => Object.fromEntries(Object.entries(list).flatMap(([m, cells]) => {
    const some = Object.entries(cells).filter(([k]) => !k.startsWith('#'));
    return some.length ? [[m, Object.fromEntries(some)]] : [];
  }));

  it('keeps what a formula adds to the bank rows, by month: another column goes by its name', () => {
    const { extra, typed } = load().planning;
    expect(Object.keys(extra)).toHaveLength(14);
    expect(extra['2026-11']).toEqual({ groceries: '-[# cat food]', pets: '[# cat food]' });
    expect(typedIn(typed)).toEqual({});
  });

  it('counts a figure that was typed over the formula instead of the bank rows', () => {
    const copy = load({ typed: { 'Fuel|2026-05': 12.5, 'Holidays|2026-06': 0 } });
    // Nothing was spent on holidays that month, so a typed 0 says nothing.
    expect(typedIn(copy.planning.typed)).toEqual({ '2026-05': { fuel: 12.5 } });
    const book = bookOf(copy);
    const [totals, f] = [addUp(book.rows), figuresOf(book)];
    const fuel = { key: 'fuel', name: 'Fuel', income: false };
    expect(total(totals, fuel, '2026-05')).toBeGreaterThan(12.5);
    expect(f.at('2026-05', 'fuel')).toBe(12.5);
    expect(f.at('2026-06', 'fuel')).toBe(total(totals, fuel, '2026-06'));
  });

  it('takes an empty cell above a column’s first formula for nothing, and one below it for a mistake', () => {
    const copy = load({ typed: { 'Fuel|2025-10': null, 'Fuel|2026-05': null, 'Holidays|2026-06': null } });
    expect(typedIn(copy.planning.typed)).toEqual({ '2025-10': { fuel: 0 } });
    expect(causes(bookOf(copy), copy)).toEqual([{ cell: planCell('Fuel', '2026-05'), name: 'Fuel', month: '2026-05', google: null, tool: expect.any(Number) }]);
  });

  it('forgets them once the sheet doesn’t have them any more', () => {
    const before = bookOf(load({ typed: { 'Fuel|2026-05': 12.5 } }));
    expect(typedIn(mergeGoogle(before, load(), 'copy.xlsx', '').book.typed)).toEqual({});
  });
});

describe('checking against Google', () => {
  it('gets every figure the same: categories, totals and forecasts', () => {
    const copy = load();
    const c = compareWithGoogle(bookOf(copy), copy);
    expect(c.unread).toEqual([]);
    expect(c.months).toHaveLength(39);
    expect(c.months[0].month).toBe('2028-12');
    expect(c.months.flatMap((m) => m.differences)).toEqual([]);
    const bankAndTotals = PLAN_COLUMNS.filter((x) => x.is !== 'typed' && x.is !== 'words').length;
    const workedOut = DETAILS.filter((d) => ['Units', 'Bill', 'Price a litre'].includes(d.name)).length;
    expect(c.months.find((m) => m.month === '2026-11')!.checked).toBe(bankAndTotals + workedOut);
  });

  it('counts a row that was pasted twice once, and names the extra row', () => {
    const card = rows.filter((r) => r.kind === 'card');
    const i = card.findIndex((r) => r.date.startsWith('2026-05') && r.category === 'Groceries');
    const copy = load({ doubled: [i] });
    expect(copy.doubles).toEqual([{ kind: 'card', id: expect.stringContaining('card|202605'), row: i + 3, firstRow: i + 2 }]);
    const off = causes(bookOf(copy), copy);
    expect(off).toEqual([{ cell: planCell('Groceries', '2026-05'), name: 'Groceries', month: '2026-05', google: expect.any(Number), tool: expect.any(Number), doubledRows: [i + 3] }]);
    expect(off[0].google! - off[0].tool).toBeCloseTo(Number(card[i].raw[6]), 6);
  });

  it('tells what only follows from another figure: totals over it, and forecasts that look back at it', () => {
    const card = rows.filter((r) => r.kind === 'card');
    const copy = load({ doubled: [card.findIndex((r) => r.date.startsWith('2026-05') && r.category === 'Groceries')] });
    const after = compareWithGoogle(bookOf(copy), copy).months.flatMap((m) => m.differences).filter((d) => d.follows);
    expect(after.filter((d) => d.month === '2026-05').map((d) => d.name).sort()).toEqual(['All spending', 'Food', 'Left over', 'Must-haves']);
    // The average of the last twelve months still has May in it for December.
    expect(after.some((d) => d.month === '2026-12' && d.name === 'Groceries')).toBe(true);
  });

  it('finds a total whose formula slipped', () => {
    const copy = load({ slip: '2027-01' });
    expect(causes(bookOf(copy), copy)).toEqual([{ cell: planCell('All spending', '2027-01'), name: 'All spending', month: '2027-01', google: expect.any(Number), tool: expect.any(Number), odd: planCell('All spending', '2026-12') }]);
  });

  describe('what is behind the figures', () => {
    /** The sheet with another number in some cells, and still the same formulas. */
    const withNumbers = (cells: Record<string, (n: number) => number>) => {
      const wb = openWorkbook(googleCopy(rows).bytes);
      const plan = wb.sheet('Plan')!;
      for (const [cell, other] of Object.entries(cells)) {
        const [, letters, row] = cell.match(/^([A-Z]+)(\d+)$/)!;
        const had = plan.get(Number(row), colNumber(letters))!;
        plan.set(Number(row), colNumber(letters), { ...had, v: other(had.v as number) });
      }
      const copy = readGoogleCopy(wb, TODAY);
      return compareWithGoogle(bookOf(copy), copy).months.flatMap((m) => m.differences);
    };

    it('has to be the same to the last digit, because it can be a price or a rate', () => {
      expect(withNumbers({ [planCell('Fuel', '2026-08')]: (n) => n + 0.004 })).toEqual([]);
      const off = withNumbers({ [planCell('Price a litre', '2026-08')]: (n) => n + 0.004 });
      expect(off).toEqual([{ cell: planCell('Price a litre', '2026-08'), name: 'Price a litre (Fuel)', detail: { year: 'average', sign: '$', digits: 2 }, month: '2026-08', google: expect.any(Number), tool: expect.any(Number) }]);
      expect(off[0].google! - off[0].tool).toBeCloseTo(0.004, 9);
    });

    it('explains the figures that are worked out from it', () => {
      const off = withNumbers({ [planCell('Units', '2028-02')]: (n) => n + 100, [planCell('Bill', '2028-02')]: (n) => n + 30.12, [planCell('Power', '2028-02')]: (n) => n + 30.12, [planCell('Home', '2028-02')]: (n) => n + 30.12 });
      expect(off.map((d) => [d.name, !!d.follows]).sort()).toEqual([['Bill (Power)', true], ['Home', true], ['Power', true], ['Units (Power)', false]]);
      // A slip in the bill itself explains the forecast for power, and not the units that the bill looks at.
      const bill = withNumbers({ [planCell('Bill', '2028-02')]: (n) => n + 5, [planCell('Power', '2028-02')]: (n) => n + 5, [planCell('Units', '2028-02')]: (n) => n + 1 });
      expect(bill.map((d) => [d.name, !!d.follows]).sort()).toEqual([['Bill (Power)', true], ['Power', true], ['Units (Power)', false]]);
      expect(withNumbers({ [planCell('Bill', '2028-02')]: (n) => n + 5 }).map((d) => [d.name, d.follows])).toEqual([['Bill (Power)', undefined]]);
    });
  });

  it('counts money paid by card as money out of an income column, and says that the sheet doesn’t', () => {
    const i = rows.findIndex((r) => r.kind === 'card' && r.date.startsWith('2026-05'));
    const copy = load({}, rows.with(i, { ...rows[i], category: 'Salary' }));
    const [off, ...more] = causes(bookOf(copy), copy);
    expect(more).toEqual([]);
    expect(off).toMatchObject({ cell: planCell('Salary', '2026-05'), name: 'Salary', paidByCard: true });
    expect(off.tool).toBeCloseTo(12400 - Number(rows[i].raw[6]), 6);
  });

  it('shows a changed category as two differences without an excuse', () => {
    const copy = load();
    const book = bookOf(copy);
    const i = book.rows.findIndex((r) => r.category === 'Fuel');
    const changed = { ...book, rows: book.rows.with(i, { ...book.rows[i], category: 'Hobbies' }) };
    expect(causes(changed, copy).map((d) => [d.name, d.doubledRows, d.paidByCard])).toEqual([['Fuel', undefined, undefined], ['Hobbies', undefined, undefined]]);
  });
});

describe('reading planning formulas', () => {
  const f = "SUMPRODUCT(('My bank'!$I$2:$I$90=C$3)*('My bank'!$J$2:$J$90=$A8)*'My bank'!$H$2:$H$90)-C9";
  const terms = bankTerms(f, 'My bank', (c) => (c < 15 ? 'card' : undefined));
  const cell = (r: number, c: number) => r * 100 + c;

  it('finds the bank parts and where their category and month are', () => {
    expect(terms).toEqual([{ at: 0, length: f.length - 3, term: { kind: 'card', category: { row: 3, col: 3 }, month: { row: 8, col: 1 } } }]);
    expect(bankTerms(f, 'Other', () => 'card')).toEqual([]);
  });

  it('keeps what else is in them, with a sign for each bank part', () => {
    expect(withoutBank(f, terms)).toBe('{0}-C9');
    const besides = (formula: string, keyAt: (col: number) => string | undefined = () => undefined) => besidesParts(formula, 8, cell, keyAt);
    expect(besides('{0}-C9')).toBe(-903);
    expect(besides('{0}+-{1}')).toBe(0);
    expect(besides('{0}+(5)+-(2)+B3')).toBe(5 - 2 + 302);
    // Another column of the same month goes by its name, and one of another month by what it has.
    expect(besides('{0}-(D8+4)', (c) => (c === 4 ? '# dog' : undefined))).toBe('-[# dog] - 4');
    expect(besides('{0}-D9', (c) => (c === 4 ? '# dog' : undefined))).toBe(-904);
  });

  it('gives up when they do more with it than adding it up', () => {
    for (const formula of ['{0}*2', '{0}/C9', 'SUM({0})', 'ROUND({0},0)']) expect(besidesParts(formula, 8, cell, () => undefined)).toBeNull();
  });
});
