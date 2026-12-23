import { describe, expect, it } from 'vitest';
import { googleCopy, PLAN_COLUMNS } from '../sample/files';
import { fakeRows } from '../sample/world';
import { compareWithGoogle, evaluate } from './compare';
import { emptyBook, type Book } from './book';
import { bankTerms, readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { openWorkbook } from './xlsx';

const rows = fakeRows();
const load = (options = {}) => {
  const wb = openWorkbook(googleCopy(rows, options).bytes);
  return { wb, copy: readGoogleCopy(wb) };
};

describe('loading a copy of the Google sheet', () => {
  const { copy } = load();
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

  it('reads the memo table, the planning columns and the forecasts for the months ahead', () => {
    expect(copy.memoRules).toEqual([{ memo: 'LOAN - PRINCIPAL 0091', category: 'Loan' }, { memo: 'LOAN - INTEREST 0091', category: 'Loan interest' }]);
    expect(copy.plan).toEqual(PLAN_COLUMNS.map(([name, income]) => ({ name, income })));
    expect(Object.keys(copy.forecast)).toEqual(['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06']);
    expect(copy.forecast['2026-12'].groceries).toBe(620);
  });

  it('says so when there is no bank tab', () => {
    const wb = { names: ['A'], sheet: () => null };
    expect(() => readGoogleCopy(wb)).toThrow(/No bank tables/);
  });
});

describe('checking against Google', () => {
  const bookOf = (copy: ReturnType<typeof load>['copy']): Book => mergeGoogle(emptyBook(), copy, 'copy.xlsx', '').book;

  it('gets every planning total the same', () => {
    const { wb, copy } = load();
    const c = compareWithGoogle(bookOf(copy), wb, copy);
    expect(c.skipped).toBe(0);
    expect(c.months.map((m) => m.month)).toEqual(['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12', '2025-11', '2025-10']);
    expect(c.months.every((m) => m.checked === PLAN_COLUMNS.length && !m.differences.length)).toBe(true);
  });

  it('counts a row that was pasted twice once, and names the extra row', () => {
    const card = rows.filter((r) => r.kind === 'card');
    const i = card.findIndex((r) => r.date.startsWith('2026-05') && r.category === 'Groceries');
    const { wb, copy } = load({ doubled: [i] });
    expect(copy.doubles).toEqual([{ kind: 'card', id: expect.stringContaining('card|202605'), row: i + 3, firstRow: i + 2 }]);
    const c = compareWithGoogle(bookOf(copy), wb, copy);
    const off = c.months.flatMap((m) => m.differences);
    expect(off).toEqual([{ cell: 'C11', name: 'Groceries', month: '2026-05', google: expect.any(Number), tool: expect.any(Number), doubledRows: [i + 3] }]);
    expect(off[0].google - off[0].tool).toBeCloseTo(Number(card[i].raw[6]), 6);
  });

  it('shows a changed category as two differences without an excuse', () => {
    const { wb, copy } = load();
    const book = bookOf(copy);
    const i = book.rows.findIndex((r) => r.category === 'Fuel');
    const changed = { ...book, rows: book.rows.with(i, { ...book.rows[i], category: 'Hobbies' }) };
    const off = compareWithGoogle(changed, wb, copy).months.flatMap((m) => m.differences);
    expect(off.map((d) => [d.name, d.doubledRows])).toEqual([['Fuel', undefined], ['Hobbies', undefined]]);
  });
});

describe('reading planning formulas', () => {
  it('finds the bank parts and where their category and month are', () => {
    const f = "SUMPRODUCT(('My bank'!$I$2:$I$90=C$3)*('My bank'!$J$2:$J$90=$A8)*'My bank'!$H$2:$H$90)-C9";
    expect(bankTerms(f, 'My bank', (c) => (c < 15 ? 'card' : undefined))).toEqual([{ at: 0, length: f.length - 3, term: { kind: 'card', category: { row: 3, col: 3 }, month: { row: 8, col: 1 } } }]);
    expect(bankTerms(f, 'Other', () => 'card')).toEqual([]);
  });

  it('adds and subtracts, and gives up on anything else', () => {
    const cell = (r: number, c: number) => r * 100 + c;
    expect(evaluate('(5)+-(2)+B3-(-(1.5))', cell)).toBe(5 - 2 + 302 + 1.5);
    expect(evaluate('-75+(10)', cell)).toBe(-65);
    expect(evaluate('(5)*2', cell)).toBeNull();
    expect(evaluate('SUM(A1)', cell)).toBeNull();
  });
});
