import { beforeAll, describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { investmentsCopy } from '../sample/investments';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { configPlaces, configRows, type ConfigColumn } from './appColumns';
import { partNow, settingsGrid } from './appSettings';
import { emptyBook, type Book } from './book';
import { copyForApp, readForApp, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { addHolding } from './holdingEdit';
import { nearest } from './near';
import { addToApp, notInApp } from './settingsAdd';
import { columnsToChoose, findsIn, tabsFor, toColumn, troublesIn, viewOf, type Trouble } from './settingsCheck';
import { isKnownSetting, KIND_HELP, settingHelp, settingNames } from './settingsHelp';
import { shape } from './shape';
import { calcOf } from './tabCalc';
import { enterCells, type TabEntry } from './tabEdit';
import { insertColumns } from './tabRows';
import { openWorkbook } from './xlsx';
import { parseConfig } from '../../../src/config/appConfig';

const NOW = 46380.4;
let book: Book;
let part: AppPart;

beforeAll(async () => {
  const wb = openWorkbook(appSheet(fakeRows()).bytes);
  book = mergeGoogle(emptyBook(), readGoogleCopy(wb, TODAY), 'copy.xlsx', TODAY).book;
  part = (await readForApp((await readForApp(null, wb, { file: 'copy.xlsx', at: TODAY }))!, openWorkbook(investmentsCopy().bytes), { file: 'funds.xlsx', at: TODAY }))!;
});

const view = (b: Book) => viewOf(partNow(b, part, NOW));
const rowOf = (b: Book, key: string, type = 'field') => configRows(settingsGrid(b)).findLast((r) => r.type === type && r.key === key)!;
/** Types this into the settings. A key that isn't there gets a row at the end. */
function set(b: Book, type: string, key: string, texts: Partial<Record<ConfigColumn, string | number>> = {}): Book {
  const grid = settingsGrid(b);
  const at = configPlaces(grid);
  const had = rowOf(b, key, type);
  const row = had?.row ?? grid.length + 1;
  return enterCells(b, 'AppConfig', Object.entries({ ...(had ? {} : { type, key }), ...texts }).map(([c, v]): TabEntry => ({ row, col: at[c as ConfigColumn], to: v === '' ? null : { v } })));
}
/** What is wrong besides what the made-up sheet has wrong. */
const troubles = (b: Book): Trouble[] => troublesIn(b, view(b)).filter((t) => !['Not there', 'fees'].includes(t.name));
const says = (b: Book) => troubles(b).map((t) => `${t.isNote ? '(' : ''}${t.name}: ${t.says}`);
const fixed = (b: Book, n = 0, k = 0) => enterCells(b, 'AppConfig', troubles(b)[n].fixes![k].entries);

describe('what is wrong with the settings', () => {
  it('is only what the made-up sheet doesn’t have', () => {
    expect(troublesIn(book, view(book)).map((t) => [t.row, t.name, t.says, t.isNote])).toEqual([
      [rowOf(book, 'not_there').row, 'Not there', 'Plan has no column called “Not there”.', undefined],
      [rowOf(book, 'fees', 'dataset').row, 'fees', 'The tool doesn’t have this workbook yet. Load a copy of it on the Google screen.', true],
    ]);
  });

  it('can be an occurrence that isn’t a number', () => {
    expect(says(set(book, 'field', 'groceries', { occurrence: 'first' }))).toEqual(['Groceries: Occurrence is a number, such as 1 or 2. With “first” the app takes the first one.']);
    expect(says(set(book, 'field', 'groceries', { occurrence: '' }))).toEqual([]);
  });

  it('can be a heading, and then says which ones look like it', () => {
    const b = set(book, 'field', 'groceries', { header: 'Grocery' });
    expect(says(b)).toEqual(['Groceries: Plan has no column called “Grocery”.']);
    expect(troubles(b)[0].fixes![0].says).toBe('Groceries');
    expect(settingsGrid(fixed(b))).toEqual(settingsGrid(book));
    const third = set(book, 'field', 'fund_worth', { occurrence: 9 });
    expect(says(third)).toEqual(['Index fund: Plan has only 3 columns called “Index fund”, and this is number 9.']);
    expect(troubles(third)[0].fixes).toHaveLength(3);
    expect(settingsGrid(fixed(third, 0, 1))).toEqual(settingsGrid(book));
  });

  it('can be a tab', () => {
    const b = set(set(book, 'field', 'groceries', { tab: 'Plans' }), 'dataset', 'later', { tab: 'Latter' });
    expect(says(b)).toEqual(['Groceries: There is no tab called “Plans”.', 'later: There is no tab called “Latter”.']);
    expect(settingsGrid(fixed(fixed(b), 0))).toEqual(settingsGrid(book));
    expect(says(set(book, 'dataset', 'later', { header: 'X1:Z9' }))).toEqual(['later: There is nothing in X1:Z9 of Later.']);
    expect(says(set(book, 'setting', 'header_row:Plam', { value: 3 }))[0]).toContain('There is no tab called “Plam”.');
    expect(says(set(book, 'setting', 'header_row:Plan', { value: 900 }))[0]).toContain('The setting header_row:Plan says which row that is.');
    expect(says(set(book, 'dataset', 'owned', { value: 'fund_workbook' }))).toEqual(['owned: It is in another workbook, but there is no setting called “fund_workbook” with its link.']);
    expect(settingsGrid(fixed(set(book, 'dataset', 'owned', { value: 'fund_workbook' })))).toEqual(settingsGrid(book));
  });

  it('can be a key in a formula, or the formula itself', () => {
    const b = set(book, 'target', 'saved', { formula: 'savings + laon - 10' });
    expect(says(b)).toEqual(['Put away: There is no column with the key “laon”, so it counts as nothing.']);
    expect(rowOf(fixed(b), 'saved', 'target').formula).toBe('savings + loan - 10');
    expect(says(set(book, 'target', 'saved', { formula: 'savings * 2' }))[0]).toContain('can’t read this formula');
    expect(says(set(book, 'banktable', 'card', { formula: 'month=card_month; amount=card_amounts; category=card_category' }))).toEqual(['card: There is no column with the key “card_amounts”, so it counts as nothing.']);
    expect(says(set(book, 'bankcat', 'grocery', { value: 'Food' }))[0]).toContain('“grocery”');
    expect(says(set(book, 'balance', 'gold_worth'))[0]).toContain('“gold_worth”');
    expect(says(set(book, 'setting', 'actual_month_fields', { value: 'card_month, card_moth' }))).toEqual(['actual_month_fields: There is no column with the key “card_moth”, so it counts as nothing.']);
    expect(rowOf(fixed(set(book, 'setting', 'actual_month_fields', { value: 'card_month, card_moth' })), 'actual_month_fields', 'setting').value).toBe('card_month, card_month');
    expect(says(set(book, 'field', 'fuel', { parent: 'cars' }))).toEqual(['Fuel: There is no category with the key “cars”, which this is a part of.']);
  });

  it('can be a row that the app doesn’t know, or knows twice', () => {
    expect(says(set(book, 'feild', 'x'))).toEqual(['x: The app has no rows of the type “feild”.']);
    expect(rowOf(fixed(set(book, 'feild', 'x')), 'x').type).toBe('field');
    expect(says(set(book, 'dataset', 'plan', { header: 'all' }))[0]).toBe('plan: Dataset "plan" needs a Tab and a range like A2:AB80 in Header.');
    const b = set(book, 'setting', 'curency', { value: 'NZD' });
    expect(says(b)).toEqual(['(curency: The app doesn’t know a setting with this name.']);
    expect(troubles(b)[0].fixes![0].says).toBe('currency');
    const last = settingsGrid(book).length + 1;
    const twice = enterCells(book, 'AppConfig', ['field', 'fuel', 'Fuel', 'Plan', 'Fuel'].map((v, i) => ({ row: last, col: i + 1, to: { v } })));
    expect(says(twice)).toEqual([`(Fuel: Row ${last} has the same key, and that one counts.`]);
  });

  it('can be a column that was taken out here', () => {
    const b = shape(book, [{ do: 'remove', key: 'gym' }]);
    expect(says(b)).toEqual(['(Gym: You took this column out in the tool, so the app gets nothing for it. Once it is out of Google too, this row can go.']);
  });
});

describe('what a row finds', () => {
  const finds = (b: Book, key: string, type?: string) => findsIn(b, view(b), rowOf(b, key, type).row, calcOf(b, NOW));

  it('is a column, a list or a sum', () => {
    expect(finds(book, 'fuel')).toMatchObject({ is: 'column', tab: 'Plan', name: 'Fuel', letters: part.sheet.found.fuel.split('!')[1] });
    expect((finds(book, 'fuel') as { now: number }).now).toBeGreaterThan(0);
    expect(finds(book, 'card_text')).toMatchObject({ is: 'column', tab: 'Bank', name: 'Description', now: undefined });
    expect(finds(book, 'later', 'dataset')).toEqual({ is: 'list', tab: 'Later', range: 'A1:C20', rows: 12, heads: ['Age', 'Savings', 'Growth'] });
    const sum = finds(book, 'saved', 'target') as { parts: unknown; now: number };
    expect(sum.parts).toEqual([{ sign: 1, name: 'Savings' }, { sign: 1, name: 'Loan' }]);
    expect(sum.now).toBeGreaterThan(500);
    expect([finds(book, 'not_there'), finds(book, 'years_marker', 'setting'), findsIn(book, view(book), 1, calcOf(book, NOW))]).toEqual([null, null, null]);
  });

  it('can be chosen from what there is', () => {
    const v = view(book);
    const columns = columnsToChoose(book, v.part, 'Plan');
    expect(columns.filter((c) => c.name === 'Index fund')).toHaveLength(3);
    const third = columns.filter((c) => c.name === 'Index fund')[2];
    const b = enterCells(book, 'AppConfig', toColumn(book, v, rowOf(book, 'fuel'), 'Plan', third.col));
    expect(rowOf(b, 'fuel')).toMatchObject({ header: 'Index fund', occurrence: '3' });
    expect(view(b).part.sheet.found.fuel).toBe(part.sheet.found.index_worth);
    expect(tabsFor(book)).toContain('Bank');
    const wide = insertColumns(book, 'Later', 1, 1, 1);
    expect(columnsToChoose(wide, view(set(wide, 'field', 'age', { tab: 'Later', header: 'Age' })).part, 'Later').map((c) => [c.letters, c.name])).toEqual([['B', 'Age'], ['C', 'Savings'], ['D', 'Growth']]);
  });
});

describe('something new in the tool', () => {
  const boat = () => shape(book, [{ do: 'add', key: 'boat trips', name: 'Boat trips', is: 'category', income: false, under: '= fun', after: 'hobbies' }]);

  it('is put into the app like what stands beside it', () => {
    expect(notInApp(book, view(book))).toEqual([]);
    expect(notInApp(boat(), view(boat())).map((c) => c.name)).toEqual(['Boat trips']);
    const b = addToApp(boat(), view(boat()), 'boat trips');
    expect(rowOf(b, 'boat_trips')).toMatchObject({ label: 'Boat trips', tab: 'Plan', header: 'Boat trips', occurrence: '1', parent: 'fun', group: 'wc' });
    expect(rowOf(b, 'boat_trips', 'bankcat').value).toBe('Boat trips');
    // Each of them stands behind the others of its kind.
    expect(settingsGrid(b)[rowOf(b, 'boat_trips').row]).toEqual(settingsGrid(book)[rowOf(b, 'boat_trips').row - 1]);
    expect(notInApp(b, view(b))).toEqual([]);
    expect(says(b)).toEqual([]);
    expect(copyForApp(b, view(b).part, TODAY).sheet.columns).toHaveProperty('boat_trips');
  });

  it('can be something that you have, or that you owe', () => {
    const { book: b, key } = addHolding(book, { name: 'Car loan', is: 'loan' });
    const next = addToApp(b, view(b), key);
    expect([rowOf(next, 'car_loan').header, rowOf(next, 'car_loan', 'balance').group]).toEqual(['Car loan', 'debt']);
    expect(notInApp(next, view(next))).toEqual([]);
  });
});

describe('the help', () => {
  it('knows every kind of row that the app does', () => {
    const grid = [['Type', 'Key', 'Tab', 'Header', 'Formula', 'Value', 'Group'], ...Object.keys(KIND_HELP).map((k) => [k, 'x', 'T', 'A1:B2', 'month=a; amount=b; category=c', '1', 'monthly'])];
    expect(parseConfig(grid).problems).toEqual([]);
    expect(parseConfig([['Type', 'Key'], ['other', 'x']]).problems).toHaveLength(1);
  });

  it('comes from the description of the settings', () => {
    expect(settingNames.length).toBeGreaterThan(80);
    expect(settingHelp('small_band')).toEqual({ says: 'Breakdown bands smaller than this are hidden', usual: '5' });
    expect(settingHelp('locale')!.says).toBe('Number formatting, e.g. NZD, en-NZ');
    expect(settingHelp('header_row:Plan')).toEqual({ says: 'Row number of that tab’s header row'.replace('’', "'"), usual: '1' });
    expect(settingHelp('members:^NZ50')).toBeDefined();
    expect(settingHelp('upcoming')!.says).toContain('amount field | note field | label');
    expect(settingHelp('nothing_like_it')).toBeUndefined();
    expect(['tax_columns', 'csp_gross', 'merchant_places', 'plan_columns'].map(isKnownSetting)).toEqual([true, true, true, true]);
    expect(isKnownSetting('curency')).toBe(false);
  });
});

it('finds the names that look most like another one', () => {
  expect(nearest('Grocery', ['Groceries', 'Ferry'])).toEqual(['Groceries']);
  expect(nearest('Grocery', ['Groceries', 'Gym', 'Lunches', 'Groceries by kind'])).toEqual(['Groceries', 'Groceries by kind']);
  expect(nearest('Power', ['Rates', 'Loan'])).toEqual([]);
  expect(nearest('fuel', ['Fuel '])).toEqual(['Fuel ']);
});
