import { describe, expect, it } from 'vitest';
import { googleCopy, planCell } from '../sample/files';
import { loadedBook, TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import type { Book } from './book';
import { monthRange } from './dates';
import type { Entry } from './entry';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { addHolding, changeHolding, enterWorth, GROWTH, worthAt } from './holdingEdit';
import { worthsOf } from './holdings';
import { holdingsForGoogle, isWorthForGoogle } from './holdingsToGoogle';
import { planForGoogle } from './planToGoogle';
import { addYear } from './planYears';
import { shape } from './shape';
import { colLetters, colNumber, openWorkbook } from './xlsx';

const book = loadedBook();
const { places } = googleCopy(fakeRows());
const rowOf = (month: string) => monthRange('2025-10', month).length + 3;
const cellOf = (name: string, month: string) => `${colLetters(places.worth[name])}${rowOf(month)}`;
const type = (b: Book, cells: Record<string, Entry | null>, today = TODAY) => enterWorth(b, Object.entries(cells).map(([at, entry]) => ({ when: at.split('|')[1], key: `$ ${at.split('|')[0]}`, entry })), today);
const december = ['Everyday - 21st', 'Credit card', 'House loan', 'Retirement fund', 'Index fund', 'Bonus saver', 'US shares', 'Wise'];

/** The sheet after everything on offer was pasted into it, loaded again. Every formula comes to what the tool has for it. */
function pasted(b: Book, now = '2026-12-22T09:00:00Z') {
  const wb = openWorkbook(googleCopy(fakeRows()).bytes);
  const grid = wb.sheet('Plan')!;
  const p = holdingsForGoogle(b)!;
  const w = worthsOf(b);
  const at = b.google!.plan!;
  const [months, keys] = [at.rows, at.columns].map((o) => new Map(Object.entries(o).map(([k, n]) => [n, k])));
  for (const block of p.blocks) {
    const [, letters, first] = block.cell.match(/^([A-Z]+)(\d+)$/)!;
    block.text.split('\n').forEach((line, i) => line.split('\t').forEach((t, j) => {
      const [row, col] = [Number(first) + i, colNumber(letters) + j];
      const percent = t.match(/^=(.*)%\/12$/);
      if (t === '') grid.set(row, col, {});
      else if (percent) grid.set(row, col, { f: t.slice(1), v: Number(percent[1]) / 1200 });
      else if (t.startsWith('=')) grid.set(row, col, { f: t.slice(1), v: grid.number(row, col) ?? 0 });
      else grid.set(row, col, { v: Number(t) });
    }));
  }
  for (const [row, col, { f }] of [...grid.cells()]) {
    const v = f && keys.get(col)?.startsWith('$ ') && months.has(row) ? w.at(months.get(row)!, keys.get(col)!) : undefined;
    if (v !== undefined) grid.set(row, col, { f, v });
  }
  for (const e of p.empty) grid.set(Number(e.cell.replace(/\D+/, '')), colNumber(e.cell.replace(/\d+/, '')), {});
  return mergeGoogle(b, readGoogleCopy(wb, now), 'later.xlsx', now);
}

describe('values for the Google sheet', () => {
  it('are none before anything is changed, or without a sheet', () => {
    expect(holdingsForGoogle(book)).toBeNull();
    expect(holdingsForGoogle({ ...type(book, { 'wise|2026-12': 5 }), google: undefined })).toBeNull();
    // What is typed in Planning is for the other list.
    expect(planForGoogle(type(book, { 'wise|2026-12': 5 }))).toBeNull();
  });

  it('come in one block for a month, over the day of the values and over what stayed the same', () => {
    const b = type(book, { 'everyday - 21st|2026-12': 1500, 'credit card|2026-12': -900.5, 'index fund|2026-12': '24000+650', 'us shares|2026-12': '6100/usd' });
    const { blocks, empty, noRow } = holdingsForGoogle(b)!;
    expect([empty, noRow]).toEqual([[], []]);
    expect(blocks).toEqual([{
      cell: cellOf('Everyday - 21st', '2026-12'), names: ['Everyday - 21st', 'Credit card', 'Index fund', 'US shares'], from: '2026-12', to: '2026-12', cells: 4, same: 5,
      // The old fund is gone, so its cell stays empty.
      text: ['1500', '=DATE(2026,12,21)', '-900.5', String(book.worth['2026-12']['$ house loan']), '0', String(book.worth['2026-12']['$ retirement fund']), '=24000+650', String(book.worth['2026-12']['$ bonus saver']), `=6100/${cellOf('USD', '2026-12')}`].join('\t'),
    }]);
  });

  it('never go over a formula that makes the sheet’s own forecast', () => {
    // It is January, and only two of them are typed in yet.
    const b = type(book, { 'retirement fund|2027-01': 45000, 'us shares|2027-01': 11000 }, '2027-01-21');
    expect(holdingsForGoogle(b)!.blocks.map((x) => [x.cell, x.text, x.same])).toEqual([[cellOf('Retirement fund', '2027-01'), '45000', 0], [cellOf('US shares', '2027-01'), '11000', 0]]);
    // Nothing is left of the old fund, so there that does no harm.
    const over = holdingsForGoogle(type(b, { 'house loan|2027-01': -126000 }, '2027-01-21'))!.blocks[0];
    expect([over.names, over.text]).toEqual([['House loan', 'Retirement fund'], '-126000\t\t45000']);
  });

  it('go together when the same ones changed in some months in a row', () => {
    const b = type(book, { 'index fund|2026-09': 1, 'index fund|2026-10': 2, 'index fund|2026-12': 3, 'bonus saver|2026-12': 4 });
    expect(holdingsForGoogle(b)!.blocks.map((x) => [x.cell, x.from, x.to, x.cells, x.text])).toEqual([
      [cellOf('Index fund', '2026-09'), '2026-09', '2026-10', 2, '1\n2'],
      [cellOf('Index fund', '2026-12'), '2026-12', '2026-12', 2, '3\t4'],
    ]);
  });

  it('use the last exchange rate there is when the month has none', () => {
    const b = type(book, { 'us shares|2027-01': '6200/usd' }, '2027-01-21');
    expect(holdingsForGoogle(b)!.blocks[0].text).toBe(`=6200/${cellOf('USD', '2026-12')}`);
    const mine = type(addHolding(book, { name: 'GBP', is: 'rate' }).book, { 'gbp|2026-12': 0.45, 'us shares|2026-12': '450/gbp' });
    expect(holdingsForGoogle(mine)).toMatchObject({ blocks: [{ text: '=450/0.45' }], noColumn: ['GBP'] });
  });

  it('make a cell go on from the month before again when it was emptied', () => {
    const b = type(book, { 'index fund|2026-12': null, 'house loan|2026-12': null, 'retirement fund|2026-12': null, 'credit card|2026-12': null, 'usd|2026-12': null });
    const p = holdingsForGoogle(b)!;
    const [row, above] = [rowOf('2026-12'), rowOf('2026-11')];
    const on = (name: string) => `${colLetters(places.worth[name])}${above}`;
    const grows = (name: string) => `${on(name)}*${places.growth[name].replace(/(\d+)/, '$$$1')}`;
    const was = String(book.worth['2026-12']['$ us shares']);
    expect(was).toMatch(/usd$/);
    expect(p.blocks.flatMap((x) => x.text.split('\t'))).toEqual([
      `=${on('Credit card')}`,
      `=${on('House loan')}+${planCell('Loan', '2026-11')}`,
      '0',
      `=${on('Retirement fund')}+${grows('Retirement fund')}+95`,
      `=${on('Index fund')}+${grows('Index fund')}+${planCell('Index fund', '2026-12')}+${planCell('Fund from work', '2026-12')}`,
    ]);
    expect(p.empty).toEqual([{ cell: `${colLetters(places.worth.USD)}${row}`, name: 'USD', when: '2026-12' }]);
  });

  it('have how much each of them grows as a part of a year', () => {
    const b = type(book, { [`us shares|${GROWTH}`]: 0.095, [`bonus saver|${GROWTH}`]: 0.031, [`retirement fund|${GROWTH}`]: null, [`worth|${GROWTH}`]: 0.05 });
    expect(holdingsForGoogle(b)!.blocks.map((x) => [x.cell, x.names, x.text])).toEqual([
      [places.growth['Retirement fund'], ['Retirement fund'], '=0%/12'],
      [places.growth['Bonus saver'], ['Bonus saver', 'US shares'], '=3.1%/12\t=9.5%/12'],
      [places.growth.Worth, ['Worth'], '=5%/12'],
    ]);
    // This one has nothing there about growth.
    expect(holdingsForGoogle(type(book, { [`wise|${GROWTH}`]: 0.01 }))).toMatchObject({ blocks: [], noGrowth: ['Wise'] });
  });

  it('are done once they are in the sheet', () => {
    const cells = Object.fromEntries(december.map((name, i) => [`${name.toLowerCase()}|2026-12`, name === 'US shares' ? '6200/usd' : name === 'Bonus saver' ? '5000+1234.5' : (i % 3 ? -1 : 1) * (4000 + i / 4)]));
    const b = type(book, { ...cells, 'index fund|2027-04': 33000, 'everyday|2026-12': 2222.22, 'usd|2026-12': 0.5911, [`us shares|${GROWTH}`]: 0.095 });
    const m = pasted(b);
    expect([m.clashes, m.book.changed]).toEqual([[], {}]);
    expect([m.book.worth, m.book.expect]).toEqual([b.worth, b.expect]);
    expect(m.book.holdings).toEqual(b.holdings);
    expect(holdingsForGoogle(m.book)).toBeNull();
    // One that was emptied comes back as a formula.
    const empty = pasted(type(book, { 'index fund|2026-12': null }));
    expect([empty.book.changed, worthAt(empty.book, '2026-12', '$ index fund')]).toEqual([{}, null]);
  });
});

describe('what the sheet has no place for', () => {
  it('stays here, and is named', () => {
    const { book: b, key } = addHolding(book, { name: 'Gold', is: 'investment' });
    const c = enterWorth(b, [{ when: '2026-12', key, entry: 700 }, { when: GROWTH, key, entry: 0.02 }], TODAY);
    expect(holdingsForGoogle(b)).toBeNull();
    expect(holdingsForGoogle(c)).toEqual({ tab: 'Plan', blocks: [], empty: [], noRow: [], noColumn: ['Gold'], noGrowth: [] });
    expect([isWorthForGoogle(c, '2026-12', key), isWorthForGoogle(type(book, { 'wise|2026-12': 5 }), '2026-12', '$ wise')]).toEqual([false, true]);
  });

  it('is a month without a row, but a year that was added says that for itself', () => {
    const b = type(addYear(book), { 'index fund|2029-03': 5 });
    expect(holdingsForGoogle(b)).toBeNull();
    expect(planForGoogle(b)!.newYear).toMatchObject({ year: '2029' });
    const short = { ...book, google: { ...book.google!, plan: { ...book.google!.plan!, rows: Object.fromEntries(Object.entries(book.google!.plan!.rows).filter(([m]) => m !== '2028-12')) } } };
    expect(holdingsForGoogle(type(short, { 'index fund|2028-12': 5 }))).toMatchObject({ blocks: [], noRow: ['2028-12'] });
  });

  it('is a formula with a column that only is here, so that cell is for you to fill', () => {
    const b = changeHolding(shape(book, [{ do: 'add', key: 'gold', name: 'Gold', is: 'category', income: false }]), '$ index fund', { name: 'Index fund', is: 'investment', paid: ['gold'] });
    expect(holdingsForGoogle(type(b, { 'index fund|2026-12': null }))).toMatchObject({ blocks: [], empty: [{ name: 'Index fund', when: '2026-12' }] });
  });
});
