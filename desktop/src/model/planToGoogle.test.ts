import { describe, expect, it } from 'vitest';
import { googleCopy, planCell } from '../sample/files';
import { loadedBook } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import type { Book } from './book';
import { formulaFor } from './entry';
import { figuresOf } from './figures';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { enter, type CellEntry } from './planEdit';
import { planForGoogle, planNews } from './planToGoogle';
import { shape } from './shape';
import { colNumber, openWorkbook, type Workbook } from './xlsx';

const book = loadedBook();
const { rows } = book.google!.plan!;

/** Pastes text the way Google takes it. A formula gets its result, which Google would work out. */
function paste(wb: Workbook, cell: string, text: string, result: (row: number, col: number) => number | undefined) {
  const grid = wb.sheet('Plan')!;
  const [, letters, first] = cell.match(/^([A-Z]+)(\d+)$/)!;
  text.split('\n').forEach((line, i) => line.split('\t').forEach((t, j) => {
    const [row, col] = [Number(first) + i, colNumber(letters) + j];
    if (t.startsWith('=')) grid.set(row, col, { f: t.slice(1), v: result(row, col) });
    else grid.set(row, col, { v: t !== '' && !Number.isNaN(Number(t)) ? Number(t) : t.replace(/^'/, '') });
  }));
}

/** The sheet after everything on offer was pasted into it, loaded again. */
function pasted(b: Book) {
  const wb = openWorkbook(googleCopy(fakeRows()).bytes);
  const p = planForGoogle(b)!;
  const f = figuresOf(b);
  const at = b.google!.plan!;
  const [months, keys] = [at.rows, at.columns].map((o) => new Map(Object.entries(o).map(([k, n]) => [n, k])));
  for (const block of p.blocks) paste(wb, block.cell, block.text, (row, col) => f.at(months.get(row)!, keys.get(col)!));
  for (const e of p.empty) {
    const [, letters, row] = e.cell.match(/^([A-Z]+)(\d+)$/)!;
    wb.sheet('Plan')!.set(Number(row), colNumber(letters), {});
  }
  return mergeGoogle(b, readGoogleCopy(wb), 'later.xlsx', '2026-12-02T09:00:00Z');
}

describe('planning changes for the Google sheet', () => {
  it('are none before anything is changed, or without a sheet', () => {
    expect(planForGoogle(book)).toBeNull();
    expect(planForGoogle({ ...enter(book, [{ when: '2027-01', key: 'loan', entry: 900 }]), google: undefined })).toBeNull();
  });

  it('come in blocks of cells that are side by side, with the formulas that the sheet needs', () => {
    const cells: CellEntry[] = [
      ...['2027-01', '2027-02', '2027-03'].flatMap((when): CellEntry[] => [{ when, key: 'groceries', entry: 'last year*1.03' }, { when, key: 'lunches', entry: 200 }]),
      { when: '2027-06', key: 'power', entry: 'average 6' },
      { when: '2027', key: 'fuel', entry: 1900 },
    ];
    const p = planForGoogle(enter(book, cells))!;
    const [g, r] = [planCell('Groceries', '2027-01').replace(/\d+/, ''), rows['2027-01']];
    expect(p).toMatchObject({ tab: 'Plan', empty: [], noRow: [] });
    expect(p.blocks).toEqual([
      { cell: `${g}${r}`, names: ['Groceries', 'Lunches'], from: '2027-01', to: '2027-03', cells: 6, text: [0, 1, 2].map((i) => `=${g}${r - 12 + i}*1.03\t200`).join('\n') },
      { cell: planCell('Power', '2027-06'), names: ['Power'], from: '2027-06', to: '2027-06', cells: 1, text: formulaFor('average 6', (n) => `${planCell('Power', '2027-06').replace(/\d+/, '')}${rows['2027-06'] - n}`) },
      { cell: `${planCell('Fuel', '2027-01').replace(/\d+/, '')}${rows['2027']}`, names: ['Fuel'], from: '2027', to: '2027', cells: 1, text: '1900' },
    ]);
  });

  it('are gone from the list once they are pasted, and nothing clashes', () => {
    const b = enter(book, [
      ...['2027-01', '2027-02', '2027-03'].flatMap((when): CellEntry[] => [{ when, key: 'groceries', entry: 'last year*1.03' }, { when, key: 'lunches', entry: '12*15 + 60' }]),
      { when: '2027-04', key: 'fuel', entry: 'average 3 - 10' },
      { when: '2027-05', key: '# comment', entry: '=not a formula' },
      { when: '2027-02', key: '# one-off costs', entry: null },
      { when: '2027', key: 'fuel', entry: 1900 },
      { when: '2026-05', key: '# car service', entry: 99.5 },
    ]);
    const m = pasted(b);
    expect([m.clashes, m.book.changed]).toEqual([[], {}]);
    expect(planForGoogle(m.book)).toBeNull();
    // The totals of the budgets are formulas, which this pretend sheet doesn't work out again.
    const typed = (x: Book) => Object.entries(x.entered).flatMap(([when, cells]) => Object.entries(cells).filter(([k]) => !k.startsWith('=')).map(([k, e]) => `${when} ${k}: ${String(e).replace(/ /g, '')}`)).sort();
    expect(typed(m.book)).toEqual(typed(b));
    expect([m.book.words, m.book.typed]).toEqual([b.words, b.typed]);
    for (const month of ['2027-01', '2027-04', '2028-12']) expect(figuresOf(m.book).at(month, '= left over')).toBeCloseTo(figuresOf(b).at(month, '= left over')!, 6);
  });

  it('say which cells to empty, and for which years the sheet has no row', () => {
    const p = planForGoogle(enter(book, [{ when: '2027-02', key: '# comment', entry: null }, { when: '2028', key: 'fuel', entry: 1900 }]))!;
    expect(p).toMatchObject({ blocks: [], empty: [{ cell: planCell('Comment', '2027-02'), name: 'Comment', when: '2027-02' }], noRow: ['2028'] });
  });

  it('go to the sheet’s own column when a category has another name or place here', () => {
    const b = enter(shape(book, [{ do: 'rename', key: 'lunches', name: 'Eating out' }, { do: 'move', key: 'eating out', under: '= fun' }]), [{ when: '2027-01', key: 'eating out', entry: 75 }]);
    expect(planForGoogle(b)!.blocks).toEqual([{ cell: planCell('Lunches', '2027-01'), names: ['Eating out'], from: '2027-01', to: '2027-01', cells: 1, text: '75' }]);
    expect(pasted(b).book.changed).toEqual({});
  });

  it('stay here when the sheet has no column for them', () => {
    const b = enter(shape(book, [{ do: 'add', key: 'boat', name: 'Boat', is: 'category', income: false, under: '= fun' }]), [{ when: '2027-01', key: 'boat', entry: 75 }]);
    expect(planForGoogle(b)).toBeNull();
    const m = mergeGoogle(b, readGoogleCopy(openWorkbook(googleCopy(fakeRows()).bytes)), 'later.xlsx', '');
    expect(m.book.entered['2027-01'].boat).toBe(75);
  });
});

describe('how the plan differs from the sheet’s', () => {
  it('is nothing before it is shaped', () => {
    expect(planNews(book)).toBeNull();
  });

  it('says what is new, moved, renamed and gone, and which totals count something else', () => {
    const some = { ...book, rows: book.rows.with(0, { ...book.rows[0], category: 'Boat' }) };
    const b = shape(some, [
      { do: 'add', key: '= big things', name: 'Big things', is: 'group', income: false, like: '= life' },
      { do: 'add', key: 'boat', name: 'Boat', is: 'category', income: false, under: '= big things' },
      { do: 'move', key: 'holidays', under: '= big things' },
      { do: 'move', key: 'gifts', under: '= home' },
      { do: 'rename', key: 'pets', name: 'Animals' },
      { do: 'remove', key: '= loan costs' },
    ]);
    expect(planNews(b)).toEqual({
      added: [{ name: 'Big things', is: 'group', group: undefined, rows: 0 }, { name: 'Boat', is: 'category', group: 'Big things', rows: 1 }],
      removed: [{ name: 'Loan costs', is: 'group' }],
      renamed: [{ name: 'Animals', was: 'Pets' }],
      moved: expect.arrayContaining([
        { name: 'Holidays', to: 'Big things', from: 'Fun' }, { name: 'Gifts', to: 'Home', from: 'Life' }, { name: 'Loan', to: 'Home', from: 'Loan costs' }, { name: 'Loan interest', to: 'Home', from: 'Loan costs' },
      ]),
      counts: [{ total: 'Nice-to-haves', more: [], less: ['Holidays'] }],
    });
  });
});
