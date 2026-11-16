import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { sampleConfig, taxTab } from '../sample/sampleSheet';
import { assess, defaultBrackets, findColumn, parseBrackets, readTax, sectionOf, taxChecklist, taxOn, taxYearOf } from './tax';

const cfg = parseConfig(sampleConfig());
const years = () => readTax(taxTab(), cfg);

describe('reading the tax tab', () => {
  it('finds columns by header, nth header or letter', () => {
    const head = ['Year', 'Name', 'Total', 'Total'];
    expect(findColumn(head, 'total')).toBe(2);
    expect(findColumn(head, 'Total#2')).toBe(3);
    expect(findColumn(head, 'F')).toBe(5);
    expect(findColumn(head, 'Nope')).toBe(-1);
  });

  it('puts each income type on its IRD line', () => {
    expect(['Salary and wages', 'Interest', 'NZ dividends', 'Overseas income', 'Rental', 'PIE', 'Donation receipt', 'Crypto sale'].map(sectionOf))
      .toEqual(['employment', 'interest', 'dividends', 'overseas', 'rental', 'pie', 'donations', 'other']);
  });

  it('reads the IRD-style layout, with the filed result as the summary', () => {
    const y = years().find((x) => x.year === 2026)!;
    expect(y.items).toHaveLength(8);
    expect(y.items.find((i) => i.name === 'Company X')).toMatchObject({ section: 'dividends', gross: 310, deducted: 9, credits: 87 });
    expect(y.items.find((i) => i.name === 'Flat')).toMatchObject({ section: 'rental', gross: 18000, expenses: 14500 });
    expect(y.summary).toEqual([{ label: 'Filed result (to pay, refund −)', value: 120 }]);
  });

  it('still reads the older wide layout through tax_groups', () => {
    const wide = parseConfig([...sampleConfig(), ['setting', 'tax_columns', '', '', '', '', '', '', '', 'year=Tax Year; kind=E; name=F', '']]);
    const grid = [
      ['Tax Year', 'B', 'C', 'D', '', '', 'Gross Interest', 'Interest RWT', 'Gross dividends', 'Dividend RWT', 'Imputation credits', 'PIE income', 'PIE tax'],
      ['2026', '', '', '', '', 'Bank A', '100', '33'],
      ['2026', '', '', '', '', 'Company X', '', '', '200', '6', '56'],
      ['2026', '', '', '', 'PIE', 'Fund A', '', '', '', '', '', '900', '252'],
    ];
    const items = readTax(grid, wide)[0].items;
    expect(items.map((i) => [i.section, i.gross, i.deducted, i.credits])).toEqual([['interest', 100, 33, 0], ['dividends', 200, 6, 56], ['pie', 900, 252, 0]]);
  });

  it('names a tax year by the year it ends', () => {
    expect(taxYearOf(new Date(2026, 2, 31))).toBe(2026);
    expect(taxYearOf(new Date(2026, 3, 1))).toBe(2027);
  });
});

describe('the year in IRD layout', () => {
  it('works out tax on the rates', () => {
    const b = defaultBrackets(2026)!;
    expect(taxOn(15600, b)).toBeCloseTo(1638, 6);
    expect(taxOn(53500, b)).toBeCloseTo(1638 + 37900 * 0.175, 6);
    expect(parseBrackets('15600:10.5%, 53500:17.5%, 78100:30%, 180000:33%, :39%')).toEqual(b);
    expect(defaultBrackets(2025)![1]).toEqual([15600, 0.1282]);
    expect(defaultBrackets(2010)).toBeNull();
  });

  it('adds income by line, takes off credits, and keeps PIE and donations outside', () => {
    const y = years().find((x) => x.year === 2026)!;
    const a = assess(y, defaultBrackets(2026), null);
    expect(a.income.map((l) => [l.key, l.value])).toEqual([
      ['employment', 98000], ['interest', 420], ['dividends', 590], ['overseas', 95], ['rental', 3500],
    ]);
    expect(a.totalIncome).toBe(98000 + 420 + 590 + 95 + 3500);
    expect(a.credits.map((l) => [l.key, l.value])).toEqual([
      ['paye', 22600], ['rwt_interest', 139], ['rwt_dividends', 17], ['imputation', 165], ['overseas', 14],
    ]);
    expect(a.result).toBeCloseTo(taxOn(a.totalIncome, defaultBrackets(2026)!) - a.totalCredits, 6);
    expect(a.pie?.value).toBe(1900);
    expect(a.donations).toMatchObject({ given: 150, credit: 50 });
    expect(a.filed).toBe(120);
  });

  it('uses pay from the plan tab when the tab has no employment figures', () => {
    const y = years().find((x) => x.year === 2027)!;
    const a = assess(y, defaultBrackets(2027), { gross: 50000, paye: 9000, note: 'plan' });
    expect(a.income[0]).toMatchObject({ key: 'employment', value: 50000, note: 'plan' });
    expect(a.credits[0]).toMatchObject({ key: 'paye', value: 9000 });
  });
});

describe('still to collect', () => {
  it('lists what came in last year against this year', () => {
    const c = taxChecklist(years(), 2027);
    const x = c.items.find((i) => i.name === 'Company X')!;
    expect(x).toMatchObject({ expected: 2, have: 1, started: true, months: [7, 12] });
    expect(c.items.find((i) => i.name === 'Fund A')).toMatchObject({ have: 0, months: [] });
    expect(c.extra.map((i) => i.name)).toEqual(['Bank B']);
    expect(c.total).toBe(7);
  });
});
