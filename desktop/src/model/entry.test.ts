import { describe, expect, it } from 'vitest';
import { besidesParts, describeEntry, entryFrom, formulaFor, lookedAt, looksAround, looksAtKey, looksBack, reachOf, readEntry, result, sameEntry, unknownIn, withOtherKey, worth, writeEntry, type Look } from './entry';

/** So many months ago it was worth 100 and as much more, and the price was a tenth of that. The meter has nothing yet. */
const look: Look = (back, of) => (of === null ? 100 + back : of === '# price' ? (100 + back) / 10 : undefined);
const NAMES: Record<string, string> = { price: '# price', 'units (kwh)': '# units', 'power ($)': 'power', '10% [new]': '# new', skylight: '$ skylight' };
const keyOf = (name: string) => NAMES[name.toLowerCase()];
const nameOf = (key: string) => ({ '# price': 'Price', '# units': 'Units (kWh)', power: 'Power ($)', '$ skylight': 'Skylight' })[key] ?? key;
const read = (text: string) => readEntry(text);

describe('what is typed into a cell', () => {
  it('reads numbers, sums and rules, with or without the equals sign', () => {
    expect(['1,234.50', '$80', '-12', '(40)'].map(read)).toEqual([1234.5, 80, -12, -40]);
    expect(readEntry('=17.5*2*4')).toBe('17.5*2*4');
    expect(readEntry('= $1,200 / 4 + 10%')).toBe('1200 / 4 + 10%');
    for (const same of ['last year', '=Last Year', '12 months ago', '1 year ago', '=1*last year']) expect([same, readEntry(same)]).toEqual([same, 'last year']);
    for (const same of ['average 12', 'avg 12', 'average of the last 12 months', '=Average of last 12']) expect([same, readEntry(same)]).toEqual([same, 'average 12']);
    expect(['last month', '3 months ago', '2 years ago'].map(read)).toEqual(['last month', '3 months ago', '2 years ago']);
    expect(readEntry('=(last year + 50) * 1.1')).toBe('last year*1.1 + 55');
    expect(readEntry('500 - last month / 2')).toBe('-last month*0.5 + 500');
  });

  it('takes a percentage behind a rule for that much more or less', () => {
    expect(readEntry('last year + 3%')).toBe('last year*1.03');
    expect(readEntry('average 12 -10%')).toBe('average 12*0.9');
  });

  it('knows a blank cell from one it can’t read', () => {
    expect(readEntry('  ')).toBeNull();
    for (const wrong of ['soon', 'last week', '=B7', '(3', '3 +', '0 months ago', '5 / 0', 'last yearly', 'average 0', 'if(1)', '[price]']) expect([wrong, readEntry(wrong)]).toEqual([wrong, undefined]);
  });

  it('writes it back the way it was typed', () => {
    for (const e of [1234.5, '17.5*2*4', 'last year*1.03', '-last month*0.5 + 500']) expect(readEntry(writeEntry(e))).toEqual(e);
    expect([writeEntry(null), writeEntry(undefined), writeEntry(0.1 + 0.2)]).toEqual(['', '', '0.3']);
  });

  it('works out what it comes to', () => {
    expect(worth(75, look)).toBe(75);
    expect(worth('17.5*2*4', look)).toBe(140);
    expect(worth('last year*1.5 + 6', look)).toBe(174);
    expect(worth('average 3 - last month', look)).toBe(102 - 101);
  });

  it('says how far back it looks', () => {
    expect([80, '4*20', 'last month', 'last year*1.1', '2 years ago', 'average 18 + last month'].map(reachOf)).toEqual([0, 0, 1, 12, 24, 18]);
    expect([80, '4*20', 'last month'].map(looksBack)).toEqual([false, false, true]);
  });

  it('says in words what it means', () => {
    expect([80, '4*20', 'last year', '3 months ago', 'last year*1.03', 'average 12 + 20'].map((e) => describeEntry(e))).toEqual([
      'Typed in', 'Worked out from the numbers you typed', 'Same as last year', 'Same as 3 months ago', 'Last year × 1.03', 'The average of the last 12 months + 20',
    ]);
  });

  it('knows when two of them are the same', () => {
    expect([sameEntry(10, 10.001), sameEntry('Last year * 2', 'last year*2'), sameEntry(null, null)]).toEqual([true, true, true]);
    expect([sameEntry(10, 10.01), sameEntry(10, '10'), sameEntry(null, 0)]).toEqual([false, false, false]);
    expect(sameEntry(0.2885, 0.2891, 1e-7)).toBe(false);
  });
});

describe('formulas that look at other columns', () => {
  it('are typed with the names of the columns, and kept with their keys', () => {
    expect(readEntry('=[Price]*[units (kWh)]', keyOf)).toBe('[# price]*[# units]');
    expect(readEntry('[price] last month + 1', keyOf)).toBe('[# price] last month + 1');
    expect(readEntry('[Price] 12 months ago', keyOf)).toBe('[# price] last year');
    expect(readEntry('12 months of [Units (kWh)]', keyOf)).toBe('12 months of [# units]');
    expect(readEntry('average 5 months of [price]', keyOf)).toBe('average 5 of [# price]');
    expect(readEntry('=[Power ($)] / 1,000', keyOf)).toBe('[power]/1000');
    expect(readEntry('[10% [new]] * 2', keyOf)).toBe('[# new]*2');
    expect(writeEntry('[# price]*[# units]', nameOf)).toBe('=[Price]*[Units (kWh)]');
    expect(readEntry(writeEntry('average 5 of [# price] + [power] 2 years ago', nameOf), keyOf)).toBe('average 5 of [# price] + [power] 2 years ago');
  });

  it('can’t look at a column that isn’t there, or at nothing', () => {
    for (const wrong of ['[prise]*2', '[]', '[price', '0 months of [price]', '[price] next month']) expect([wrong, readEntry(wrong, keyOf)]).toEqual([wrong, undefined]);
  });

  it('says which name no column has, for when one is misspelt', () => {
    expect([unknownIn('=[Price]*[Unit s]*[Prise]', keyOf), unknownIn('=[10% [new]]*[  Pricey ]', keyOf)]).toEqual(['Unit s', 'Pricey']);
    expect([unknownIn('=[Price]**2', keyOf), unknownIn('soon', keyOf)]).toEqual([undefined, undefined]);
  });

  it('can choose', () => {
    expect(readEntry('IF([skylight] last month < 0, 50, 0)', keyOf)).toBe('if([$ skylight] last month < 0, 50, 0)');
    expect(worth('if([# price] last month > 10, 5, 7)', look)).toBe(5);
    expect(worth('if([# price] last month < 10, 5, 7)', look)).toBe(7);
    expect(worth('max(last month, [# price], 105)', look)).toBe(105);
    expect(worth('min(last month, [# price])', look)).toBe(10);
  });

  it('counts a blank as nothing, and can tell it from 0', () => {
    expect(worth('[# units] + 3', look)).toBe(3);
    expect(result('if([# units] = "", "", 3)', look)).toBeUndefined();
    expect(result('if([# units] = 0, 1, 2)', look)).toBe(1);
    expect(result('last month / [# units]', look)).toBeNaN();
    expect(result('average 3 of [# units]', look)).toBe(0);
  });

  it('knows which columns they look at, and gives those another key', () => {
    const e = '[# price]*2 + [power] last month';
    expect([looksAround(e), looksAround('last month*2')]).toEqual([true, false]);
    expect(lookedAt('[# price] - average 3 of [power]')).toMatchObject([{ of: '# price', from: 0, to: 0 }, { of: 'power', from: 3, to: 1 }]);
    expect([looksAtKey(e, 'power'), looksAtKey(e, '# units')]).toEqual([true, false]);
    expect(withOtherKey(e, 'power', 'electricity')).toBe('[# price]*2 + [electricity] last month');
    expect(withOtherKey(e, '# units', '# kwh')).toBe(e);
  });

  it('are shown with the numbers filled in', () => {
    const figure = (back: number, of: string | null) => (of === 'power' ? `$${200 + back}` : String(10 + back));
    expect(describeEntry('[# price]*[# units]/100', figure)).toBe('10 × 10 ÷ 100');
    expect(describeEntry('last month + [power] last month', figure)).toBe('11 + $201');
  });
});

describe('formulas of a sheet', () => {
  const number = (row: number, col: number) => row * 10 + col;
  /** From cell C40. */
  const from = (formula: string) => entryFrom(formula, 40, 3, number);
  const cell = (back: number) => `C${40 - back}`;

  it('reads the ones that look back in their own column', () => {
    expect(from('C28')).toBe('last year');
    expect(from('$C39*1.02')).toBe('last month*1.02');
    expect(from('AVERAGE(C28:C39)')).toBe('average 12');
    expect(from('sum(C39)+5')).toBe('last month + 5');
    expect(from('IF(C39>0,1,2)')).toBe('if(last month > 0, 1, 2)');
    expect(from('17.5*2*4')).toBe('17.5*2*4');
  });

  it('puts the number of any other cell in its place', () => {
    expect(from('C28+B40')).toBe('last year + 402');
    expect(from('C39+SUM(A1:B2)')).toBe('last month + 66');
  });

  it('leaves the number to Google when nothing in it is the column’s own, or it can’t follow it', () => {
    for (const f of ['B40*2', 'AVERAGE(C20:C30)', 'C41', 'Loan!B7', 'SUM(B40:D40)', 'VLOOKUP(C39,A1:B9,2)', '$A40']) expect([f, from(f)]).toEqual([f, null]);
  });

  it('writes them for the sheet, and reads them back', () => {
    expect(formulaFor(1234.5, cell)).toBe('1234.5');
    expect(formulaFor('17.5*2*4', cell)).toBe('=17.5*2*4');
    expect(formulaFor('last year*1.03 + 10', cell)).toBe('=C28*1.03+10');
    expect(formulaFor('average 12', cell)).toBe('=AVERAGE(C28:C39)');
    for (const e of ['last year*1.03 + 10', 'average 12 - last month*0.5', '-3 months ago', '12*15+40', 'if(last month > 0, 1, 2)']) expect(from(formulaFor(e, cell)!.slice(1))).toBe(e);
  });

  describe('and of columns beside it', () => {
    const KEYS: Record<number, string> = { 4: '# price', 5: '# units', 6: '$ skylight' };
    const wide = (formula: string) => entryFrom(formula, 40, 3, number, (col) => KEYS[col], 10);
    const cells = (back: number, of: string | null) => {
      const letter = of === null ? 'C' : { '# price': 'D', '# units': 'E', '$ skylight': 'Loans!F' }[of];
      return letter && `${letter}${40 - back}`;
    };

    it('knows them by their keys', () => {
      expect(wide('D40*E40/100')).toBe('[# price]*[# units]/100');
      expect(wide('E40-E39')).toBe('[# units] - [# units] last month');
      expect(wide('SUM(E29:E40)')).toBe('12 months of [# units]');
      expect(wide('IF(D40="","",D40*2)')).toBe('if([# price] = "", "", [# price]*2)');
      expect(wide('C39+C39*$D40')).toBe('last month + last month*[# price]');
    });

    it('takes a cell above the months for the number that it holds', () => {
      expect(wide('E40*D$2')).toBe('[# units]*24');
    });

    it('can’t look ahead, or at a part of what it has to know', () => {
      for (const f of ['E41', 'SUM(E30:E41)', 'E40*VLOOKUP(1,A1:B9,2)']) expect([f, wide(f)]).toEqual([f, null]);
    });

    it('writes the cells of other tabs, and gives up on what isn’t in the sheet', () => {
      for (const f of ['D40*E40/100', 'E40-E39', 'IF(D40="","",D40*2)', 'MAX(D40,E39,3)']) expect(formulaFor(wide(f)!, cells)).toBe(`=${f}`);
      expect(formulaFor('12 months of [$ skylight]', cells)).toBe('=SUM(Loans!F29:F40)');
      expect(formulaFor('average 3 of [# units]', cells)).toBe('=AVERAGE(E37:E39)');
      expect(formulaFor('[# gone]*2', cells)).toBeNull();
    });

    it('tells what a formula adds to its bank rows', () => {
      const besides = (formula: string) => besidesParts(formula, 40, number, (col) => KEYS[col]);
      expect(besides('{0}+-{1}')).toBe(0);
      expect(besides('{0}-B9+7')).toBe(-85);
      expect(besides('{0}-D40')).toBe('-[# price]');
      expect(besides('-{0}+{1}+D40*2+B9')).toBe('[# price]*2 + 92');
      expect(besides('{0}*2')).toBeNull();
      expect(besides('{0}*D40')).toBeNull();
    });
  });
});
