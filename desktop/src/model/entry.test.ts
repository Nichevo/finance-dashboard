import { describe, expect, it } from 'vitest';
import { describeEntry, entryFrom, formulaFor, looksBack, reachOf, readEntry, sameEntry, worth, writeEntry } from './entry';

/** Months ago n was worth 100 + n, and an average of n months 1000 + n. */
const look = (what: 'ago' | 'average', n: number) => (what === 'ago' ? 100 : 1000) + n;

describe('what is typed into a cell', () => {
  it('reads numbers, sums and rules, with or without the equals sign', () => {
    expect(['1,234.50', '$80', '-12', '(40)'].map(readEntry)).toEqual([1234.5, 80, -12, -40]);
    expect(readEntry('=17.5*2*4')).toBe('17.5*2*4');
    expect(readEntry('= $1,200 / 4 + 10%')).toBe('1200 / 4 + 10%');
    for (const same of ['last year', '=Last Year', '12 months ago', '1 year ago', '=1*last year']) expect([same, readEntry(same)]).toEqual([same, 'last year']);
    for (const same of ['average 12', 'avg 12', 'average of the last 12 months', '=Average of last 12']) expect([same, readEntry(same)]).toEqual([same, 'average 12']);
    expect(['last month', '3 months ago', '2 years ago'].map(readEntry)).toEqual(['last month', '3 months ago', '2 years ago']);
    expect(readEntry('=(last year + 50) * 1.1')).toBe('last year*1.1 + 55');
    expect(readEntry('500 - last month / 2')).toBe('-last month*0.5 + 500');
  });

  it('takes a percentage behind a rule for that much more or less', () => {
    expect(readEntry('last year + 3%')).toBe('last year*1.03');
    expect(readEntry('average 12 -10%')).toBe('average 12*0.9');
  });

  it('knows a blank cell from one it can’t read', () => {
    expect(readEntry('  ')).toBeNull();
    for (const wrong of ['soon', 'last week', 'last year * last year', '10 / last year', '=B7', '(3', '3 +', '0 months ago', '5 / 0', 'last yearly']) expect([wrong, readEntry(wrong)]).toEqual([wrong, undefined]);
  });

  it('writes it back the way it was typed', () => {
    for (const e of [1234.5, '17.5*2*4', 'last year*1.03', '-last month*0.5 + 500']) expect(readEntry(writeEntry(e))).toEqual(e);
    expect([writeEntry(null), writeEntry(undefined), writeEntry(0.1 + 0.2)]).toEqual(['', '', '0.3']);
  });

  it('works out what it comes to', () => {
    expect(worth(75, look)).toBe(75);
    expect(worth('17.5*2*4', look)).toBe(140);
    expect(worth('last year*1.5 + 6', look)).toBe(174);
    expect(worth('average 3 - last month', look)).toBe(1003 - 101);
  });

  it('says how far back it looks', () => {
    expect([80, '4*20', 'last month', 'last year*1.1', '2 years ago', 'average 18 + last month'].map(reachOf)).toEqual([0, 0, 1, 12, 24, 18]);
    expect([80, '4*20', 'last month'].map(looksBack)).toEqual([false, false, true]);
  });

  it('says in words what it means', () => {
    expect([80, '4*20', 'last year', '3 months ago', 'last year*1.03', 'average 12 + 20'].map(describeEntry)).toEqual([
      'Typed in', 'Worked out from the numbers you typed', 'Same as last year', 'Same as 3 months ago', 'Last year × 1.03', 'The average of the last 12 months + 20',
    ]);
  });

  it('knows when two of them are the same', () => {
    expect([sameEntry(10, 10.001), sameEntry('Last year * 2', 'last year*2'), sameEntry(null, null)]).toEqual([true, true, true]);
    expect([sameEntry(10, 10.01), sameEntry(10, '10'), sameEntry(null, 0)]).toEqual([false, false, false]);
  });
});

describe('formulas of a sheet', () => {
  const number = (row: number, col: number) => row * 10 + col;
  /** From cell C40. */
  const from = (formula: string) => entryFrom(formula, 40, 3, number);

  it('reads the ones that look back in their own column', () => {
    expect(from('C28')).toBe('last year');
    expect(from('$C39*1.02')).toBe('last month*1.02');
    expect(from('AVERAGE(C28:C39)')).toBe('average 12');
    expect(from('sum(C39)+5')).toBeNull();
    expect(from('17.5*2*4')).toBe('17.5*2*4');
  });

  it('puts the number of any other cell in its place', () => {
    expect(from('C28+B40')).toBe('last year + 402');
    expect(from('C39+SUM(A1:B2)')).toBe('last month + 66');
  });

  it('leaves the number to Google when nothing in it is the column’s own, or it can’t follow it', () => {
    for (const f of ['B40*2', 'AVERAGE(C20:C30)', 'C41', 'IF(C39>0,1,2)', 'Loan!B7', 'SUM(B40:D40)']) expect([f, from(f)]).toEqual([f, null]);
  });

  it('writes them for the sheet, and reads them back', () => {
    const cell = (n: number) => `C${40 - n}`;
    expect(formulaFor(1234.5, cell)).toBe('1234.5');
    expect(formulaFor('17.5*2*4', cell)).toBe('=17.5*2*4');
    expect(formulaFor('last year*1.03 + 10', cell)).toBe('=C28*1.03+10');
    expect(formulaFor('average 12', cell)).toBe('=AVERAGE(C28:C39)');
    for (const e of ['last year*1.03 + 10', 'average 12 - last month*0.5', '-3 months ago', '12*15+40']) expect(from(formulaFor(e, cell).slice(1))).toBe(e);
  });
});
