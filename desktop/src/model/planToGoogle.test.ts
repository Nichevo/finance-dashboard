import { describe, expect, it } from 'vitest';
import { googleCopy, planCell } from '../sample/files';
import { loadedBook, sheetCopy, TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import type { Book } from './book';
import { addMonths, fromSerial, monthOf, toSerial } from './dates';
import { formulaFor } from './entry';
import { figuresOf } from './figures';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { enter, type CellEntry } from './planEdit';
import { isForGoogle, planForGoogle, planNews } from './planToGoogle';
import { addYear } from './planYears';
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

/** Copies rows of the planning tab the way Google does, where formulas go along with the row that they are in. */
function copyRows(wb: Workbook, [first, last]: [number, number], into: number, result: (row: number, col: number) => number | undefined) {
  const grid = wb.sheet('Plan')!;
  const by = into - first;
  for (const [row, col, { v, f }] of [...grid.cells()]) {
    if (row < first || row > last) continue;
    if (f) grid.set(row + by, col, { f: f.replace(/(\$?[A-Z]{1,3})(\d+)/g, (_, c: string, r: string) => `${c}${Number(r) + by}`), v: result(row + by, col) });
    else grid.set(row + by, col, { v: col === 1 ? toSerial(`${addMonths(monthOf(fromSerial(v as number)), 12)}-01`) : v });
  }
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
  return mergeGoogle(b, readGoogleCopy(wb, TODAY), 'later.xlsx', '2026-12-02T09:00:00Z');
}

describe('planning changes for the Google sheet', () => {
  it('are none before anything is changed, or without a sheet', () => {
    expect(planForGoogle(book)).toBeNull();
    expect(planForGoogle({ ...enter(book, [{ when: '2027-01', key: 'loan', entry: 900 }]), google: undefined })).toBeNull();
  });

  it('come in blocks of cells that are side by side, with the formulas that the sheet needs', () => {
    const cells: CellEntry[] = [
      ...['2027-01', '2027-02', '2027-03'].flatMap((when): CellEntry[] => [{ when, key: 'house', entry: 'last year*1.03' }, { when, key: 'health', entry: 200 }]),
      { when: '2027-06', key: 'power', entry: 'average 6' },
      { when: '2027', key: 'fuel', entry: 1900 },
    ];
    const p = planForGoogle(enter(book, cells))!;
    const [h, r] = [planCell('House', '2027-01').replace(/\d+/, ''), rows['2027-01']];
    expect(p).toMatchObject({ tab: 'Plan', empty: [], noRow: [] });
    expect(p.blocks).toEqual([
      { cell: `${h}${r}`, names: ['House', 'Health'], from: '2027-01', to: '2027-03', cells: 6, text: [0, 1, 2].map((i) => `=${h}${r - 12 + i}*1.03\t200`).join('\n') },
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

  it('say how a year that was added here gets into the sheet, and mark no cells of it', () => {
    const b = enter(addYear(book), [{ when: '2028-12', key: 'fuel', entry: 90 }, { when: '2029-02', key: 'fuel', entry: 95 }, { when: '2029', key: 'fuel', entry: 1100 }]);
    const p = planForGoogle(b)!;
    const into = rows['2028-12'] + 1;
    const may = (name: string) => ({ cell: planCell(name, '2029-05'), name, when: '2029-05' });
    expect(p.newYear).toEqual({ year: '2029', from: '2029-01', to: '2029-12', copy: [rows['2028-01'], rows['2028-12']], into, insert: { rows: 10, above: into + 2 }, once: [may('One-off costs'), may('Comment')], then: [] });
    expect([p.noRow, p.blocks.map((x) => x.cell)]).toEqual([['2029'], [planCell('Fuel', '2028-12')]]);
    expect([isForGoogle(b, '2028-12', 'fuel'), isForGoogle(b, '2029-02', 'fuel'), isForGoogle(b, '2028-12', 'power')]).toEqual([true, false, false]);
    // One year after the other, and only from rows with forecasts.
    expect(planForGoogle(addYear(b))!.newYear).toMatchObject({ year: '2029', to: '2029-12', then: ['2030'] });
    const { newYear } = planForGoogle(addYear(loadedBook(sheetCopy({ ahead: '2026-12' }))))!;
    expect([newYear!.year, newYear!.copy]).toEqual(['2027', undefined]);
  });

  it('say what is under the last month before a year goes there, once they know', () => {
    const under = (below?: number) => {
      const b = addYear(book);
      return planForGoogle({ ...b, google: { ...b.google!, plan: { ...b.google!.plan!, below } } })!.newYear!;
    };
    const into = rows['2028-12'] + 1;
    // A master file from before years could be added doesn't have it.
    expect(under()).toEqual({ year: '2029', from: '2029-01', to: '2029-12', unsure: true, into, once: [], then: [] });
    expect([under(0).insert, under(into + 12).insert, under(into + 11).insert]).toEqual([undefined, undefined, { rows: 1, above: into + 11 }]);
    expect(under(0).copy).toEqual([rows['2028-01'], rows['2028-12']]);
  });

  it('know a year that has a row for its first month in the sheet already', () => {
    const b = addYear(loadedBook(sheetCopy({ spare: 1, room: 20 })));
    expect(b.google!.plan!.rows['2029-01']).toBe(rows['2028-12'] + 1);
    expect(planForGoogle(b)).toMatchObject({ blocks: [], noRow: [], newYear: { from: '2029-01', into: rows['2028-12'] + 1 } });
    expect(planForGoogle(b)!.newYear!.insert).toBeUndefined();
    expect(isForGoogle(b, '2029-01', 'fuel')).toBe(false);
  });

  it('are only what was typed in the new year, once its rows were copied in the sheet', () => {
    const typed: CellEntry[] = [{ when: '2029-02', key: 'fuel', entry: 95 }, { when: '2029-03', key: 'loan', entry: null }, { when: '2029-04', key: 'pets', entry: 55 }];
    const b = enter(addYear(book), typed);
    const f = figuresOf(addYear(book));
    const { newYear } = planForGoogle(b)!;
    const wb = openWorkbook(googleCopy(fakeRows(), { room: 20 }).bytes);
    const keys = new Map(Object.entries(b.google!.plan!.columns).map(([k, n]) => [n, k]));
    const month = (row: number) => addMonths('2028-12', row - rows['2028-12']);
    copyRows(wb, newYear!.copy!, newYear!.into, (row, col) => f.at(month(row), keys.get(col) ?? '') ?? 0);
    for (const { cell } of newYear!.once) wb.sheet('Plan')!.set(newYear!.into + 4, colNumber(cell.replace(/\d+/, '')), {});
    // This one was changed in the sheet as well.
    wb.sheet('Plan')!.set(newYear!.into + 3, colNumber(planCell('Pets', '2028-01').replace(/\d+/, '')), { v: 70 });
    // And this one has a way of its own there, that the tool can't read.
    const interest = colNumber(planCell('Loan interest', '2028-01').replace(/\d+/, ''));
    wb.sheet('Plan')!.set(newYear!.into, interest, { f: 'LOOKUP(A1,Loans!A1:B9)', v: 333 });
    const m = mergeGoogle(b, readGoogleCopy(wb, TODAY), 'later.xlsx', '2026-12-02T09:00:00Z');
    expect(m.clashes).toEqual([{ when: '2029-04', key: 'pets', name: 'Pets', mine: 55, google: 70 }]);
    expect(m.book.changed).toEqual({ '2029-02': { fuel: { was: 'average 6' } }, '2029-03': { loan: { was: 'last month' } } });
    expect(planForGoogle(m.book)).toMatchObject({ blocks: [{ cell: planCell('Fuel', '2029-02'), text: '95' }], empty: [{ cell: planCell('Loan', '2029-03') }], noRow: [] });
    expect(planForGoogle(m.book)!.newYear).toBeUndefined();
    const g = figuresOf(m.book);
    expect([g.at('2029-01', 'loan interest'), g.at('2029-02', 'fuel'), g.at('2029-05', '# one-off costs')]).toEqual([333, 95, undefined]);
    for (const key of ['power', 'groceries', '# bonus saver', 'salary']) expect(g.at('2029-12', key)).toBeCloseTo(f.at('2029-12', key)!, 6);
  });

  it('come from what is behind the figures as well, and say what that is about', () => {
    const cells: CellEntry[] = [
      { when: '2026-12', key: '# days', entry: 31 }, { when: '2026-12', key: '# price a unit', entry: 0.3105 }, { when: '2026-12', key: '# price a day', entry: 0.97 }, { when: '2026-12', key: '# meter', entry: 55985 },
      { when: '2026-12', key: '# units', entry: '[# meter]-[# meter] last month' }, { when: '2026-12', key: '# read by', entry: 'Them' },
      { when: '2027-01', key: '# raise', entry: 0.03 }, { when: '2027-01', key: 'power', entry: '[# units]*0.32' }, { when: '2027-04', key: '# raise', entry: null },
    ];
    const b = enter(book, cells);
    const p = planForGoogle(b)!;
    const [r, units] = [rows['2026-12'], planCell('Units', '2026-12').replace(/\d+/, '')];
    const meter = planCell('Meter', '2026-12').replace(/\d+/, '');
    expect(p.blocks.map((x) => [x.cell, x.names, x.text])).toEqual([
      [planCell('Days', '2026-12'), ['Days (Power)', 'Price a unit (Power)', 'Price a day (Power)', 'Meter (Power)', 'Units (Power)'], `31\t0.3105\t0.97\t55985\t=${meter}${r}-${meter}${r - 1}`],
      [planCell('Read by', '2026-12'), ['Read by (Power)'], 'Them'],
      [planCell('Raise', '2027-01'), ['Raise (Salary)'], '0.03'],
      [planCell('Power', '2027-01'), ['Power'], `=${units}${rows['2027-01']}*0.32`],
    ]);
    expect([p.empty, p.details]).toEqual([[{ cell: planCell('Raise', '2027-04'), name: 'Raise (Salary)', when: '2027-04' }], cells.length - 1]);
    const m = pasted(b);
    expect([m.clashes, m.book.changed]).toEqual([[], {}]);
    expect(planForGoogle(m.book)).toBeNull();
    expect(figuresOf(m.book).at('2026-12', '# bill')).toBeCloseTo(481 * 0.3105 + 31 * 0.97, 6);
  });

  it('go to the sheet’s own column when a category has another name or place here', () => {
    const b = enter(shape(book, [{ do: 'rename', key: 'lunches', name: 'Eating out' }, { do: 'move', key: 'eating out', under: '= fun' }]), [{ when: '2027-01', key: 'eating out', entry: 75 }]);
    expect(planForGoogle(b)!.blocks).toEqual([{ cell: planCell('Lunches', '2027-01'), names: ['Eating out'], from: '2027-01', to: '2027-01', cells: 1, text: '75' }]);
    expect(pasted(b).book.changed).toEqual({});
  });

  it('stay here when the sheet has no column for them', () => {
    const b = enter(shape(book, [{ do: 'add', key: 'boat', name: 'Boat', is: 'category', income: false, under: '= fun' }]), [{ when: '2027-01', key: 'boat', entry: 75 }]);
    expect(planForGoogle(b)).toBeNull();
    const m = mergeGoogle(b, readGoogleCopy(openWorkbook(googleCopy(fakeRows()).bytes), TODAY), 'later.xlsx', '');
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
      { do: 'add', key: '= car costs', name: 'Car costs', is: 'type', income: false, under: '= all spending' },
      { do: 'remove', key: '= nice-to-haves, going out' },
    ]);
    expect(planNews(b)).toEqual({
      added: [
        { name: 'Big things', is: 'group', group: undefined, rows: 0 }, { name: 'Boat', is: 'category', group: 'Big things', rows: 1 },
        { name: 'Car costs', is: 'type', group: 'All spending', rows: 0 },
      ],
      removed: [{ name: 'Loan costs', is: 'group' }, { name: 'Nice-to-haves, going out', is: 'type' }],
      renamed: [{ name: 'Animals', was: 'Pets', inRows: true }],
      moved: expect.arrayContaining(
        [['Holidays', 'Big things', 'Fun'], ['Gifts', 'Home', 'Life'], ['Loan', 'Home', 'Loan costs'], ['Loan interest', 'Home', 'Loan costs']].map(([name, to, from]) => ({ name, is: 'category', to, from })),
      ),
      counts: [{ total: 'Nice-to-haves', more: [], less: ['Holidays'] }],
    });
  });

  it('says so of the columns behind the figures as well, by what they say more about', () => {
    const b = shape(book, [
      { do: 'addDetail', key: '# discount', name: 'Discount', under: 'power', after: '# units', holds: 'typed', detail: { year: 'average', sign: '%', digits: 1 } },
      { do: 'move', key: '# bread', under: 'fuel' },
      { do: 'move', key: '# read by', under: 'fuel', after: '# bread' },
      { do: 'rename', key: '# price a day', name: 'Daily price' },
      { do: 'remove', key: '# meat and fish' },
      // Cat food goes with it.
      { do: 'remove', key: 'pets' },
    ]);
    expect(planNews(b)).toMatchObject({
      added: [{ name: 'Discount', is: 'detail', group: 'Power', rows: 0 }],
      removed: [{ name: 'Meat and fish (Groceries)', is: 'detail' }, { name: 'Pets', is: 'category' }],
      renamed: [{ name: 'Daily price (Power)', was: 'Price a day', inRows: false }],
      moved: [{ name: 'Bread', is: 'detail', to: 'Fuel', from: 'Groceries' }, { name: 'Read by', is: 'detail', to: 'Fuel', from: 'Power' }],
    });
  });
});
