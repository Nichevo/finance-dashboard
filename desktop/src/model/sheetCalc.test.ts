import { describe, expect, it } from 'vitest';
import { toSerial } from './dates';
import { Calc, CantTell, OVER, type Ask, type Input, type Market } from './sheetCalc';
import { Fault } from './sheetFormula';
import { placeOf } from './tabEdit';

type Sheet = Record<string, string | number | boolean | Input>;

/** Tabs by name, with their cells by theirs. A text that starts with "=" is a formula. */
function calc(tabs: Record<string, Sheet>, now = toSerial('2026-12-25') + 0.5) {
  const all = new Map(Object.entries(tabs).map(([name, sheet]) => {
    const cells = new Map(Object.entries(sheet).map(([at, x]) => {
      const { row, col } = placeOf(at);
      return [`${row},${col}`, typeof x === 'object' ? x : typeof x === 'string' && x.startsWith('=') ? { f: x.slice(1) } : { v: x }] as const;
    }));
    const places = [...cells.keys()].map((k) => k.split(',').map(Number));
    return [name, { cells, size: { rows: Math.max(...places.map((p) => p[0])), cols: Math.max(...places.map((p) => p[1])) } }] as const;
  }));
  return new Calc({ at: (tab, row, col) => all.get(tab)?.cells.get(`${row},${col}`), size: (tab) => all.get(tab)?.size ?? null }, now);
}
const shown = (v: unknown) => (v instanceof Fault ? v.name : v);
/** What a formula comes to beside these cells. */
const works = (f: string, cells: Sheet = {}) => shown(calc({ Here: { ...cells, Z99: `=${f}` } }).value('Here', 99, 26));

const TABLE: Sheet = { A1: 'Food', B1: 100, C1: 5, A2: 'Fuel', B2: 60, C2: 7, A3: 'food', B3: 25, C3: 9, A4: 'Rent', B4: 900, C4: 11 };
const day = (iso: string) => toSerial(iso);

describe('working out a formula', () => {
  it.each<[string, unknown, Sheet?]>([
    ['1+2*3', 7],
    ['-2^2', 4],
    ['(1+2)*3-4/2', 7],
    ['50%*8', 4],
    ['"a"&1&TRUE', 'a1TRUE'],
    ['1/0', '#DIV/0!'],
    ['"three"*2', '#VALUE!'],
    ['"3"*2', 6],
    ['A1*2', 0],
    ['A1=0', true],
    ['A1=""', true],
    ['"Food"="food"', true],
    ['"a"<"b"', true],
    ['5<"a"', true],
    ['0.1+0.2=0.3', true],
    ['MISSING', '#NAME?'],
    ['Nowhere!A1', '#REF!'],
    ['{1,2;3,4}', 1],
  ])('%s is %s', (f, is, cells) => expect(works(f, cells)).toBe(is));

  it.each<[string, unknown]>([
    ['SUM(B1:B4)', 1085],
    ['SUM(B:B)', 1085],
    ['SUM(B1:B4,10,"5")', 1100],
    ['AVERAGE(B1:B3)', 185 / 3],
    ['AVERAGE(A1:A4)', '#DIV/0!'],
    ['MIN(B1:B4)', 25],
    ['MAX(E1:E4)', 0],
    ['MEDIAN(B1:B4)', 80],
    ['COUNT(A1:B4)', 4],
    ['COUNTA(A1:B6)', 8],
    ['LARGE(B1:B4,2)', 100],
    ['SUMIF(A1:A4,"food",B1:B4)', 125],
    ['SUMIF(B1:B4,">=100")', 1000],
    ['SUMIF(A1:A4,"f*",B1:B4)', 185],
    ['SUMIFS(B1:B4,A1:A4,"<>food",C1:C4,"<10")', 60],
    ['COUNTIF(A1:A4,"Fuel")', 1],
    ['COUNTIFS(A1:A4,"food",B1:B4,"<50")', 1],
    ['AVERAGEIF(A1:A4,"food",B1:B4)', 62.5],
    ['MINIFS(B1:B4,A1:A4,"food")', 25],
    ['SUMPRODUCT((A1:A4="food")*(C1:C4>5)*B1:B4)', 25],
    ['SUMPRODUCT((A1:A4="food")*2*B1:B4)', 250],
    ['SUMPRODUCT(B1:B4,C1:C4)', 500 + 420 + 225 + 9900],
    ['SUMPRODUCT(A1:A4,B1:B4)', 0],
    ['SUMPRODUCT(A1:A4*B1:B4)', '#VALUE!'],
    ['SUMPRODUCT((B1:B4>50)*B1:B4)/2', 530],
    ['SUM(IF(B1:B4>50,B1:B4,0))', 1060],
    ['VLOOKUP("Fuel",A1:C4,3,FALSE)', 7],
    ['VLOOKUP("Water",A1:C4,3,FALSE)', '#N/A'],
    ['VLOOKUP(8,C1:C4,1)', 7],
    ['INDEX(A1:C4,2,2)', 60],
    ['INDEX(B1:B4,MATCH("Rent",A1:A4,0))', 900],
    ['MATCH(8,C1:C4)', 2],
    ['XLOOKUP("Gas",A1:A4,B1:B4,"none")', 'none'],
    ['INDEX(FILTER(A1:B4,B1:B4>50),2,1)', 'Fuel'],
    ['SUM(FILTER(B1:B4,A1:A4="food"))', 125],
    ['TEXTJOIN(", ",TRUE,A1:A5)', 'Food, Fuel, food, Rent'],
    ['ROWS(A1:C4)*COLUMNS(A1:C4)', 12],
    ['LET(x,SUM(B1:B2),y,x*2,x+y)', 480],
  ])('in a table, %s is %s', (f, is) => {
    const v = works(f, TABLE);
    if (typeof is === 'number') expect(v).toBeCloseTo(is, 9);
    else expect(v).toBe(is);
  });

  it.each<[string, unknown]>([
    ['IF(1>2,"yes")', false],
    ['IF(2>1,,"no")', 0],
    ['IFS(1>2,"a",2>1,"b")', 'b'],
    ['SWITCH(3,1,"one",3,"three","other")', 'three'],
    ['IFERROR(1/0,"none")', 'none'],
    ['IFERROR(5,"none")', 5],
    ['IFNA(NA(),1)', 1],
    ['AND(TRUE,1,"")', true],
    ['OR(FALSE,0)', false],
    ['NOT(0)', true],
    ['ROUND(1.005,2)', 1.01],
    ['ROUND(-2.5,0)', -3],
    ['ROUND(1234.5,-2)', 1200],
    ['ROUNDUP(3.2,0)', 4],
    ['ROUNDDOWN(-3.7,0)', -3],
    ['INT(-3.2)', -4],
    ['MOD(-3,5)', 2],
    ['POWER(2,10)', 1024],
    ['LEFT("Kiwi",2)&RIGHT("saver",3)', 'Kiver'],
    ['MID("abcdef",3,2)', 'cd'],
    ['SUBSTITUTE("a-b-c","-","+")', 'a+b+c'],
    ['SEARCH("I","Kiwi")', 2],
    ['TEXT(1234.5,"$#,##0.00")', '$1,234.50'],
    ['TEXT(46381,"mmm yyyy")', 'Dec 2026'],
    ['ISNUMBER(A1)', false],
    ['ISBLANK(A1)', true],
    ['ISERROR(1/0)', true],
    ['REGEXMATCH("Fund (ABC, NZE)","\\([A-Z]+,")', true],
    ['REGEXEXTRACT("12 of 30","[0-9]+")', '12'],
    ['REGEXEXTRACT("none","[0-9]+")', '#N/A'],
    ['REGEXEXTRACT("a","(")', '#REF!'],
    ['REGEXREPLACE("1,234,567",",","")', '1234567'],
  ])('%s is %s', (f, is) => expect(works(f)).toBe(is));

  it.each<[string, unknown]>([
    ['TODAY()', day('2026-12-25')],
    ['NOW()', day('2026-12-25') + 0.5],
    ['DATE(2026,13,1)', day('2027-01-01')],
    ['Date(Year("31/12/2026"),Month("2026-12-31")+1,1)', day('2027-01-01')],
    ['"26/09/2014 14:36"-"26/09/2014"', (14 * 60 + 36) / 1440],
    ['EDATE("31/01/2027",1)', day('2027-02-28')],
    ['EOMONTH("15/02/2028",0)', day('2028-02-29')],
    ['WEEKDAY("25/12/2026")', 6],
    ['WEEKDAY("25/12/2026",2)', 5],
    ['DATEDIF("01/01/2001","01/01/2003","Y")', 2],
    ['DATEDIF("01/06/2001","15/08/2002","D")', 440],
    ['DATEDIF("01/06/2001","15/08/2002","YD")', 75],
    ['YEARFRAC("01/01/2012","30/07/2012")', 0.58055556],
  ])('for days, %s is %s', (f, is) => expect(works(f)).toBeCloseTo(is as number, 6));

  // What Excel's own help says that these come to.
  it.each<[string, number, number]>([
    ['PMT(0.08/12,10,10000)', -1037.03, 2],
    ['PMT(0.06/12,18*12,0,50000)', -129.08, 2],
    ['FV(0.06/12,10,-200,-500,1)', 2581.4, 2],
    ['PV(0.08/12,12*20,500)', -59777.15, 2],
    ['NPER(0.12/12,-100,-1000,10000,1)', 59.6738657, 6],
    ['RATE(4*12,-200,8000)', 0.0077014725, 8],
    ['IPMT(0.1/12,1,3*12,8000)', -66.67, 2],
    ['PPMT(0.1/12,1,2*12,2000)', -75.62, 2],
    ['NPV(0.1,-10000,3000,4200,6800)', 1188.44, 2],
    ['IRR({-70000,12000,15000,18000,21000,26000})', 0.0866, 4],
  ])('for loans and savings, %s is %d', (f, is, digits) => expect(works(f)).toBeCloseTo(is, digits));

  it('leaves a cell that only points at an empty one empty', () => {
    expect(calc({ Here: { A1: '=B1' } }).value('Here', 1, 1)).toBeNull();
    expect(works('A1+0')).toBe(0);
  });

  it('follows other tabs, and formulas that are filled down for a long way', () => {
    const long: Sheet = { A1: 1, C1: '=Rates!B2*A3000' };
    for (let r = 2; r <= 3000; r++) long[`A${r}`] = `=A${r - 1}+1`;
    expect(calc({ Here: long, Rates: { B2: 0.5 } }).value('Here', 1, 3)).toBe(1500);
  });

  it('says so when cells need each other in a circle', () => {
    const c = calc({ Here: { A1: '=B1+1', B1: '=C1', C1: '=A1', D1: '=IFERROR(A1,0)' } });
    expect(shown(c.value('Here', 1, 1))).toBe('#REF!');
    expect(c.value('Here', 1, 4)).toBe(0);
    const long: Sheet = { A1: '=A2000' };
    for (let r = 2; r <= 2000; r++) long[`A${r}`] = `=A${r - 1}+1`;
    expect(shown(calc({ Here: long }).value('Here', 1000, 1))).toBe('#REF!');
  });

  it('keeps the last value of what only Google can work out, and goes on from there', () => {
    const c = calc({ Here: { A1: { f: 'GOOGLEFINANCE("NZDUSD")', v: 0.59 }, B1: '=A1*100', C1: { f: 'IF(1>2,GOOGLEFINANCE("X"),3)', v: 2 } } });
    expect([c.value('Here', 1, 1), c.kept('Here', 1, 1)]).toEqual([0.59, 'GOOGLEFINANCE']);
    expect([c.value('Here', 1, 2), c.kept('Here', 1, 2)]).toEqual([59, undefined]);
    // Only what is needed has to be known.
    expect([c.value('Here', 1, 3), c.kept('Here', 1, 3)]).toEqual([3, undefined]);
    const missing = new Calc({ at: (_, row) => (row === 1 ? { f: 'A2+1', v: 8 } : (() => { throw new CantTell('Bank!A2'); })()), size: () => ({ rows: 2, cols: 1 }) }, 0);
    expect([missing.value('Here', 1, 1), missing.kept('Here', 1, 1)]).toEqual([8, 'Bank!A2']);
  });

  it('has a price when something else knows it, and says so when nothing ever did', () => {
    const cells: Record<number, Input> = { 1: { f: 'GOOGLEFINANCE("X")', v: 3 }, 2: { f: 'GOOGLEFINANCE("Y","price")', v: 4 }, 3: { f: 'GOOGLEFINANCE("X","close",TODAY())', v: 5 }, 4: { f: '2*GOOGLEFINANCE("Y")' }, 5: { f: 'IFERROR(A4,0)' } };
    const c = new Calc({ at: (_, row) => cells[row], size: () => ({ rows: 5, cols: 1 }) }, 0, { now: (asked) => (asked === 'X' ? 7 : undefined), past: () => undefined, copied: 0 });
    expect([1, 2, 3, 4, 5].map((row) => shown(c.value('Here', row, 1)))).toEqual([7, 4, 5, '#N/A', 0]);
    expect([1, 2, 3, 4].map((row) => c.kept('Here', row, 1))).toEqual([undefined, 'GOOGLEFINANCE', 'GOOGLEFINANCE', 'GOOGLEFINANCE']);
  });

  it('has the prices of earlier days when something else knows them, and keeps Google’s of days that were over', () => {
    const asks: Ask[] = [];
    const market: Market = {
      now: () => undefined,
      past: (ask) => (asks.push(ask), ask.what === 'X' ? { rows: 3, cols: 2, cells: ['Date', 'Close', ask.from + 0.5, 7, ask.from + 1.5, 8] } : undefined),
      copied: 21000,
    };
    const last = (day: string) => `LET(g,GOOGLEFINANCE("X","price",${day}-5,${day}),INDEX(g,ROWS(g),2))`;
    const cells: Record<string, Input> = {
      A1: { v: 20990 }, B1: { f: last('A1'), v: 3 }, C1: { f: last('A1') }, D1: { f: 'A2+1' }, E1: { f: last('D1'), v: 4 }, A2: { v: 20900 },
      A3: { f: 'GOOGLEFINANCE("X","close",DATE(1905,1,1),TODAY(),"WEEKLY")', v: 'Date' }, B3: { f: 'GOOGLEFINANCE("Y","close",A1,30)', v: 5 }, C3: { f: 'GOOGLEFINANCE("X","volume",A1,3)', v: 6 }, D3: { f: 'GOOGLEFINANCE("X","price",A1)' },
    };
    const calcWith = (changed: string[]) => new Calc({ at: (_, row, col) => cells[`${'ABCDE'[col - 1]}${row}`], size: () => ({ rows: 3, cols: 5 }), isChanged: (_, row, col) => changed.includes(`${'ABCDE'[col - 1]}${row}`) }, 22000, market);
    const c = calcWith(['A2']);
    // The third one has no value yet, and the last one goes by a day that is another one now.
    expect([2, 3, 5].map((col) => [c.value('Here', 1, col), c.kept('Here', 1, col)])).toEqual([[3, OVER], [8, undefined], [8, undefined]]);
    expect(calcWith([]).value('Here', 1, 5)).toBe(4);
    asks.length = 0;
    expect([1, 2, 3, 4].map((col) => [c.value('Here', 3, col), c.kept('Here', 3, col)])).toEqual([['Date', undefined], [5, 'GOOGLEFINANCE'], [6, 'GOOGLEFINANCE'], ['Date', undefined]]);
    expect(asks).toEqual([{ what: 'X', from: 1828, to: 22000, isWeekly: true }, { what: 'Y', from: 20990, to: 21020, isWeekly: false }, { what: 'X', from: 20990, to: 20991, isWeekly: false }]);
    expect(c.whole('Here', 3, 1)).toMatchObject({ v: { rows: 3, cols: 2 }, asks: [{ what: 'X', from: 1828 }] });
    expect(c.whole('Here', 1, 2)).toEqual({ asks: [{ what: 'X', from: 20985, to: 20990, isWeekly: false }] });
    expect(c.whole('Here', 1, 1)).toEqual({ asks: [] });
  });

  it('can look at the formula of a cell', () => {
    const cells = { A1: '=4200*2', B1: 5 };
    expect(works('FORMULATEXT(A1)', cells)).toBe('=4200*2');
    expect(works('FORMULATEXT(B1)', cells)).toBe('#N/A');
    expect(works('VALUE(REGEXEXTRACT(FORMULATEXT(A1),"^=([0-9.]+)\\*"))', cells)).toBe(4200);
  });

  it('knows what is different on another day', () => {
    const c = calc({ Here: { A1: '=TODAY()', B1: '=A1+1', C1: '=SUM(A1:B1)', D1: '=SUM(A1:B1)*0', E1: 5, F1: '=E1', G1: '=F1+SUM(A1:B1)' } });
    expect([1, 2, 3, 4, 6, 7].map((col) => c.isDaily('Here', 1, col))).toEqual([true, true, true, true, false, true]);
  });
});
