import { describe, expect, it } from 'vitest';
import { googleCopy, planCell, type FakeSheetOptions } from '../sample/files';
import { FAKE_CHILD, FAKE_HOLDINGS } from '../sample/holdings';
import { loadedBook, sheetCopy, TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { compareWithGoogle } from './compare';
import { monthRange } from './dates';
import { readGoogleCopy } from './googleCopy';
import { mainOf } from './planColumns';
import { colLetters, openWorkbook, type Cell } from './xlsx';

const { places } = googleCopy(fakeRows());
const rowOf = (month: string) => monthRange('2025-10', month).length + 3;
const cellOf = (name: string, month: string) => `${colLetters(places.worth[name])}${rowOf(month)}`;

/** The sheet with some cells changed: by the name of a holding, "wealth" or a number of a column, and its month or row. */
function read(cells: [what: string | number, when: string | number, cell: Cell][] = [], options: FakeSheetOptions = {}, today = TODAY) {
  const wb = openWorkbook(googleCopy(fakeRows(), options).bytes);
  const plan = wb.sheet('Plan')!;
  for (const [what, when, cell] of cells) plan.set(typeof when === 'number' ? when : rowOf(when), typeof what === 'number' ? what : what === 'wealth' ? places.wealth : places.worth[what], cell);
  const copy = readGoogleCopy(wb, today);
  return { copy, ...copy.planning.holdings! };
}

const sheet = read();
const one = (name: string, from = sheet) => from.holdings.find((h) => h.name === name)!;

describe('reading what everything is worth', () => {
  it('finds each of them, in the sheet’s order, and knows what they are', () => {
    expect(sheet.holdings.map((h) => [h.name, h.is, h.under])).toEqual([
      ['Everyday', 'apart', 'End of the month'],
      ['Everyday - 21st', 'account', undefined],
      ['Credit card', 'loan', undefined],
      ['House loan', 'loan', undefined],
      ...['Old fund', 'Retirement fund', 'Index fund', 'Bonus saver', 'US shares'].map((name) => [name, 'investment', undefined]),
      // The sheet's own total leaves this one out, but its rows are here.
      ['Wise', 'account', undefined],
      ['Put in', 'apart', FAKE_CHILD.heading],
      ['Worth', 'apart', FAKE_CHILD.heading],
      ['USD', 'rate', 'Exchange rates'],
      ['AUD', 'rate', 'Exchange rates'],
    ]);
    expect(sheet.columns).toEqual(Object.fromEntries(sheet.holdings.map((h) => [h.key, places.worth[h.name]])));
  });

  it('knows how much each of them is expected to grow, and which cell says so', () => {
    const grows = Object.fromEntries(sheet.holdings.flatMap((h) => (h.rate === undefined ? [] : [[h.name, h.rate]])));
    expect(grows).toEqual({ ...Object.fromEntries(FAKE_HOLDINGS.flatMap((h) => (h.expected ? [[h.name, h.expected.a]] : []))), Worth: FAKE_CHILD.expected });
    expect(sheet.growth).toEqual(Object.fromEntries(Object.entries(places.growth).map(([name, cell]) => [one(name).key, cell])));
  });

  it('knows what is paid in: columns of the plan, the same amount every month, or both', () => {
    expect(sheet.holdings.filter((h) => h.paid || h.plus).map((h) => [h.name, h.paid, h.plus])).toEqual([
      ['Everyday', ['= left over'], undefined],
      // It has no forecast, so it goes on like the one for the end of the month.
      ['Everyday - 21st', ['= left over'], undefined],
      ['House loan', ['loan'], undefined],
      ['Old fund', ['# old fund'], undefined],
      ['Retirement fund', undefined, 95],
      ['Index fund', ['index fund', '# fund from work'], undefined],
      ['Bonus saver', ['# bonus saver'], undefined],
      ['Put in', undefined, FAKE_CHILD.put],
      ['Worth', undefined, FAKE_CHILD.put],
    ]);
    // It is paid after the day that the values are for.
    expect(one('House loan')).toMatchObject({ later: true, interest: 'loan interest' });
  });

  it('reads the values up to this month as they were typed, and none of the forecasts', () => {
    expect(Object.keys(sheet.worth)).toEqual(monthRange('2025-10', '2026-12'));
    expect(sheet.expect).toEqual({});
    expect(sheet.worth['2026-06']).toMatchObject({ '$ credit card': expect.any(Number), '$ us shares': expect.stringMatching(/^\d+(\.\d+)?\/usd$/), '$ bonus saver': expect.stringMatching(/\+1000$/), '$ usd': expect.any(Number) });
    // The same as the month before with something more isn't a value.
    expect([sheet.worth['2025-10']['$ put in'], sheet.worth['2025-11']['$ put in']]).toEqual([FAKE_CHILD.start, undefined]);
    expect(sheet.days).toEqual({ '2025-11': 19 });
    expect(sheet.dates).toBe(places.dates);
  });

  it('gets the same forecasts and totals', () => {
    const { copy } = sheet;
    const c = compareWithGoogle(loadedBook(copy), copy);
    expect(c.months.flatMap((m) => m.differences)).toEqual([]);
    // Everything that counts, in every month that is ahead.
    expect(sheet.figures.map((f) => f.month)).toEqual(sheet.holdings.filter((h) => sheet.figures.some((f) => f.key === h.key)).flatMap(() => monthRange('2027-01', '2028-12')));
    expect(sheet.figures.find((f) => f.name === 'Index fund')).toMatchObject({ cell: cellOf('Index fund', '2027-01'), of: 'forecast' });
  });

  it('takes the days of the month from the sheet, whatever year it is', () => {
    // Nothing is typed for a month that hasn't begun, whenever the copy is loaded.
    const later = read([], { valued: '2026-11' }, '2027-03-05');
    expect(Object.keys(later.worth)).toEqual(monthRange('2025-10', '2026-11'));
    expect(later.figures[0].month).toBe('2026-12');
  });
});

describe('what isn’t as usual', () => {
  it('keeps a forecast that was typed in, or that the sheet works out in its own way', () => {
    // In the last month, so that nothing in the sheet goes on from it.
    const cells = read([
      ['Bonus saver', '2028-12', { v: 7000 }],
      ['Index fund', '2028-12', { f: '30000+500', v: 30500 }],
      ['US shares', '2028-12', { f: 'VLOOKUP(A42,Other!A1:B9,2)', v: 11111 }],
    ]);
    expect(cells.expect).toEqual({ '2028-12': { '$ us shares': 11111, '$ bonus saver': 7000, '$ index fund': '30000+500' } });
    expect(one('Bonus saver', cells)).toEqual(one('Bonus saver'));
  });

  it('takes nothing for some months in a row for nothing left, and one empty month for one that was forgotten', () => {
    const empty = read([['US shares', '2026-05', {}], ['US shares', '2026-06', {}], ['Retirement fund', '2026-08', {}]]);
    expect(['2026-05', '2026-06', '2026-07'].map((m) => empty.worth[m]['$ us shares'])).toEqual([0, undefined, expect.any(String)]);
    expect(empty.worth['2026-08']['$ retirement fund']).toBeUndefined();
    // This one was emptied in the sheet after it was closed.
    expect(['2025-11', '2025-12', '2026-01'].map((m) => sheet.worth[m]['$ old fund'])).toEqual([expect.any(Number), 0, undefined]);
  });

  it('gives two of the same name a key of their own, and the one that counts comes first', () => {
    const names = read([['Everyday', 3, { v: 'Savings pot' }], ['Everyday - 21st', 3, { v: 'Savings pot' }]]);
    expect(names.holdings.filter((h) => h.name === 'Savings pot').map((h) => [h.key, h.is])).toEqual([['$ savings pot 2', 'apart'], ['$ savings pot', 'account']]);
  });

  it('counts everything when the sheet has no total of it', () => {
    const alone = read(monthRange('2025-10', '2028-12').map((m) => ['wealth', m, {}] as const));
    expect(alone.holdings.filter((h) => h.is === 'apart').map((h) => h.name)).toEqual([]);
    expect(alone.holdings.filter((h) => h.is === 'rate').map((h) => h.name)).toEqual(['USD', 'AUD']);
  });

  it('finds nothing in a sheet that only has a plan', () => {
    const wb = openWorkbook(googleCopy(fakeRows()).bytes);
    const plan = wb.sheet('Plan')!;
    for (const [row, col] of [...plan.cells()]) if (col > places.worth.Everyday - 5) plan.set(row, col, {});
    const { planning } = readGoogleCopy(wb, TODAY);
    expect([planning.holdings, planning.place!.growth]).toEqual([undefined, undefined]);
    // Without anything that is paid from it, one of its columns only says more about the one beside it.
    expect(mainOf(planning.plan).map((c) => c.name)).toEqual(mainOf(sheetCopy().planning.plan).map((c) => c.name).filter((n) => n !== 'Fund from work'));
    expect(planning.plan.find((c) => c.name === 'Fund from work')).toMatchObject({ under: '# old fund', detail: { year: 'sum' } });
  });
});

describe('a column that no total of the plan has', () => {
  it('is read when something is paid from it as well as from the plan', () => {
    const { plan, typed } = sheetCopy().planning;
    expect(plan.find((c) => c.name === 'Fund from work')).toMatchObject({ key: '# fund from work', holds: 'typed', income: false });
    expect(plan.filter((c) => [...(c.adds ?? []), ...(c.takes ?? [])].includes('# fund from work'))).toEqual([]);
    expect(typed['2026-05']['# fund from work']).toBe(120);
    expect(planCell('Fund from work', '2025-10')).toMatch(/^A[A-Z]4$/);
  });
});
