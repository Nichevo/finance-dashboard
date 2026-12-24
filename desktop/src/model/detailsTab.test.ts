import { describe, expect, it } from 'vitest';
import { DETAILS, googleCopy, planCell } from '../sample/files';
import { sheetCopy, TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { monthRange } from './dates';
import { detailsOf } from './detailTable';
import { readGoogleCopy } from './googleCopy';
import { colNumber, openWorkbook, type Cell } from './xlsx';

const MONTHS = monthRange('2025-10', '2028-12');
const columnOf = (name: string) => colNumber(planCell(name, '2025-10').replace(/\d+/, ''));
const rowOf = (month: string) => Number(planCell('Power', month).replace(/\D+/, ''));

/** The planning tab with some cells changed: by the name of a column, and its month or row. */
function read(cells: [name: string, when: string | number, cell: Cell][] = []) {
  const wb = openWorkbook(googleCopy(fakeRows()).bytes);
  const plan = wb.sheet('Plan')!;
  for (const [name, when, cell] of cells) plan.set(typeof when === 'number' ? when : rowOf(when), columnOf(name), cell);
  return readGoogleCopy(wb, TODAY).planning;
}
/** Something else in a column, in every month. */
const every = (name: string, cell: (row: number, month: string) => Cell) => MONTHS.map((m): [string, string, Cell] => [name, m, cell(rowOf(m), m)]);
const one = (name: string, from = read()) => from.plan.find((c) => c.name === name)!;

describe('columns that say more about others', () => {
  const { planning } = sheetCopy();
  const details = detailsOf(planning.plan);

  it('are found in the sheet’s order, each with the one that it says more about', () => {
    const names = new Map(planning.plan.map((c) => [c.key, c.name]));
    expect(details.map((c) => [c.name, names.get(c.under!)])).toEqual([...DETAILS.map((d) => [d.name, d.about]), ['Cat food', 'Pets']]);
    // They stand behind the plan's own columns, and no total counts them.
    expect(planning.plan.slice(-details.length)).toEqual(details);
    expect(planning.plan.flatMap((c) => [...(c.adds ?? []), ...(c.takes ?? [])]).filter((key) => details.some((c) => c.key === key))).toEqual([]);
    expect(details.every((c) => planning.place!.columns[c.key] > 0)).toBe(true);
  });

  it('are written as in the sheet, and a year has what makes sense for them', () => {
    expect(Object.fromEntries(details.map((c) => [c.name, [c.detail!.year, `${c.detail!.sign ?? ''}${c.detail!.digits}`]]))).toEqual({
      Raise: ['average', '%1'], Days: ['sum', '0'], 'Price a unit': ['average', '$4'], 'Price a day': ['average', '$2'], Meter: ['last', '0'], Units: ['sum', '0'], Bill: ['sum', '$2'], 'Read by': ['sum', '0'],
      'Fruit and veg': ['sum', '$2'], 'Meat and fish': ['sum', '$2'], Bread: ['sum', '$2'], Litres: ['sum', '1'], 'Price a litre': ['average', '$2'], 'Cat food': ['sum', '0'],
    });
  });

  it('keep what is typed in and what is worked out, in every month', () => {
    const { entered, forecast, words } = planning;
    const bill = '[# units]*[# price a unit] + [# days]*[# price a day]';
    expect(entered['2025-10']).toMatchObject({ '# days': 31, '# price a unit': 0.2885, '# units': expect.any(Number), '# bill': bill });
    expect(entered['2026-11']).toMatchObject({ '# price a unit': 0.3012, '# units': '[# meter] - [# meter] last month', '# bill': bill, '# price a litre': 'if([# litres] > 0, [fuel]/[# litres], "")' });
    expect(entered['2028-03']).toMatchObject({ '# price a unit': 'last month', '# units': 'last year', '# bill': bill, power: '[# bill]' });
    expect([words['2026-10']['# read by'], words['2026-12'], entered['2026-10']['# read by']]).toEqual(['Us', { '# gift notes': 'Christmas' }, undefined]);
    expect(forecast['2026-11']['# bill']).toBeCloseTo(forecast['2026-11']['# units'] * 0.3012 + 30 * 0.95, 6);
  });

  it('are only there with a name, and with something in them', () => {
    const names = (from = read()) => detailsOf(from.plan).map((c) => c.name);
    expect(names(read([['Meat and fish', 3, {}], ...every('Bread', () => ({}))]))).toEqual(names().filter((n) => n !== 'Meat and fish' && n !== 'Bread'));
  });

  it('get a name and a key of their own when two are called the same', () => {
    const some = read([['Price a day', 3, { v: 'Price a unit' }], ['Bread', 3, { v: 'Price a unit' }]]);
    expect(detailsOf(some.plan).filter((c) => c.name.startsWith('Price a unit')).map((c) => [c.key, c.name, c.under])).toEqual([
      ['# price a unit', 'Price a unit', 'power'], ['# price a unit 2', 'Price a unit 2', 'power'], ['# price a unit 3', 'Price a unit', 'groceries'],
    ]);
    expect(some.entered['2026-11']['# bill']).toBe('[# units]*[# price a unit] + [# days]*[# price a unit 2]');
  });

  it('take a sum over some months, and a number that only goes up, for a reading', () => {
    const twelve = read(every('Bread', (row, m) => (m < '2026-09' ? {} : { v: 1, f: `SUM(${planCell('Meat and fish', m).replace(/\d+/, String(row - 11))}:${planCell('Meat and fish', m)})` })));
    expect(one('Bread', twelve).detail!.year).toBe('last');
    expect(twelve.entered['2026-11']['# bread']).toBe('12 months of [# meat and fish]');
    const typed = (value: (i: number) => number) => one('Bread', read(MONTHS.slice(0, 14).map((m, i) => ['Bread', m, { v: value(i) }]))).detail!.year;
    expect([typed((i) => 500 + i * 30), typed((i) => 500 + ((i * 7) % 5) * 30)]).toEqual(['last', 'sum']);
  });

  it('have as many digits as was typed, when the sheet has no way of writing them', () => {
    const digits = (values: number[]) => one('Bread', read(MONTHS.slice(0, 14).map((m, i) => ['Bread', m, { v: values[i % values.length] }]))).detail;
    expect([digits([4, 6, 5]), digits([4, 6.5, 5]), digits([4, 6.25, 5])]).toEqual([{ year: 'sum', digits: 0 }, { year: 'sum', digits: 1 }, { year: 'sum', digits: 2 }]);
  });

  it('can be a formula that the tool can’t follow, and then only its number is kept', () => {
    const { entered, figures } = read([['Units', '2026-08', { v: 512, f: `VLOOKUP(A14,Other!A1:B9,2)` }]]);
    expect(entered['2026-08']['# units']).toBe(512);
    expect(figures.filter((f) => f.key === '# units' && f.month === '2026-08')).toEqual([]);
  });
});
