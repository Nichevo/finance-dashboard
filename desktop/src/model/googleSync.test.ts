import { describe, expect, it } from 'vitest';
import { googleCopy, statementFolder } from '../sample/files';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { addStatement, emptyBook, makeTxn, type Book, type Txn } from './book';
import { readGoogleCopy } from './googleCopy';
import { copyForGoogle, markPasted, mergeGoogle, readyForGoogle, roomAt, waiting, workingMonth } from './googleSync';
import { KINDS, readFile } from './statements';
import { colNumber, openWorkbook, type Grid, type Workbook } from './xlsx';

const all = fakeRows();
const want = new Map(all.map((r) => [makeTxn(r.kind, r.raw).id, r.category]));
const open = () => openWorkbook(googleCopy(all).bytes);
const load = (book: Book, wb: Workbook, now = '2027-01-02T09:00:00Z') => mergeGoogle(book, readGoogleCopy(wb, now), 'copy.xlsx', now);
const addAll = (book: Book) => statementFolder(all).flatMap((f) => readFile(f.name, f.bytes)).reduce((b, s) => addStatement(b, s, '2027-01-02T09:05:00Z').book, book);
const settle = (book: Book): Book => ({ ...book, rows: book.rows.map((r) => (r.category === undefined ? { ...r, category: want.get(r.id)!, by: 'you' as const } : r)) });

/** What Google does with pasted text: dates and numbers become numbers, and an apostrophe keeps a cell as text. */
function paste(grid: Grid, cell: string, text: string) {
  const [, letters, first] = cell.match(/^([A-Z]+)(\d+)$/)!;
  text.split('\n').forEach((line, r) =>
    line.split('\t').forEach((v, c) => {
      const row = Number(first) + r;
      const col = colNumber(letters) + c;
      const date = v.match(/^(\d{4})\/(\d\d)\/(\d\d)(?: (\d\d):(\d\d):(\d\d))?$/);
      if (v === '') return;
      if (v.startsWith('=')) grid.set(row, col, { f: v.slice(1) });
      else if (v.startsWith("'")) grid.set(row, col, { v: v.slice(1) });
      else if (date) grid.set(row, col, { v: Date.UTC(+date[1], +date[2] - 1, +date[3], +(date[4] ?? 0), +(date[5] ?? 0), +(date[6] ?? 0)) / 86400000 + 25569 });
      else grid.set(row, col, { v: /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v });
    }),
  );
}

describe('loading a fresh copy of the sheet', () => {
  it('takes in every row the first time', () => {
    const m = load(emptyBook(), open());
    expect(m.added).toBe(all.filter((r) => r.date < '2026-12-01').length);
    expect(m.changed).toEqual([]);
    expect(m.book.rows.every((r) => r.sheetRow && r.by === 'google')).toBe(true);
    expect(m.book.google).toMatchObject({ tab: 'Bank', file: 'copy.xlsx', loaded: '2027-01-02T09:00:00Z' });
  });

  it('changes nothing the second time, and keeps rows that are only in the tool', () => {
    const book = settle(addAll(load(emptyBook(), open()).book));
    const again = load(book, open(), '2027-01-03T09:00:00Z');
    expect(again).toMatchObject({ added: 0, changed: [], gone: 0 });
    expect(new Set(again.book.rows.map((r) => r.id))).toEqual(new Set(book.rows.map((r) => r.id)));
    const dollars = (b: Book) => new Map(b.rows.map((r) => [r.id, r.nzd]));
    for (const [id, nzd] of dollars(again.book)) expect(nzd ?? 0).toBeCloseTo(dollars(book).get(id) ?? 0, 9);
  });

  it('lets the sheet win where they differ, and says what changed', () => {
    const first = load(emptyBook(), open()).book;
    const i = first.rows.findIndex((r) => r.category === 'Fuel');
    const mine: Txn = { ...first.rows[i], category: 'Hobbies', by: 'you' };
    const m = load({ ...first, rows: first.rows.with(i, mine) }, open());
    expect(m.changed).toEqual([{ row: expect.objectContaining({ id: mine.id, category: 'Fuel', by: 'google' }), was: 'Hobbies' }]);
  });

  it('notices rows that were in the sheet and aren’t any more', () => {
    const book = settle(addAll(load(emptyBook(), open()).book));
    const pasted = markPasted(book, 'card');
    const again = load(pasted, open());
    expect(again.gone).toBe(readyForGoogle(book, 'card').length);
    expect(readyForGoogle(again.book, 'card')).toHaveLength(again.gone);
  });

  it('keeps old forecasts after their month closes', () => {
    const first = load(emptyBook(), open()).book;
    const older = { ...first, forecast: { ...first.forecast, '2026-11': { groceries: 600 } } };
    expect(load(older, open()).book.forecast).toMatchObject({ '2026-11': { groceries: 600 }, '2026-12': { lunches: 220 } });
  });

  it('takes what is behind the figures from the sheet in every month', () => {
    const first = load(emptyBook(), open()).book;
    const older = { ...first, forecast: { ...first.forecast, '2026-05': { groceries: 600, '# days': 99 }, '2025-09': { groceries: 580, '# days': 98 } } };
    const { forecast } = load(older, open()).book;
    expect([forecast['2026-05'].groceries, forecast['2026-05']['# days'], forecast['2026-05']['# bill']]).toEqual([600, 31, first.forecast['2026-05']['# bill']]);
    // There is no such month in the sheet.
    expect(forecast['2025-09']).toEqual({ groceries: 580 });
  });
});

describe('copy for Google', () => {
  const book = settle(addAll(load(emptyBook(), open()).book));

  it('has a cell for every column of the table, and starts at the first empty row', () => {
    for (const kind of KINDS) {
      const p = copyForGoogle(book, kind)!;
      const block = book.google!.blocks[kind]!;
      expect(p.rows).toBe(all.filter((r) => r.kind === kind && r.date >= '2026-12-01').length);
      expect(p.cell).toMatch(new RegExp(`^[A-Z]+${block.nextRow}$`));
      for (const line of p.text.split('\n')) expect(line.split('\t')).toHaveLength(block.roles.length);
    }
  });

  it('writes dates year first, the month’s first day, and a running balance that follows on', () => {
    const p = copyForGoogle(book, 'card')!;
    const row = book.google!.blocks.card!.nextRow;
    const cells = p.text.split('\n')[0].split('\t');
    expect(cells.slice(0, 2).every((c) => /^2026\/\d\d\/\d\d$/.test(c))).toBe(true);
    expect(cells.slice(7)).toEqual([expect.any(String), '2026/12/01', `=K${row + 1}+H${row}`, '2026']);
    // In another place, only the row numbers of the balance change.
    const moved = copyForGoogle(book, 'card', row + 10)!;
    expect(moved.cell).toBe(`B${row + 10}`);
    expect(moved.text.split('\n')[0].split('\t')[9]).toBe(`=K${row + 11}+H${row + 10}`);
  });

  it('is read back from the sheet exactly as it was in the tool', () => {
    const wb = open();
    for (const kind of KINDS) {
      const p = copyForGoogle(book, kind)!;
      paste(wb.sheet('Bank')!, p.cell, p.text);
    }
    const m = load(KINDS.reduce((b, k) => markPasted(b, k), book), wb);
    expect(m).toMatchObject({ added: 0, changed: [], gone: 0 });
    const copy = readGoogleCopy(wb, TODAY);
    expect(copy.rows).toHaveLength(all.length);
    expect(copy.doubles).toEqual([]);
    const mine = new Map(book.rows.map((r) => [r.id, r]));
    for (const r of copy.rows) {
      const b = mine.get(r.id)!;
      expect([r.category, r.date, r.month]).toEqual([b.category, b.date, b.month]);
      expect(r.nzd ?? 0).toBeCloseTo(b.nzd ?? 0, 9);
    }
    // Rows that were marked as pasted are where the tool said they'd be.
    expect(new Map(copy.rows.map((r) => [r.id, r.sheetRow]))).toEqual(new Map(m.book.rows.map((r) => [r.id, r.sheetRow])));
  });

  it('knows how many rows fit when there is something else further down', () => {
    const { card, account } = readGoogleCopy(open(), TODAY).blocks;
    const { nextRow } = account!;
    expect(account!.below).toBe(nextRow + 100);
    expect([nextRow, nextRow + 100, nextRow + 101].map((start) => roomAt(account!, start))).toEqual([100, 0, Infinity]);
    // It is in the main bank's columns, so the card rows next to it have all the room they want.
    expect(roomAt(card!, card!.nextRow)).toBe(Infinity);
  });

  it('keeps text that looks like a formula as text', () => {
    const t = makeTxn('card', ['2026/12/05', '2026/12/04', '2026120577', 'DEBIT', '0123', '=1+1\tSHOP\n', '4.50'], { category: '-Odd' });
    const p = copyForGoogle({ ...book, rows: [t] }, 'card')!;
    const cells = p.text.split('\t');
    expect(cells).toHaveLength(book.google!.blocks.card!.roles.length);
    expect(cells[5]).toBe("'=1+1 SHOP ");
    expect(cells[7]).toBe("'-Odd");
  });

  it('leaves out rows without a category, and has nothing left after pasting', () => {
    const open = { ...book, rows: book.rows.map((r, i): Txn => (i === book.rows.length - 1 ? { ...r, category: undefined } : r)) };
    expect(waiting(open)).toHaveLength(1);
    const kind = book.rows[book.rows.length - 1].kind;
    expect(readyForGoogle(open, kind)).toHaveLength(readyForGoogle(book, kind).length - 1);
    const done = markPasted(book, 'account');
    expect(copyForGoogle(done, 'account')).toMatchObject({ rows: 0, text: '' });
    expect(copyForGoogle({ ...book, google: undefined }, 'card')).toBeNull();
  });
});

it('opens on the month most new rows are in, then on the newest', () => {
  const book = addAll(load(emptyBook(), open()).book);
  expect(workingMonth(book)).toBe('2026-12');
  expect(workingMonth(load(emptyBook(), open()).book)).toBe('2026-11');
  expect(workingMonth(emptyBook())).toBe('');
});
