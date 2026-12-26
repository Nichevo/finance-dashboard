import { describe, expect, it } from 'vitest';
import { asShown } from './asShown';
import { toSerial } from './dates';

const day = toSerial('2026-10-05');

describe('asShown', () => {
  it('writes dates the way that their format says', () => {
    expect(asShown(day, 'mmm"/"yyyy')).toBe('Oct/2026');
    expect(asShown(day, 'mmm/yyyy')).toBe('Oct/2026');
    expect(asShown(day, 'yyyy')).toBe('2026');
    expect(asShown(day, 'd/mm/yyyy')).toBe('5/10/2026');
    expect(asShown(day, 'yyyy\\-mm\\-dd')).toBe('2026-10-05');
    // Google gives cells the American order at times, and then nobody can tell which one is the month.
    expect(['mm/dd/yyyy', 'm/d/yy', 'M/d/yyyy h:mm'].map((f) => asShown(day, f))).toEqual(['05/10/2026', '5/10/26', '5/10/2026 0:00']);
    expect(asShown(day, 'mmm d, yyyy')).toBe('Oct 5, 2026');
    expect(asShown(day, '[$-1409]ddd d mmmm yy')).toBe('Mon 5 October 26');
    expect(asShown(day + 0.5 + 5 / 1440, 'dd-mm-yyyy h:mm:ss')).toBe('05-10-2026 12:05:00');
    expect(asShown(day + 0.75, 'h:mm AM/PM')).toBe('6:00 PM');
  });

  it('writes numbers the way that their format says', () => {
    expect(asShown(1234.5, '#,##0.00')).toBe('1,234.50');
    expect(asShown(-1234567.891, '"$"#,##0.00')).toBe('-$1,234,567.89');
    expect(asShown(-12.3, '"$"#,##0.00;("$"#,##0.00)')).toBe('($12.30)');
    expect(asShown(0, '#,##0;-#,##0;"-"')).toBe('-');
    expect(asShown(0.1234, '0.0%')).toBe('12.3%');
    expect(asShown(2.5, '0.###')).toBe('2.5');
    expect(asShown(3, '0.##')).toBe('3');
    expect(asShown(7, '000')).toBe('007');
    expect(asShown(1500, '[$NZD] #,##0_)')).toBe('NZD 1,500');
    expect(asShown(-0.001, '0.00')).toBe('0.00');
  });

  it('leaves everything else as it is', () => {
    expect(asShown(0.1 + 0.2)).toBe('0.3');
    expect(asShown(12)).toBe('12');
    expect(asShown('Groceries', '#,##0.00')).toBe('Groceries');
    expect(asShown(true)).toBe('TRUE');
    expect(asShown(undefined)).toBe('');
  });
});
