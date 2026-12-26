import { beforeAll, describe, expect, it } from 'vitest';
import { buildLedger, type Ledger } from '../../../src/data/ledger';
import { readToolCopy, sheetDataOf } from '../../../src/data/toolCopy';
import { appSheet, fieldOf } from '../sample/app';
import { investmentsCopy, LIST } from '../sample/investments';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { configPlaces, configRows, type ConfigColumn } from './appColumns';
import { partNow, settingsGrid, settingsIn } from './appSettings';
import { emptyBook, type Book } from './book';
import { copyForApp, planFor, readForApp, workbookOf, workbooksOf, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { addHolding, enterWorth } from './holdingEdit';
import { enter } from './planEdit';
import { shape } from './shape';
import { sheetTime } from './tabCalc';
import { enterCells, tabsForGoogle, type TabEntry } from './tabEdit';
import { removeTab } from './tabList';
import { insertColumns, insertRows, removeRows } from './tabRows';
import { takeWorkbook } from './workbooks';
import { openWorkbook } from './xlsx';

const MADE = '2026-12-24T09:00:00.000Z';
const NOW = sheetTime(new Date(MADE));
const of = (file: string) => ({ file, at: MADE });

let book: Book;
let part: AppPart;

beforeAll(async () => {
  const wb = openWorkbook(appSheet(fakeRows()).bytes);
  book = mergeGoogle(emptyBook(), readGoogleCopy(wb, TODAY), 'copy.xlsx', TODAY).book;
  part = (await readForApp((await readForApp(null, wb, of('copy.xlsx')))!, openWorkbook(investmentsCopy().bytes), of('funds.xlsx')))!;
});

const rowsIn = (b: Book) => configRows(settingsGrid(b));
/** The row of the settings for this key, counted from 1. */
const rowOf = (b: Book, key: string, type = 'field') => rowsIn(b).findLast((r) => r.type === type && r.key === key)!;
/** Types this into the settings. A key that isn't there gets a row at the end. */
function set(b: Book, type: string, key: string, texts: Partial<Record<ConfigColumn, string | number>>): Book {
  const grid = settingsGrid(b);
  const at = configPlaces(grid);
  const had = rowOf(b, key, type);
  const row = had?.row ?? grid.length + 1;
  return enterCells(b, 'AppConfig', Object.entries({ ...(had ? {} : { type, key }), ...texts }).map(([c, v]): TabEntry => ({ row, col: at[c as ConfigColumn], to: v === '' ? null : { v } })));
}
const now = (b: Book) => partNow(b, part, NOW);
const copyOf = (b: Book) => copyForApp(b, now(b), MADE);
const ledgerOf = (b: Book): Ledger => buildLedger(sheetDataOf(readToolCopy(JSON.stringify(copyOf(b)))));
const at = (l: Ledger, key: string, y = 2027, m = 3) => l.num(key, l.monthRow(y, m)!.row);
const missing = (b: Book) => now(b).sheet.missing.map((m) => m.key);

describe('the settings as they are in the tool', () => {
  it('find the same as in Google when nothing about them changed', () => {
    const same = now(book);
    for (const what of ['configGrid', 'headers', 'columns', 'found', 'missing', 'datasets'] as const) expect(same.sheet[what], what).toEqual(part.sheet[what]);
    expect(copyForApp(book, same, MADE)).toEqual(copyForApp(book, part, MADE));
    // Something else in the book gives the very same, so that nothing has to be worked out again.
    expect(now(enter(book, [{ when: '2027-03', key: 'groceries', entry: 5000 }]))).toBe(same);
    expect(partNow({ ...book, tabs: [] }, part, NOW)).toBe(part);
  });

  it('count straight away', () => {
    const marked = set(book, 'setting', 'years_marker', { value: 'Years from here:' });
    expect(settingsIn(marked).settings.years_marker).toBe('Years from here:');
    expect(ledgerOf(book).years).toHaveLength(4);
    expect(ledgerOf(marked).years).toHaveLength(0);
    expect(copyOf(marked).sheet.signature).not.toBe(copyOf(book).sheet.signature);
  });

  it('find a column that the app didn’t read before', () => {
    expect(missing(book)).toEqual(['not_there', 'fees']);
    const named = set(book, 'field', 'not_there', { header: 'gift  NOTES' });
    expect(missing(named)).toEqual(['fees']);
    // It was read for another key already, so the same cells are there.
    expect(now(named).sheet.columns.not_there).toBe(part.sheet.columns.gift_notes);
  });

  it('read a column of the planning tab that no key had, with its months, years and budgets', () => {
    // Without its row, Google's copy has nothing of it.
    const row = rowOf(book, 'fuel').row;
    const { fuel: _, ...columns } = part.sheet.columns;
    const { fuel: at_, ...found } = part.sheet.found;
    const bare: AppPart = { ...part, sheet: { ...part.sheet, columns, found, configGrid: part.sheet.configGrid.filter((_l, i) => i !== row - 1) } };
    const l = buildLedger(sheetDataOf(copyForApp(book, partNow(book, bare, NOW), MADE)));
    const usual = ledgerOf(book);
    expect(at_).toMatch(/^'Plan'!/);
    for (const [y, m] of [[2025, 11], [2026, 11], [2027, 3]]) expect(at(l, 'fuel', y, m), `${y}-${m}`).toBeCloseTo(at(usual, 'fuel', y, m), 2);
    for (const y of [2026, 2027]) {
      expect(l.num('fuel', l.yearRow(y)!.row)).toBeCloseTo(usual.num('fuel', usual.yearRow(y)!.row), 2);
      expect(l.num('fuel', l.goalRow(y)!.row)).toBeCloseTo(usual.num('fuel', usual.goalRow(y)!.row), 2);
    }
  });

  it('read a column of any other tab, as it is there', () => {
    const later = set(book, 'field', 'savings_at', { tab: 'Later', header: 'savings', label: 'Later on' });
    expect(now(later).sheet.found.savings_at).toBe("'Later'!B");
    const typed = enterCells(later, 'Later', [{ row: 2, col: 2, to: { v: 60000 } }]);
    expect(copyOf(typed).sheet.columns.savings_at.slice(0, 2)).toEqual(['Savings', '$60,000']);
    const wider = insertColumns(typed, 'Later', 1, 1, 1);
    expect(now(wider).sheet.found.savings_at).toBe("'Later'!C");
    expect(copyOf(wider).sheet.columns.savings_at[1]).toBe('$60,000');
    // The headings can be in another row, and a tab can be gone.
    expect(missing(set(later, 'setting', 'header_row:Later', { value: 2 }))).toContain('savings_at');
    expect(now(removeTab(later, 'Later')).sheet.missing).toContainEqual({ key: 'savings_at', reason: 'tab "Later" not found or its header row 1 is empty' });
  });
});

describe('lists', () => {
  it('are read where the settings say now', () => {
    const shorter = set(book, 'dataset', 'later', { header: 'a1:b3' });
    expect(copyOf(shorter).sheet.datasets.later).toEqual(part.sheet.datasets.later.slice(0, 3).map((line) => line.slice(0, 2)));
    const other = set(book, 'dataset', 'reference', { tab: 'Later', header: 'A1:C2' });
    expect(copyOf(other).sheet.datasets.reference).toEqual(part.sheet.datasets.later.slice(0, 2));
    const empty = set(book, 'dataset', 'later', { header: 'K1:L3' });
    expect(copyOf(empty).sheet.datasets).not.toHaveProperty('later');
    expect(copyOf(empty).sheet.missing.map((m) => m.key)).toEqual(['not_there', 'later', 'fees']);
    expect(missing(empty)).toEqual(['not_there', 'later', 'fees']);
  });

  it('go when their tab goes', () => {
    const without = removeTab(book, 'Later');
    expect(missing(without)).toContain('later');
    expect(copyOf(without).sheet.datasets).not.toHaveProperty('later');
  });

  it('take the last one when a key is there twice, as the app does', () => {
    const twice = enterCells(book, 'AppConfig', ['dataset', 'later', '', 'Later', 'A1:A4'].map((v, i) => ({ row: settingsGrid(book).length + 1, col: i + 1, to: v ? { v } : null })));
    expect(copyOf(twice).sheet.datasets.later).toEqual([['Age'], ['50'], ['51'], ['52']]);
  });

  it('of another workbook stay what they were until the tool has it', () => {
    expect(copyOf(book).sheet.datasets.owned).toEqual(part.sheet.datasets.owned);
    const shorter = set(book, 'dataset', 'owned', { header: 'A1:B3' });
    expect(missing(shorter)).toContain('owned');
    const its = openWorkbook(investmentsCopy().bytes);
    const loaded = takeWorkbook(shorter, 'funds_workbook', its, { name: 'funds.xlsx', modified: Date.parse(MADE) }).book;
    expect(missing(loaded)).toEqual(['not_there', 'fees']);
    expect(copyOf(loaded).sheet.datasets.owned).toEqual(part.sheet.datasets.owned.slice(0, 3).map((line) => line.slice(0, 2)));
  });

  it('can be in a workbook that only the settings here name', async () => {
    const link = 'https://docs.google.com/spreadsheets/d/made-up-other/edit';
    const wb = openWorkbook(investmentsCopy().bytes);
    // Google knows of no other workbook at all.
    const only: AppPart = { from: { '': of('copy.xlsx') }, sheet: { ...part.sheet, configGrid: part.sheet.configGrid.filter((line) => line[0] !== 'dataset') } };
    const own = set(set(removeSets(book), 'setting', 'second_workbook', { value: link }), 'dataset', 'owned', { tab: LIST, header: 'A1:E30', value: 'second_workbook' });
    const live = partNow(own, only, NOW);
    expect(workbookOf(only, wb)).toBeUndefined();
    expect(workbookOf(live, wb)).toBe('second_workbook');
    const read = (await readForApp(only, wb, of('second.xlsx'), 'second_workbook'))!;
    const loaded = takeWorkbook(own, 'second_workbook', wb, { name: 'second.xlsx', modified: Date.parse(MADE) }).book;
    const then = partNow(loaded, read, NOW);
    expect(workbooksOf(then).map((w) => [w.key, w.from?.file])).toEqual([['', 'copy.xlsx'], ['second_workbook', 'second.xlsx']]);
    const copy = copyForApp(loaded, then, MADE);
    expect(copy.sheet.datasets.owned[0]).toEqual(['Held with', 'What', 'Value', 'Sort of thing', 'Units']);
    expect(Object.keys(copy.from)).toEqual(['', 'second_workbook']);
  });

  it('count for the plan by age as well', () => {
    const more = set(book, 'dataset', 'reference', { tab: 'Later', header: 'A1:C2' });
    expect(planFor(more, now(more), new Date(MADE))!.ledger.data.datasets.reference).toHaveLength(2);
  });
});

/** The settings without any list. */
function removeSets(b: Book): Book {
  return rowsIn(b).filter((r) => r.type === 'dataset').reverse().reduce((x, r) => removeRows(x, 'AppConfig', r.row, 1).book, b);
}

describe('what only the tool has', () => {
  const add = (b: Book) => enter(shape(b, [{ do: 'add', key: 'boat', name: 'Boat', is: 'category', income: false, under: '= fun', after: 'hobbies' }]), [{ when: '2027-03', key: 'boat', entry: 75 }]);

  it('can be in the app before Google has a column for it', () => {
    const boat = set(add(book), 'field', 'boat', { tab: 'Plan', header: 'Boat', parent: 'fun' });
    expect(missing(boat)).toEqual(['not_there', 'fees']);
    const [l, usual] = [ledgerOf(boat), ledgerOf(book)];
    expect(at(l, 'boat')).toBe(75);
    expect(at(l, 'boat', 2027, 4)).toBe(0);
    expect(l.num('boat', l.yearRow(2027)!.row)).toBe(75);
    expect(at(l, 'fun') - at(usual, 'fun')).toBeCloseTo(75, 2);
    expect(at(l, 'groceries')).toBe(at(usual, 'groceries'));
  });

  it('can be something that you have too', () => {
    const { book: b, key } = addHolding(book, { name: 'Green bonds', is: 'investment' });
    const typed = enterWorth(b, [{ when: '2026-11', key, entry: 1200 }], MADE);
    const l = ledgerOf(set(typed, 'field', 'bonds', { tab: 'Plan', header: 'Green bonds' }));
    expect(at(l, 'bonds', 2026, 11)).toBe(1200);
  });
});

describe('another name for a column', () => {
  const rename = (b: Book, key: string, name: string) => shape(b, [{ do: 'rename', key, name }]);
  const texts = (b: Book, key: string, type = 'field') => {
    const r = rowOf(b, key, type);
    return type === 'field' ? [r.label, r.header, r.occurrence] : [r.value];
  };

  it('goes into the settings, and the app finds the same as before', () => {
    const petrol = rename(book, 'fuel', 'Petrol');
    expect(texts(petrol, 'fuel')).toEqual(['Petrol', 'Petrol', '1']);
    // Rows that Google has still say Fuel, and later ones don't.
    expect(texts(petrol, 'fuel', 'bankcat')).toEqual(['Fuel, Petrol']);
    expect(missing(petrol)).toEqual(['not_there', 'fees']);
    expect(ledgerOf(petrol).data.columns.fuel).toEqual(ledgerOf(book).data.columns.fuel);
    // The key and the formulas with it stay.
    expect(rowOf(petrol, 'car', 'category').formula).toBe('car');
    expect(texts(rename(petrol, 'petrol', 'Gas'), 'fuel', 'bankcat')).toEqual(['Fuel, Gas']);
    const back = rename(petrol, 'petrol', 'Fuel');
    expect([texts(back, 'fuel'), texts(back, 'fuel', 'bankcat')]).toEqual([['Fuel', 'Fuel', '1'], ['Fuel']]);
    expect(back.tabs.find((t) => t.name === 'AppConfig')!.changed).toBeUndefined();
  });

  it('keeps a name that the app was given for it', () => {
    const own = set(book, 'field', 'fuel', { label: 'For the car' });
    expect(texts(rename(own, 'fuel', 'Petrol'), 'fuel')).toEqual(['For the car', 'Petrol', '1']);
  });

  it('keeps others with the same heading where they are', () => {
    expect(texts(book, 'index_worth')).toEqual(['Index fund', 'Index fund', '3']);
    const world = rename(book, 'index fund', 'World fund');
    expect(texts(world, 'index_fund')).toEqual(['World fund', 'World fund', '1']);
    expect([texts(world, 'fund_worth')[2], texts(world, 'index_worth')[2]]).toEqual(['1', '2']);
    expect(now(world).sheet.found).toEqual(now(book).sheet.found);
    // Settings from before the tool did this still find what they found in Google.
    const stale = { ...world, tabs: world.tabs.map((t) => (t.name === 'AppConfig' ? book.tabs.find((x) => x.name === 'AppConfig')! : t)) };
    expect(now(stale).sheet.found).toEqual(now(book).sheet.found);
  });

  it('still works once Google has it, whichever comes first', () => {
    const petrol = rename(book, 'fuel', 'Petrol');
    const wb = openWorkbook(appSheet(fakeRows()).bytes);
    const again = mergeGoogle(petrol, readGoogleCopy(wb, TODAY), 'again.xlsx', TODAY).book;
    expect(texts(again, 'fuel')).toEqual(['Petrol', 'Petrol', '1']);
    expect(now(again).sheet.found).toEqual(now(book).sheet.found);
    expect(tabsForGoogle(again)!.blocks.map((b) => [b.tab, b.text])).toEqual([['AppConfig', 'Petrol'], ['AppConfig', 'Petrol'], ['AppConfig', 'Fuel, Petrol']]);
    // The column has its new name there, and the settings don't yet.
    for (const tab of ['Plan', 'Bank']) for (const [, , cell] of wb.sheet(tab)!.cells()) if (cell.v === 'Fuel') cell.v = 'Petrol';
    const there = mergeGoogle(again, readGoogleCopy(wb, TODAY), 'named.xlsx', TODAY).book;
    expect(there.shape?.names ?? []).toEqual([]);
    expect(texts(there, 'fuel')).toEqual(['Petrol', 'Petrol', '1']);
    expect(partNow(there, { ...part, sheet: { ...part.sheet, headers: { ...part.sheet.headers, Plan: part.sheet.headers.Plan!.map((h) => (h === 'Fuel' ? 'Petrol' : h)) } } }, NOW).sheet.found.fuel).toBe(part.sheet.found.fuel);
  });
});

describe('a fresh copy of Google', () => {
  const load = (b: Book) => mergeGoogle(b, readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY), 'again.xlsx', TODAY).book;

  it('keeps settings that were changed here, and rows that were put in', () => {
    const own = set(insertRows(set(book, 'field', 'not_there', { header: 'Comment' }), 'AppConfig', 4, 1, 4), 'setting', 'small_band', { value: 10 });
    const again = load(own);
    expect(settingsGrid(again)).toEqual(settingsGrid(own));
    expect(missing(again)).toEqual(['fees']);
    expect(copyOf(again).sheet.columns.not_there).toEqual(copyOf(own).sheet.columns.comment);
    expect(fieldOf('Comment')).toBe('comment');
  });
});
