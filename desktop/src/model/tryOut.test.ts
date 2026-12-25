import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, type Book } from './book';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle } from './googleSync';
import { planByAge, planIn } from './graphs';
import { makesADifference, pathOf } from './planRisks';
import { calcOf, sheetTime } from './tabCalc';
import { enterCells, placeOf, readTyped } from './tabEdit';
import { cellIn } from './tabs';
import { differencesIn, inFormula, knobsIn, reachOf, spendingIn, spendingRows, withColumn, withSpending } from './tryOut';
import { openWorkbook } from './xlsx';

const NOW = new Date(TODAY);
const HEADERS = { age: 'age', year: 'year', investments: 'at the start', expenses: 'spent' };
const PLAN = 'Stop early';
const mine = mergeGoogle(emptyBook(), readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY), 'copy.xlsx', TODAY).book;
const type = (b: Book, cells: Record<string, string>) => enterCells(b, PLAN, Object.entries(cells).map(([cell, text]) => {
    const { look, ...to } = readTyped(text);
    return { ...placeOf(cell), to: Object.keys(to).length ? to : null, ...(look ? { look } : {}) };
  }));
const read = (b: Book) => {
  const tab = b.tabs.find((t) => t.name === PLAN)!;
  const place = planIn(tab, HEADERS)!;
  return { tab, place, plan: planByAge(tab, place, calcOf(b, sheetTime(NOW)), null, { row: 0, col: 3 }, 2026)! };
};
const knobs = (b: Book) => {
  const { tab, place, plan } = read(b);
  return knobsIn(tab, place, plan);
};
const path = (b: Book) => pathOf(b, PLAN, HEADERS, 3, NOW)!.now;
const close = (a: number[], b: number[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 4));
};

describe('what there is to try out', () => {
  it('is what the plan goes by, and not how old someone is or what is worked out', () => {
    expect(knobs(mine)).toEqual([
      { cell: 'B4', row: 4, col: 2, name: 'Return a year', says: '5%', step: 0.005, isPercent: true },
      { cell: 'B7', row: 7, col: 2, name: 'Put in a year', says: '12000', step: 500 },
      { cell: 'B8', row: 8, col: 2, name: 'Stop at age', says: '59', step: 1 },
    ]);
    // Something typed beside it doesn't count until a formula of the plan looks at it.
    const noted = type(mine, { C7: 'Slower', D7: '7' });
    expect(knobs(noted).map((k) => k.cell)).toEqual(['B4', 'B7', 'B8']);
    expect(knobs(type(noted, { B5: '=40000+D7' })).map((k) => k.cell)).toEqual(['B4', 'B7', 'B8', 'D7']);
  });

  it('has the words that the formulas ask for', () => {
    const b = type(mine, { D4: 'Y', D5: 'Mid', D6: 'Anything', B5: '=IF(D4="Y",1000,0)+IF($D$5="Low",30000,IF("High"=D5,50000,40000))+LEN(D6)' });
    expect(knobs(b).filter((k) => k.col === 4).map((k) => [k.cell, k.options, k.step])).toEqual([
      ['D4', ['Y', 'N'], undefined],
      ['D5', ['Low', 'High', 'Mid'], undefined],
    ]);
  });

  it('knows what is only about one column', () => {
    const b = type(mine, { E8: '2%', E11: '=IF(A11<$B$8,0,$B$5*(1+$E$8)^(B11-$B$11))' });
    expect(knobs(b).at(-1)).toMatchObject({ cell: 'E8', name: 'Spent', isDetail: true, step: 0.005 });
    expect(knobs(b).filter((k) => k.isDetail)).toHaveLength(1);
  });

  it('takes steps that fit the number', () => {
    const steps = ['30%', '6%', '1%', '0.3', '45', '2.5', '450', '9000', '1800000', '-9000'].map((says) => knobs(type(mine, { B7: '', D7: says, B5: '=40000+D7' })).find((k) => k.cell === 'D7')!.step);
    expect(steps).toEqual([0.05, 0.005, 0.001, 0.05, 1, 0.1, 20, 200, 50000, 200]);
  });

  it('only shows what changes the plan', () => {
    // A formula looks at D7, and nothing comes of it.
    const b = type(mine, { D7: '7', D8: 'N', B5: '=40000+D7*0+IF(D8="Y",5000,0)' });
    const { tab, plan } = read(b);
    const counts = (cell: string) => makesADifference(b, tab, HEADERS, plan, knobs(b).find((k) => k.cell === cell)!, NOW);
    expect(['B4', 'B7', 'B8', 'D7', 'D8'].map(counts)).toEqual([true, true, true, false, true]);
  });
});

describe('looking for what a cell goes by', () => {
  it('follows formulas, areas and names of the tab itself, and ends when they go round', () => {
    const b = type(mine, { D3: '=SUM(D4:D5)', D4: "='Stop early'!D6", D5: '=D3', D6: "='Loan faster'!B1+7" });
    const seen = reachOf(b.tabs.find((t) => t.name === PLAN)!, [placeOf('D3')]);
    expect([...seen].sort((x, y) => x - y)).toEqual(['D3', 'D4', 'D5', 'D6'].map((c) => placeOf(c).row * 10_000 + placeOf(c).col));
  });
});

describe('spending more or less', () => {
  const { tab, place, plan } = read(mine);
  const col = spendingIn(tab, place, HEADERS);
  const rows = spendingRows(tab, plan, col);

  it('knows the column, and the years that it counts in', () => {
    expect([col, rows[0], rows.at(-1)]).toEqual([5, 12, 55]);
    expect(spendingIn(tab, place, { ...HEADERS, expenses: 'not there' })).toBe(0);
    expect(spendingRows(tab, plan, 0)).toEqual([]);
    // The last year's spending is for a year that the plan doesn't have.
    expect(plan.rows.at(-1)).toBe(56);
  });

  it('comes to the same as formulas that someone changes by hand', () => {
    const byHand = type(mine, Object.fromEntries(rows.map((row) => [`E${row}`, `=${cellIn(tab, row, 5)!.f}+1500`])));
    close(path(withSpending(mine, PLAN, col, rows, 1500)), path(byHand));
    const less = path(withSpending(mine, PLAN, col, rows, -1500));
    expect(less.at(-1)!).toBeGreaterThan(path(mine).at(-1)!);
    // $1,500 more in the second year, and half a year's return on it.
    expect(path(withSpending(mine, PLAN, col, rows, 1500))[2]).toBeCloseTo(plan.now[2] - 1500 * 1.025, 4);
  });

  it('leaves the book alone', () => {
    expect(withSpending(mine, PLAN, col, rows, 0)).toBe(mine);
    withSpending(mine, PLAN, col, rows, 1500);
    close(path(mine), plan.now);
  });

  it('does it with cells that have a number, a text or nothing as well', () => {
    const b = withColumn(type(mine, { D3: '-5', D4: '=2+1', D5: 'Text' }), PLAN, 4, [3, 4, 5, 6, 7], (x, i) => (i === 4 ? null : `${x}*2+${inFormula(-1)}`));
    const calc = calcOf(b, sheetTime(NOW));
    expect([3, 4, 5, 6, 7].map((row) => calc.value(PLAN, row, 4))).toEqual([-11, 5, -1, -1, null]);
  });
});

describe('counting what is different', () => {
  it('goes by what was typed, wherever it is', () => {
    const at = (b: Book) => b.tabs.find((t) => t.name === PLAN)!;
    expect(differencesIn(at(mine), at(mine))).toBe(0);
    expect(differencesIn(at(mine), at(type(mine, { B4: '6%', B7: '', J80: 'New' })))).toBe(3);
    expect(differencesIn(at(type(mine, { B4: '6%', J80: 'New' })), at(mine))).toBe(2);
    expect(differencesIn(at(mine), at(type(mine, { B4: '5%' })))).toBe(0);
  });
});
