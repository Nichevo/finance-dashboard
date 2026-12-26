import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { makeXlsx } from './makeXlsx';
import { colLetters, colNumber, openWorkbook, shiftFormula } from './xlsx';

const book = (sheet: string, strings = '') =>
  zipSync({
    'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Cats &amp; dogs" sheetId="1" r:id="rId9"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId9" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<sst>${strings}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`),
  });

describe('column letters', () => {
  it('goes both ways', () => {
    for (const [l, n] of [['A', 1], ['Z', 26], ['AA', 27], ['AZ', 52], ['BQ', 69], ['ZZ', 702], ['AAA', 703]] as const) {
      expect(colNumber(l)).toBe(n);
      expect(colLetters(n)).toBe(l);
    }
  });
});

describe('filled-down formulas', () => {
  it('moves only the parts without a dollar sign', () => {
    expect(shiftFormula('SUM($A$1:B2)*C$3+$D4', 2, 1)).toBe('SUM($A$1:C4)*D$3+$D6');
    expect(shiftFormula('IF(A1="B2",\'Tab C3\'!A1,LOG10(A1))', 1, 0)).toBe('IF(A2="B2",\'Tab C3\'!A2,LOG10(A2))');
  });

  it('moves whole columns and rows as well', () => {
    expect(shiftFormula('SUM(A:A)+SUM($B:C)+SUM(3:$4)', 1, 1)).toBe('SUM(B:B)+SUM($B:D)+SUM(4:$4)');
  });

  it('says so when that is off the sheet', () => {
    expect(shiftFormula('A1+B2+$A2', -1, 0)).toBe('#REF!+B1+$A1');
    expect(shiftFormula('SUM(A:B)*C$1', 0, -1)).toBe('SUM(#REF!)*B$1');
  });
});

describe('reading a workbook', () => {
  it('reads text, numbers, results and shared formulas', () => {
    const wb = openWorkbook(book(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="3"><v>12.5</v></c><c r="C1" t="b"><v>1</v></c><c r="D1" t="e"><f>1/0</f><v>#DIV/0!</v></c></row>'
      + '<row r="2"><c r="A2" t="str"><f>A1&amp;"&lt;"</f><v>Tom &amp; Jerry&lt;</v></c><c r="B2"><f t="shared" ref="B2:B3" si="4">B1*2</f><v>25</v></c><c r="C2" t="inlineStr"><is><t>typed</t></is></c></row>'
      + '<row r="3"><c r="B3"><f t="shared" si="4"/><v>50</v></c><c r="C3" s="1"/></row>',
      '<si><r><t>Tom </t></r><r><t xml:space="preserve">&amp; Jerry</t></r></si>',
    ));
    expect(wb.names).toEqual(['Cats & dogs']);
    const g = wb.sheet('Cats & dogs')!;
    expect(g.text(1, 1)).toBe('Tom & Jerry');
    expect(g.number(1, 2)).toBe(12.5);
    expect(g.value(1, 3)).toBe(true);
    expect(g.get(1, 4)).toEqual({ f: '1/0' });
    expect(g.get(2, 1)).toEqual({ v: 'Tom & Jerry<', f: 'A1&"<"' });
    expect(g.get(3, 2)).toEqual({ v: 50, f: 'B2*2' });
    expect(g.get(3, 3)).toBeUndefined();
    expect(g.text(2, 3)).toBe('typed');
    expect(wb.sheet('Nope')).toBeNull();
  });

  it('says what to do when the file isn’t a workbook', () => {
    expect(() => openWorkbook(strToU8('hello'))).toThrow(/Download > Microsoft Excel/);
  });
});

describe('writing a workbook', () => {
  it('writes what empty cells look like, for what is typed there later', () => {
    const bytes = makeXlsx([{ name: 'One', rows: [[{ like: { bold: true } }, { like: {} }, {}]] }]);
    const cells = [...strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']).matchAll(/<c [^>]*>/g)].map((m) => m[0]);
    expect(cells).toEqual([expect.stringMatching(/^<c r="A1" s="\d+"\/>$/)]);
  });
});
