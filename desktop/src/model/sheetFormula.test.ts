import { describe, expect, it } from 'vitest';
import { Fault, NotAFormula, partsOf, readFormula } from './sheetFormula';

const why = (text: string) => {
  try {
    readFormula(text);
  } catch (e) {
    return e instanceof NotAFormula ? e.message : 'something else';
  }
  return null;
};

describe('reading a formula', () => {
  it('knows cells, ranges and the names of tabs', () => {
    expect(readFormula('=B4')).toEqual({ is: 'cell', row: 4, col: 2 });
    expect(readFormula('$ab$12')).toEqual({ is: 'cell', row: 12, col: 28 });
    expect(readFormula('C9:B4')).toEqual({ is: 'range', top: 4, left: 2, bottom: 9, right: 3 });
    expect(readFormula('A:A')).toEqual({ is: 'range', top: 1, left: 1, bottom: Infinity, right: 1 });
    expect(readFormula('B4:B')).toEqual({ is: 'range', top: 4, left: 2, bottom: Infinity, right: 2 });
    expect(readFormula('2:3')).toEqual({ is: 'range', top: 2, left: 1, bottom: 3, right: Infinity });
    expect(readFormula('Later!B4')).toEqual({ is: 'cell', tab: 'Later', row: 4, col: 2 });
    expect(readFormula("'What if it''s late'!A1")).toEqual({ is: 'cell', tab: 'What if it\'s late', row: 1, col: 1 });
    expect(readFormula('Later!#REF!')).toEqual({ is: 'value', v: new Fault('#REF!') });
  });

  it('does what comes first first', () => {
    const value = (v: number) => ({ is: 'value', v });
    expect(readFormula('1+2*3')).toEqual({ is: 'sign', sign: '+', a: value(1), b: { is: 'sign', sign: '*', a: value(2), b: value(3) } });
    expect(readFormula('5-2-1')).toEqual({ is: 'sign', sign: '-', a: { is: 'sign', sign: '-', a: value(5), b: value(2) }, b: value(1) });
    // A minus in front counts before a power, as it does in Google and in Excel.
    expect(readFormula('-2^2')).toEqual({ is: 'sign', sign: '^', a: { is: 'minus', a: value(2) }, b: value(2) });
    expect(readFormula('5%')).toEqual({ is: 'percent', a: value(5) });
  });

  it('keeps nothing between two commas, and quotes in a text', () => {
    expect(readFormula('IF(A1,,"say ""no""")')).toMatchObject({ name: 'IF', parts: [{ is: 'cell' }, { is: 'nothing' }, { is: 'value', v: 'say "no"' }] });
    expect(readFormula('Today()')).toEqual({ is: 'call', name: 'TODAY', parts: [] });
    expect(readFormula('_xlfn.XLOOKUP(1,2,3)')).toMatchObject({ name: 'XLOOKUP' });
  });

  it('says what is wrong in words', () => {
    expect(why('=')).toBe('There is nothing behind the “=”.');
    expect(why('=SUM(B4:B9')).toBe('A bracket isn’t closed.');
    expect(why('=B4*(1+2))')).toBe('There is a bracket too many.');
    expect(why('=B4*')).toBe('Something is missing at the end.');
    expect(why('=B4 B5')).toBe('A sign is missing before “B5”.');
    expect(why('=B4:*2')).toMatch(/needs a cell on both sides/);
    expect(why('=B4*2')).toBeNull();
  });

  it('gives every part, also those inside others', () => {
    const cells = (f: string) => [...partsOf(readFormula(f))].flatMap((p) => (p.is === 'cell' ? [`${p.tab ?? ''}${p.row},${p.col}`] : []));
    expect(cells('IF(A1>-B2,{C3;D4},Later!E5%)')).toEqual(['1,1', '2,2', '3,3', '4,4', 'Later5,5']);
  });
});
