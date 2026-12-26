import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { investmentsCopy, LIST } from '../sample/investments';
import { TODAY } from '../sample/loaded';
import { FAKE_SHARES, fakeClose, fakePrices } from '../sample/shares';
import { fakeRows } from '../sample/world';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { copyForApp, readForApp, workbookOf, type AppPart } from './forApp';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { followShares, linkedShares } from './linkedShares';
import { pricesFor } from './googlePrices';
import { readPrices } from './prices';
import { Fault } from './sheetFormula';
import { workbookCopy } from './spreadsheet';
import { calcOf } from './tabCalc';
import { enterCells, placeOf, readTyped, tabsForGoogle } from './tabEdit';
import { insertRows, removeRows } from './tabRows';
import { cellIn } from './tabs';
import { changeInside, inside, takeWorkbook, titlesOf, workbookIn, type OtherWorkbook } from './workbooks';
import { openWorkbook } from './xlsx';

const NOW = 46406.5;
const finance = openWorkbook(appSheet(fakeRows()).bytes);
const theirs = openWorkbook(investmentsCopy().bytes);
const part = (await readForApp(null, finance, { file: 'copy.xlsx', at: TODAY })) as AppPart;
const KEY = workbookOf(part, theirs)!;
const FILE = { name: 'Investments - sample.xlsx', modified: Date.parse('2027-01-18T00:00:00Z') };
const start = mergeGoogle(emptyBook(), readGoogleCopy(finance, TODAY), 'copy.xlsx', TODAY).book;
const { book, check } = takeWorkbook(start, KEY, theirs, FILE);
const later = readPrices(fakePrices(['ZZKL.NZ', 'ZZDS.AX', 'ZZZQ', 'QZZX', 'NZDUSD=X', 'NZDAUD=X'], new Date('2027-01-20T01:00:00Z')))!;

const tabOf = (b: Book, name: string) => workbookIn(b, KEY)!.tabs.find((t) => t.name === name)!;
const at = (b: Book, tab: string, cell: string) => cellIn(tabOf(b, tab), placeOf(cell).row, placeOf(cell).col);
const value = (b: Book, tab: string, cell: string, prices: typeof later | null = null) => {
  const v = calcOf(inside(b, KEY)!, NOW, undefined, undefined, pricesFor(workbookIn(b, KEY)!, prices)).value(tab, placeOf(cell).row, placeOf(cell).col);
  return v instanceof Fault ? v.name : v;
};
const type = (b: Book, tab: string, cells: Record<string, string>) =>
  changeInside(b, KEY, (its) => enterCells(its, tab, Object.entries(cells).map(([cell, text]) => ({ ...placeOf(cell), to: text ? readTyped(text, undefined, true) : null }))));
/** Where the app reads the list, by its settings. */
const rangeIn = (b: Book) => b.tabs.find((t) => t.name === 'AppConfig')!.cells.find((line) => line[1]?.v === 'owned')![4]!.v;

describe('another workbook that the app reads', () => {
  it('is known by its tabs', () => {
    expect(KEY).toBe('funds_workbook');
    expect(workbookOf(part, finance)).toBeUndefined();
    expect(workbookOf(null, theirs)).toBeUndefined();
  });

  it('comes in whole, and every formula comes to the same as in Google', () => {
    expect(workbookIn(book, KEY)).toMatchObject({ file: FILE.name, made: '2027-01-18T00:00:00.000Z', away: {} });
    expect(workbookIn(book, KEY)!.tabs.map((t) => t.name)).toEqual(theirs.names);
    expect(check).toMatchObject({ file: FILE.name, clashes: [], tabs: { differences: [] } });
    expect(check.tabs.checked).toBeGreaterThan(10);
    // The list is longer than the tab that adds it up, where the download had ended the ranges.
    expect(value(book, 'By kind', 'B5')).toBeCloseTo(theirs.sheet('By kind')!.number(5, 2)!, 6);
    expect(at(book, 'By kind', 'B5')!.f).toBe(`SUM('${LIST}'!C$2:C)`);
  });

  it('is in the master file', () => {
    const again = readBook(writeBook(type(book, LIST, { C2: '8000' })));
    expect(again.workbooks).toEqual(type(book, LIST, { C2: '8000' }).workbooks);
    // One from before had none.
    expect(readBook(writeBook(start).replace(/ "workbooks": \[\n \],\n/, '')).workbooks).toEqual([]);
  });

  it('keeps what was changed here through a fresh copy, and leaves the finance sheet alone', () => {
    const changed = type(book, LIST, { C2: '8000' });
    expect(changed.tabs).toBe(book.tabs);
    expect(value(changed, 'By kind', 'B5')).toBeCloseTo((value(book, 'By kind', 'B5') as number) + 100, 6);
    expect(tabsForGoogle(changed)).toBeNull();
    expect(tabsForGoogle(inside(changed, KEY)!)!.blocks).toMatchObject([{ tab: LIST, from: 'C2', text: '8000' }]);
    const fresh = takeWorkbook(changed, KEY, theirs, { ...FILE, modified: FILE.modified + 1000 });
    expect(at(fresh.book, LIST, 'C2')!.v).toBe(8000);
    expect(fresh.book.workbooks).toHaveLength(1);
    expect(fresh.check.clashes).toEqual([]);
  });

  it('moves what the app reads in it with its rows', () => {
    const [from, to] = String(rangeIn(book)).split(':');
    const more = changeInside(book, KEY, (its) => insertRows(its, LIST, 4, 2, 4));
    expect(rangeIn(more)).toBe(`${from}:${to.replace(/\d+/, (n) => String(Number(n) + 2))}`);
    expect(value(more, 'By kind', 'B5')).toBeCloseTo(value(book, 'By kind', 'B5') as number, 6);
    const back = changeInside(more, KEY, (its) => removeRows(its, LIST, 4, 2).book);
    expect(rangeIn(back)).toBe(rangeIn(book));
    // A tab with the same name in the finance sheet is another one.
    expect(rangeIn(insertRows(book, 'Later', 2, 1, 2))).toBe(rangeIn(book));
  });

  it('is the same book when nothing changes', () => {
    expect(changeInside(book, KEY, (its) => its)).toBe(book);
    expect(changeInside(book, 'another', () => emptyBook())).toBe(book);
  });

  it('goes to the app, worked out with the newest prices', () => {
    const data = (b: Book, prices: typeof later | null = null) => copyForApp(b, part, '2027-01-20T01:00:00Z', prices).sheet.datasets.owned;
    const now = data(book, later);
    expect(now).toHaveLength(data(book).length);
    expect(now).not.toEqual(data(book));
    expect(JSON.stringify(data(type(book, LIST, { C2: '8000' })))).toContain('$8,000');
    expect(copyForApp(start, part, '2027-01-20T01:00:00Z').sheet.datasets.owned).toBeUndefined();
  });

  it('has the rate at the end of a month once it is over, and keeps those that Google had', () => {
    const rates = (p: typeof later | null) => Array.from({ length: 8 }, (_, i) => value(book, 'Month ends', `B${i + 2}`, p));
    const [was, is] = [rates(null), rates(later)];
    expect(is.slice(0, 5)).toEqual(was.slice(0, 5));
    expect([was.slice(5), is.slice(6)]).toEqual([['', '', ''], ['', '']]);
    expect(is[5]).toBeCloseTo(1 / fakeClose('NZDUSD=X', '2027-01-01'), 9);
  });
});

describe('prices in it', () => {
  const zed = `C${FAKE_SHARES.findIndex((s) => s.symbol === 'ZZZQ') + 6}`;

  it('are MarketMonitor’s once those are newer', () => {
    const google = at(book, LIST, zed)!.v;
    expect(value(book, LIST, zed)).toBe(google);
    expect(value(book, LIST, zed, later)).not.toBe(google);
    const newer = takeWorkbook(book, KEY, theirs, { ...FILE, modified: Date.parse('2027-01-21T00:00:00Z') }).book;
    expect(value(newer, LIST, zed, later)).toBe(google);
  });

  it('are missing for something new until there is one, and so is what adds it up', () => {
    const more = type(book, LIST, { C11: '=10*GOOGLEFINANCE("NYSE:NOPE")', D11: 'Shares' });
    expect([value(more, LIST, 'C11', later), value(more, 'By kind', 'B2', later)]).toEqual(['#N/A', '#N/A']);
  });
});

describe('how many shares there are', () => {
  it('is what the workbook says', () => {
    const linked = linkedShares(book, NOW)!;
    expect(linked).toMatchObject({ key: KEY, lost: [] });
    expect(linked.shares.map((s) => [s.symbol, s.units])).toEqual(FAKE_SHARES.map((s) => [s.symbol, s.units]));
    expect(linkedShares(start, NOW)).toBeNull();
    expect(followShares(start, null, '2027-01-20', NOW)).toBe(start);
  });

  it('follows it, and leaves the others as they are', () => {
    const own = { in: book.holdings.find((h) => h.name === 'Retirement fund')!.key, name: 'My own', symbol: 'ZZZQ', units: 3 };
    const followed = followShares({ ...book, shares: [own] }, null, '2027-01-20', NOW);
    expect(followed.shares).toHaveLength(FAKE_SHARES.length + 1);
    expect(followed.shares).toContainEqual(own);
    expect(followShares(followed, null, '2027-01-20', NOW)).toBe(followed);
    const f = at(book, LIST, 'C8')!.f!;
    const more = followShares(type(followed, LIST, { C8: `=${f.replace(/^22\*/, '30*')}` }), null, '2027-01-20', NOW);
    expect(more.shares!.find((s) => s.name === 'Zedcorp')!.units).toBe(30);
  });
});

describe('its copy as a spreadsheet', () => {
  const copy = openWorkbook(workbookCopy(book, KEY, 'v3', '2027-01-20T01:00:00Z', later));

  it('has all of its tabs, with formulas that other programs can work out', () => {
    expect(copy.names).toEqual([...theirs.names, 'About this copy']);
    expect(copy.sheet('By kind')!.get(5, 2)).toMatchObject({ f: `SUM('${LIST}'!C$2:C1048576)` });
    expect(copy.sheet('By kind')!.number(5, 2)).toBeCloseTo(value(book, 'By kind', 'B5', later) as number, 6);
  });

  it('has the values alone where Google fills more than one cell', () => {
    expect(copy.sheet('Prices by week')!.get(1, 1)).toEqual(expect.not.objectContaining({ f: expect.anything() }));
    expect(copy.sheet('Prices by week')!.number(3, 2)).toBe(theirs.sheet('Prices by week')!.number(3, 2));
  });

  it('comes back into the tool the same', () => {
    const again = takeWorkbook(start, KEY, copy, FILE);
    expect(again.check.tabs.differences).toEqual([]);
  });
});

describe('what it is called', () => {
  const of = (...files: string[]) => files.map((file, i): OtherWorkbook => ({ key: `k${i}`, file, made: TODAY, tabs: [], gone: [], away: {} }));
  it.each<[string[], string[], string[]]>([
    [['Investments - 2026.xlsx'], [], ['Investments']],
    [['Investments - 2026 (2).xlsx'], ['investments'], ['Investments - 2026']],
    [['Costs.xlsx', 'Costs (1).xlsx'], [], ['Costs', 'Costs 2']],
    [['Costs - home.xlsx', 'Costs - car.xlsx'], [], ['Costs', 'Costs - car']],
  ])('%s beside %s is %s', (files, taken, is) => expect([...titlesOf(of(...files), taken).values()]).toEqual(is));
});
