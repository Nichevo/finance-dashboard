import { describe, expect, it } from 'vitest';
import { bankFile, wiseZip } from '../sample/files';
import { fakeRows } from '../sample/world';
import { addStatement, categoryNames, checkAccount, checkWise, emptyBook, makeTxn, readBook, rowMonth, spent, writeBook, type Book } from './book';
import { COLUMNS, readFile } from './statements';
import type { FakeFile } from '../sample/files';

const rows = fakeRows('2026-10', '2026-12');
const add = (book: Book, f: FakeFile) => readFile(f.name, f.bytes).reduce((b, s) => addStatement(b, s, '2027-01-02T09:00:00Z').book, book);

describe('adding statements', () => {
  it('skips rows it has, however often the downloads overlap', () => {
    const first = bankFile(rows, 'card', '2026-10-01', '2026-11-30');
    const second = bankFile(rows, 'card', '2026-11-20', '2026-12-31');
    const one = add(emptyBook(), first);
    const [s] = readFile(second.name, second.bytes);
    const two = addStatement(one, s, '2027-01-02T09:00:00Z');
    const card = rows.filter((r) => r.kind === 'card');
    expect(two.book.rows.map((r) => r.raw)).toEqual(card.map((r) => r.raw));
    expect(two.known).toBe(card.filter((r) => r.date >= '2026-11-20' && r.date <= '2026-11-30').length);
    expect(two.rows.every((r) => r.file === second.name && r.category === undefined)).toBe(true);
    // The same file again adds nothing, and is remembered once.
    const again = addStatement(two.book, s, '2027-01-03T09:00:00Z');
    expect(again.rows).toEqual([]);
    expect(again.book.statements).toHaveLength(2);
  });

  it('keeps two purchases that look the same but have their own bank number', () => {
    const twin = (n: string) => ['2026/12/05', '2026/12/04', `20261205${n}`, 'DEBIT', '1', 'CORNER CAFE', '4.50'];
    const { rows: got } = addStatement(emptyBook(), { kind: 'card', file: 'x', account: '', rows: [twin('01'), twin('02'), twin('01')], problems: [] }, '');
    expect(got.map((r) => r.id)).toEqual(['card|2026120501|450', 'card|2026120502|450']);
  });

  it('counts a memo the bank changed later as the same row', () => {
    const raw = ['2026/12/05', '2026120501', 'D/C', '', 'Someone', 'Hello', '10.00'];
    const a = addStatement(emptyBook(), { kind: 'account', file: 'a', account: '', rows: [raw], problems: [] }, '');
    const b = addStatement(a.book, { kind: 'account', file: 'b', account: '', rows: [raw.with(5, 'Hello again')], problems: [] }, '');
    expect(b.rows).toEqual([]);
  });
});

describe('the bank’s own balance', () => {
  const file = (from: string, to: string) => bankFile(rows, 'account', from, to);

  it('adds up when nothing is missing', () => {
    const one = add(emptyBook(), file('2026-10-01', '2026-10-31'));
    expect(checkAccount(one)).toMatchObject({ compared: false, gaps: [] });
    const all = add(add(one, file('2026-10-29', '2026-11-30')), file('2026-11-30', '2026-12-31'));
    expect(checkAccount(all)).toMatchObject({ compared: true, asOf: '2026-12-31', gaps: [] });
  });

  it('shows where rows are missing, and by how much', () => {
    const missed = rows.filter((r) => r.kind === 'account' && r.date >= '2026-11-01' && r.date <= '2026-11-09');
    const book = add(add(emptyBook(), file('2026-10-01', '2026-10-31')), file('2026-11-10', '2026-12-31'));
    const gap = missed.reduce((n, r) => n + Number(r.raw[6]), 0);
    expect(checkAccount(book)!.gaps).toEqual([{ from: '2026-10-31', to: '2026-12-31', moved: Math.round(gap * 100) / 100 }]);
    // A download that covers the hole settles it.
    expect(checkAccount(add(book, file('2026-10-31', '2026-11-30')))!.gaps).toEqual([]);
  });

  it('notices a row that is in there twice', () => {
    const book = add(add(emptyBook(), file('2026-10-01', '2026-10-31')), file('2026-11-01', '2026-12-31'));
    const extra = { ...book.rows.find((r) => r.date === '2026-10-08')!, id: 'copy' };
    expect(checkAccount({ ...book, rows: [...book.rows, extra] })!.gaps).toEqual([{ from: '2026-10-31', to: '2026-12-31', moved: Math.round(-extra.amount * 100) / 100 }]);
  });
});

describe('Wise balances', () => {
  it('follow on from row to row', () => {
    const book = add(add(emptyBook(), wiseZip(rows, '2026-10-01', '2026-10-31')), wiseZip(rows, '2026-11-01', '2026-12-31'));
    expect(checkWise(book).map((c) => [c.currency, c.compared, c.gaps])).toEqual([['NZD', true, []], ['USD', true, []]]);
  });

  it('show a month that was never downloaded', () => {
    const book = add(add(emptyBook(), wiseZip(rows, '2026-10-01', '2026-10-31')), wiseZip(rows, '2026-12-01', '2026-12-31'));
    const missed = (c: string) => Math.round(rows.filter((r) => r.kind === 'wise' && r.date.startsWith('2026-11') && r.raw[4] === c).reduce((n, r) => n + Number(r.raw[3]), 0) * 100) / 100;
    expect(checkWise(book).map((c) => [c.currency, c.gaps])).toEqual([
      ['NZD', [{ from: '2026-10-19', to: '2026-12-02', moved: missed('NZD') }]],
      ['USD', [{ from: '2026-10-11', to: '2026-12-02', moved: missed('USD') }]],
    ]);
  });
});

describe('the master file', () => {
  it('comes back the same as it was saved', () => {
    let book = add(add(emptyBook(), bankFile(rows, 'card', '2026-10-01', '2026-12-31')), wiseZip(rows, '2026-10-01', '2026-12-31'));
    book = { ...book, rows: book.rows.map((r, i) => (i % 3 ? { ...r, category: i % 2 ? 'Groceries' : '', by: 'you' as const, ...(i % 5 ? {} : { month: '2026-09', sheetRow: 40 + i }) } : r)), forecast: { '2027-02': { groceries: 640 }, '2027-01': { groceries: 620, fuel: 150 } }, extra: { '2026-11': { groceries: -40 } }, typed: { '2026-10': { fuel: 0 } }, entered: { '2027-01': { groceries: 'last year*1.03' }, '2027': { groceries: 7000 } }, words: { '2027-01': { '# notes': 'New fridge' } }, changed: { '2027': { groceries: { was: null } } }, plan: [{ key: 'groceries', name: 'Groceries', income: false }, { key: '= left over', name: 'Left over', income: false, holds: 'total', adds: [], takes: ['groceries'] }] };
    const text = writeBook(book);
    expect(readBook(text)).toEqual(book);
    expect(JSON.parse(text).rows).toHaveLength(book.rows.length);
    // One line for each row and each month, so that people can read it and see what changed.
    expect(text).toContain('\n  "2027-01": {"groceries":620,"fuel":150},\n  "2027-02": {"groceries":640}\n },\n');
    expect(text.split('\n').filter((l) => l.startsWith('["card"') || l.startsWith('["wise"'))).toHaveLength(book.rows.length);
  });

  it('opens a file from the first version, whose plan could only have columns of bank rows', () => {
    const old = JSON.stringify({ version: 1, plan: [{ name: 'Salary', income: true }, { name: 'Groceries', income: false }], forecast: { '2027-01': { groceries: 600 } }, extra: {}, typed: {}, memoRules: [], rates: { bought: {}, rate: {} }, statements: [], rows: [] });
    const book = readBook(old);
    expect(book).toMatchObject({ version: 6, entered: {}, words: {}, changed: {} });
    expect(book.plan.map((c) => c.key)).toEqual(['salary', 'groceries', '= left over', '= all income', '= all spending']);
    expect(book.plan[2]).toMatchObject({ adds: ['salary'], takes: ['groceries'] });
  });

  it('explains a file it can’t use', () => {
    expect(() => readBook('{"rows": [')).toThrow(/backups folder/);
    expect(() => readBook('{"hello": 1}')).toThrow(/isn’t the tool’s master file/);
    expect(() => readBook('{"version": 8, "rows": []}')).toThrow(/newer version/);
  });
});

describe('small things', () => {
  it('counts money out as positive everywhere', () => {
    expect(spent(makeTxn('card', ['2026/12/05', '', '1', '', '', 'X', '4.50']))).toBe(4.5);
    expect(spent(makeTxn('account', ['2026/12/05', '1', '', '', 'X', '', '-4.50']))).toBe(4.5);
    expect(spent({ ...makeTxn('wise', COLUMNS.wise.map(() => '')), nzd: -7 })).toBe(7);
  });

  it('puts a row in its date’s month unless it was moved', () => {
    const t = makeTxn('card', ['2026/12/05', '', '1', '', '', 'X', '4.50']);
    expect(rowMonth(t)).toBe('2026-12');
    expect(rowMonth({ ...t, month: '2026-11' })).toBe('2026-11');
  });

  it('lists category names once, in the usual spelling', () => {
    const t = (category: string) => ({ ...makeTxn('card', ['2026/12/05', '', '1', '', '', 'X', '4.50']), category });
    expect(categoryNames([t('Gifts'), t('Groceries'), t('groceries'), t('Groceries'), t('')])).toEqual(['Groceries', 'Gifts']);
  });
});
