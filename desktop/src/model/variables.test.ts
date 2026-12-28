import { describe, expect, it } from 'vitest';
import { appSheet } from '../sample/app';
import { TODAY } from '../sample/loaded';
import { fakeRows } from '../sample/world';
import { emptyBook, readBook, writeBook, type Book } from './book';
import { readGoogleCopy } from './googleCopy';
import { mergeGoogle, waiting } from './googleSync';
import { planByAge, planIn } from './graphs';
import { effectOf } from './planRisks';
import { NotAFormula } from './sheetFormula';
import { calcOf, sheetTime } from './tabCalc';
import { enterCells, placeOf, readTyped } from './tabEdit';
import { showLines } from './tabHidden';
import { insertRows } from './tabRows';
import { cellIn } from './tabs';
import { cellNames, groupsAbove, isAtTop, ownNames, renameHeading, setVariable, usersOf, variablesIn, withNames, withoutNames, withOwnWays, wrongWith } from './variables';
import { openWorkbook } from './xlsx';

const NOW = new Date(TODAY);
const HEADERS = { age: 'age', year: 'year', investments: 'at the start', expenses: 'spent' };
const PLAN = 'Stop early';
const copy = () => readGoogleCopy(openWorkbook(appSheet(fakeRows()).bytes), TODAY);
const mine = mergeGoogle(emptyBook(), copy(), 'copy.xlsx', TODAY).book;
const type = (b: Book, cells: Record<string, string>) => enterCells(b, PLAN, Object.entries(cells).map(([cell, text]) => {
    const { look, ...to } = readTyped(text);
    return { ...placeOf(cell), to: Object.keys(to).length ? to : null, ...(look ? { look } : {}) };
  }));
const read = (b: Book) => {
  const tab = b.tabs.find((t) => t.name === PLAN)!;
  const place = planIn(tab, HEADERS)!;
  const calc = calcOf(b, sheetTime(NOW));
  const plan = planByAge(tab, place, calc, null, { row: 0, col: 3 }, 2026)!;
  return { tab, place, plan, all: withOwnWays(variablesIn(tab, place, plan, calc), b.variables[PLAN]) };
};
const variable = (b: Book, cell: string) => read(b).all.find((v) => v.cell === cell)!;

describe('the variables of a plan', () => {
  it('are what stands above it and is looked at, with what they are called', () => {
    const { all, plan, tab } = read(mine);
    expect(all.map((v) => [v.cell, v.label, v.step, !!v.isWorkedOut])).toEqual([
      ['B3', 'Age now', 1, false],
      ['B4', 'Return a year', 0.005, false],
      ['B5', 'Spending a year', expect.any(Number), true],
      ['B6', 'Saved now', expect.any(Number), true],
      ['B7', 'Put in a year', 500, false],
      ['B8', 'Stop at age', 1, false],
    ]);
    expect(all.every((v) => v.isInPlan && v.isCalled && !v.isDetail && v.words?.col === 1 && v.words.row === v.row)).toBe(true);
    // What is worked out has what it comes to, and not a formula.
    expect(all[3].value).toBeCloseTo(plan.now[0], 6);
    expect(effectOf(mine, tab, HEADERS, plan, all[3], NOW)).not.toBeNull();
  });

  it('say so when one is how much more something gets', () => {
    const b = type(mine, { C9: '1%', D9: '2%', E9: '3%', F9: '4%', C12: '=G11+G11*C$9', D12: '=(1+$D$9)*100', E12: '=B12*$E$9', F12: '=C12+D12*F$9' });
    expect(read(b).all.filter((v) => v.row === 9).map((v) => v.name)).toEqual(['At the start growth', 'Put in growth', 'Spent', 'Growth']);
    expect(withNames('G11+G11*C$9+$E$9', cellNames(read(b).all))).toBe('G11+G11*[At the start growth]+$E$9');
  });

  it('have the numbers that nothing looks at after the others', () => {
    const noted = type(mine, { C7: 'Slower', D7: '7', D8: '=D7*2' });
    // D8 looks at D7, and the table doesn't look at D8.
    expect(read(noted).all.map((v) => [v.cell, v.isInPlan]).slice(6)).toEqual([['D7', false]]);
    // Words and what is worked out from them aren't there, and the others keep the names that they had.
    const loose = type(mine, { D9: '2%', E8: '400', E9: '3%', E12: '=B12*$E$9', F8: 'Later' });
    expect(read(loose).all.slice(6).map((v) => [v.cell, v.label, !!v.isUnused, v.isInPlan])).toEqual([['E9', 'Spent', false, true], ['D9', 'Put in', true, false], ['E8', 'Spent (E8)', true, false]]);
    expect(read(type(noted, { B5: '=40000+D8' })).all.map((v) => [v.cell, v.isInPlan]).slice(6)).toEqual([['D7', true]]);
  });

  it('say so when they are about a column that is out of sight here, and nothing in the plan goes by them', () => {
    const noted = type(mine, { C7: 'Slower', D7: '7' });
    const away = (b: Book) => read(b).all.filter((v) => v.isHidden).map((v) => v.cell);
    // Column B is out of sight in the second one as well, but the plan goes by what is in there.
    expect([noted, showLines(noted, PLAN, 'cols', [2, 4], false)].map(away)).toEqual([[], ['D7']]);
    const inSheet = { ...noted, tabs: noted.tabs.map((t) => (t.name === PLAN ? { ...t, hidden: { rows: [], cols: [4] } } : t)) };
    expect([inSheet, showLines(inSheet, PLAN, 'cols', [4], true)].map(away)).toEqual([['D7'], []]);
  });

  it('have the words that the formulas ask for', () => {
    const b = type(mine, { D4: 'Y', D5: 'Mid', D6: 'Anything', D7: 'TRUE', B5: '=IF(D4="Y",1000,0)+IF($D$5="Low",30000,IF("High"=D5,50000,40000))+LEN(D6)+D7' });
    expect(read(b).all.filter((v) => v.col === 4).map((v) => [v.cell, v.options, v.step])).toEqual([
      ['D4', ['Y', 'N'], undefined],
      ['D5', ['Low', 'High', 'Mid'], undefined],
      ['D7', ['TRUE', 'FALSE'], undefined],
    ]);
  });

  it('tell what is only about one column', () => {
    const b = type(mine, { E8: '2%', E9: '400', F9: '3%', E11: '=IF(A11<$B$8,0,$B$5*(1+$E$8)^(B11-$B$11)+E$9*$F$9)' });
    const [percent, amount, below] = ['E8', 'E9', 'F9'].map((c) => variable(b, c));
    expect(percent).toMatchObject({ label: 'Spent', name: 'Spent growth', isDetail: true, step: 0.005 });
    // An amount for one column is still something to choose. Neither has the column's name in formulas, where that is the column.
    expect(amount).toMatchObject({ label: 'Spent (E9)', name: 'Spent', step: 20 });
    expect([amount.isDetail, amount.isCalled, percent.isCalled]).toEqual([undefined, undefined, undefined]);
    // Right above a heading, a number belongs to that, whatever stands at the start of the line.
    expect(below).toMatchObject({ name: 'Growth', isDetail: true, isNear: true });
    // Right above the headings it stands at the top as well.
    expect([below, percent].map((v) => isAtTop(v, new Set(['E8', 'F9'])))).toEqual([true, false]);
  });

  it('take steps that fit the number', () => {
    const steps = ['30%', '6%', '1%', '0.3', '45', '2.5', '450', '9000', '1800000', '-9000'].map((says) => variable(type(mine, { B7: '', D7: says, B5: '=40000+D7' }), 'D7').step);
    expect(steps).toEqual([0.05, 0.005, 0.001, 0.05, 1, 0.1, 20, 200, 50000, 200]);
  });

  it('stand at the top when the plan comes to something else with them', () => {
    // A formula looks at D7, and nothing comes of it.
    const b = type(mine, { D7: '7', D8: 'N', B5: '=40000+D7*0+IF(D8="Y",5000,0)' });
    const { tab, plan, all } = read(b);
    const counting = new Set(all.filter((v) => effectOf(b, tab, HEADERS, plan, v, NOW)).map((v) => v.cell));
    const top = (x: Book) => read(x).all.filter((v) => isAtTop(v, counting)).map((v) => v.cell);
    expect(top(b)).toEqual(['B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'D8']);
    // You can say so yourself as well.
    expect(top(setVariable(setVariable(b, PLAN, variable(b, 'D7').label, { top: true }), PLAN, 'Age now', { top: false }))).toEqual(['B4', 'B5', 'B6', 'B7', 'B8', 'D7', 'D8']);
  });

  it('say what they are about', () => {
    expect(read(mine).all.map((v) => [v.label, v.kind])).toEqual([['Age now', 'time'], ['Return a year', 'worth'], ['Spending a year', 'spending'], ['Saved now', 'worth'], ['Put in a year', 'worth'], ['Stop at age', 'time']]);
    const b = type(mine, { C4: 'House loan rate', D4: '6%', C5: 'Pension', D5: '900', C6: 'Settle', D6: '3', B5: '=40000+D4+D5+D6' });
    expect(['D4', 'D5', 'D6'].map((c) => variable(b, c).kind)).toEqual(['house', 'income', 'worth']);
    // Someone can know better.
    expect(variable(setVariable(b, PLAN, 'Pension', { kind: 'time' }), 'D5').kind).toBe('time');
  });

  it('are told apart by what stands over their columns', () => {
    const b = type(mine, { I9: 'Low', J9: 'High', I10: 'Food', J10: 'Food', I5: '1%', J5: '2%', I4: '7', I12: '=I11*(1+I$5)+I$4', J12: '=J11*(1+J$5)' });
    expect(read(b).all.filter((v) => v.col > 8).map((v) => [v.cell, v.name, v.kind])).toEqual([['I4', 'Food', 'spending'], ['I5', 'Food growth, Low', 'spending'], ['J5', 'Food growth, High', 'spending']]);
  });

  it('leave the words over columns to the table', () => {
    const b = type(mine, { B9: 'Money', E9: 'Going out', G9: '2%', F9: 'Rate' });
    const { tab, place, all } = read(b);
    // "Rate" is what G9 is called, and nothing else.
    expect(groupsAbove(tab, place.head, all)).toEqual([{ col: 2, last: 4, text: 'Money' }, { col: 5, last: 7, text: 'Going out' }]);
    expect(groupsAbove(read(mine).tab, place.head, all)).toEqual([]);
  });

  it('know which columns go by them', () => {
    const { tab, place } = read(mine);
    expect(usersOf(tab, place.head, placeOf('B8'))).toEqual([{ name: 'Put in', n: 46 }, { name: 'Spent', n: 46 }]);
    expect(usersOf(tab, place.head, placeOf('B4'))).toEqual([{ name: 'Growth', n: 46 }]);
    const b = type(mine, { D7: '7', D8: '=SUM(D6:D7)', J20: '=D7+D7' });
    expect(usersOf(read(b).tab, place.head, placeOf('D7'))).toEqual([{ name: 'D8', n: 1 }, { name: 'column J', n: 1 }]);
  });
});

describe('what a little more of one does', () => {
  const does = (b: Book, cell: string) => {
    const { tab, plan, all } = read(b);
    return { plan, effect: effectOf(b, tab, HEADERS, plan, all.find((v) => v.cell === cell)!, NOW) };
  };
  const at80 = (b: Book) => {
    const { plan } = read(b);
    return plan.now[plan.ages.indexOf(80)];
  };

  it('is what the plan comes to when that is typed in', () => {
    const { effect } = does(mine, 'B8');
    expect(effect!.by).toBe(1);
    expect(effect!.more).toBeCloseTo(at80(type(mine, { B8: '60' })) - at80(mine), 4);
    // For a percentage it is half a percent at least.
    const low = type(mine, { B4: '1%' });
    expect(does(low, 'B4').effect!.by).toBe(0.005);
    expect(does(low, 'B4').effect!.more).toBeCloseTo(at80(type(mine, { B4: '1.5%' })) - at80(low), 4);
  });

  it('is about the choice that matters most, and tells when the money lasts longer', () => {
    const b = type(mine, { D5: 'Mid', D6: 'N', B5: '=IF($D$5="Low",39000,IF($D$5="High",60000,40000))-IF($D$6="Y",40000,0)' });
    expect(does(b, 'D5').effect!.to).toBe('High');
    expect(does(b, 'D5').effect!.more).toBeLessThan(0);
    expect(does(b, 'D6').effect).toMatchObject({ to: 'Y', gone: null });
  });

  it('is nothing when the plan comes to the same', () => {
    expect(does(type(mine, { D7: '7', B5: '=40000+D7*0' }), 'D7').effect).toBeNull();
  });
});

describe('a name of your own', () => {
  const named = setVariable(mine, PLAN, 'Stop at age', { name: '  Last  day [work] ' });

  it('is kept in the master file, and goes along when rows come in', () => {
    expect(variable(named, 'B8')).toMatchObject({ label: 'Stop at age', name: 'Last day (work)' });
    expect(readBook(writeBook(named)).variables).toEqual({ [PLAN]: { 'Stop at age': { name: 'Last day (work)' } } });
    // A master file from before this has none.
    const { variables: _, ...older } = JSON.parse(writeBook(mine)) as Record<string, unknown>;
    expect(readBook(JSON.stringify(older)).variables).toEqual({});
    expect(variable(insertRows(named, PLAN, 4, 2, 4), 'B10').name).toBe('Last day (work)');
    // A fresh copy of the sheet says nothing about it, and Google has nothing to take over.
    expect(mergeGoogle(named, copy(), 'again.xlsx', TODAY).book.variables).toEqual(named.variables);
    expect(waiting(named)).toEqual(waiting(mine));
  });

  it('goes away with the name of the sheet, or with none', () => {
    for (const name of ['Stop at age', ' ', '']) expect(setVariable(named, PLAN, 'Stop at age', { name }).variables).toEqual({ [PLAN]: {} });
    expect(setVariable(named, PLAN, 'Stop at age', { top: false }).variables[PLAN]).toEqual({ 'Stop at age': { name: 'Last day (work)', top: false } });
  });

  it('is one that nothing else has', () => {
    const { all } = read(named);
    const age = all.find((v) => v.cell === 'B3')!;
    expect(wrongWith('last day  (WORK)', age, all)).toBe('B8 is called that already.');
    expect(['Age now', 'Stop at age', '', 'My age'].map((name) => wrongWith(name, age, all))).toEqual([null, null, null, null]);
    // The sheet can get such a name later on.
    const both = read(type(named, { D7: '7', C7: 'Last day (work)', B5: '=40000+D7' })).all;
    expect(both.filter((v) => /last/i.test(v.name)).map((v) => [v.cell, v.name])).toEqual([['B8', 'Last day (work)'], ['D7', 'Last day (work) (D7)']]);
  });

  it('is in the list of what changed as well, for as long as the sheet calls it the same', () => {
    const { tab, place } = read(named);
    const nameOf = ownNames(tab, place, named.variables[PLAN]);
    expect([nameOf('B8', 'Stop at age'), nameOf('B8', 'Something else'), nameOf('B4', 'Return a year'), nameOf('Z1', 'Gone')]).toEqual(['Last day (work)', 'Something else', 'Return a year', 'Gone']);
  });
});

describe('another name for a column', () => {
  const rename = (b: Book, col: number, name: string) => {
    const { tab, place } = read(b);
    return renameHeading(b, tab, place, HEADERS, col, name);
  };

  it('goes into the row with the headings', () => {
    const to = rename(mine, 4, '  Saved  up ') as Book;
    expect(cellIn(read(to).tab, 10, 4)?.v).toBe('Saved up');
    expect(rename(mine, 4, 'Put in')).toBe(mine);
    expect(cellIn(read(rename(mine, 4, '') as Book).tab, 10, 4)?.v).toBeUndefined();
  });

  it('isn’t for one that the app or the tool goes by', () => {
    expect(rename(mine, 5, 'Costs')).toContain('The app finds this column by its name, Spent');
    expect(rename(type(mine, { D10: '="Put"&" in"' }), 4, 'Saved')).toContain('A formula in D10');
  });
});

describe('names in formulas', () => {
  const names = cellNames(read(setVariable(mine, PLAN, 'Return a year', { name: 'Return' })).all);

  it('stand in place of the cells, and change nothing', () => {
    const { tab } = read(mine);
    expect(withNames(cellIn(tab, 12, 5)!.f!, names)).toBe('IF(A12<[Stop at age],0,[Spending a year]*(1+0.02)^(B12-$B$11))');
    for (const line of tab.cells) for (const c of line) if (c?.f !== undefined) expect(withoutNames(`=${withNames(c.f, names)}`, names, c.f)).toBe(`=${c.f}`);
  });

  it('are only for cells of this tab that keep their row', () => {
    for (const f of ['B4+B8', "'Loan faster'!$B$4", 'Bank!$B$4', 'SUM($B$4:$B$8)', '"$B$4"', 'LOG10($B$44)', '$AB$4']) expect(withNames(f, names)).toBe(f);
    expect(withNames('"a"&$B$4&"b"&b$8', names)).toBe('"a"&[Return]&"b"&[Stop at age]');
  });

  it('can be typed', () => {
    expect(withoutNames('=A12*[return]-[ Stop  at age ]', names)).toBe('=A12*$B$4-$B$8');
    expect(withoutNames('=IF(A12="[return]",1,2)', names)).toBe('=IF(A12="[return]",1,2)');
    // Only a formula has names.
    expect(withoutNames('[Return]', names)).toBe('[Return]');
  });

  it('are written the way that they were, so that filling to the right does the same', () => {
    expect(withoutNames('=B12*(1+[Return])+[Stop at age]', names, 'B12*(1+B$4)')).toBe('=B12*(1+B$4)+$B$8');
    expect(withoutNames('=[Return]+[Return]+[Return]', names, 'B$4+$B$4')).toBe('=B$4+$B$4+B$4');
  });

  it('that aren’t there say so', () => {
    expect(() => withoutNames('=[Retrun]*2', names)).toThrow(new NotAFormula('Nothing above the table is called “Retrun”.'));
    expect(() => withoutNames('=[]*2', names)).toThrow('There is no name between the brackets.');
    expect(() => withoutNames('=[Return*2', names)).toThrow('Nothing above the table is called “Return*2”.');
  });
});
