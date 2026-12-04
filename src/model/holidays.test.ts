import { describe, expect, it } from 'vitest';
import { closedForHoliday, easter, europeHolidays, holidayCountries, isOpen, EXCHANGES, marketStatus, nyseHolidays, readNagerHolidays } from './marketHours';

describe('exchange holidays', () => {
  it('finds Easter Sunday', () => {
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    expect(easter(2024)).toBe('2024-03-31');
  });

  it('lists New York Stock Exchange holidays', () => {
    expect(nyseHolidays(2026)).toEqual([
      '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
    ]);
    // New Year's Day 2028 is a Saturday: no make-up day on Friday 31 December 2027.
    expect(nyseHolidays(2027)).toContain('2027-12-24');
    expect(nyseHolidays(2028)).not.toContain('2027-12-31');
    expect(nyseHolidays(2028)).not.toContain('2028-01-01');
  });

  it('lists the main European exchange holidays', () => {
    expect(europeHolidays(2027, false)).toEqual(['2027-01-01', '2027-03-26', '2027-03-29', '2027-05-01', '2027-12-25', '2027-12-26']);
    expect(europeHolidays(2027, true)).toContain('2027-12-31');
  });

  it('reads Nager.Date holidays, national ones and the given region', () => {
    const json = [
      { date: '2027-01-26', name: 'Australia Day', global: true, counties: null },
      { date: '2027-06-14', name: "King's Birthday", global: false, counties: ['AU-NSW', 'AU-VIC'] },
      { date: '2027-03-01', name: 'Labour Day', global: false, counties: ['AU-WA'] },
    ];
    expect(readNagerHolidays(json, 'AU-NSW')).toEqual(['2027-01-26', '2027-06-14']);
    expect(readNagerHolidays(json)).toEqual(['2027-01-26']);
    expect(readNagerHolidays({ error: 1 })).toEqual([]);
  });

  it('keeps markets shut on holidays', () => {
    // Thanksgiving 2026, 11 am New York.
    const t = new Date('2026-11-26T16:00:00Z');
    expect(isOpen(EXCHANGES.us, t)).toBe(false);
    expect(closedForHoliday('^GSPC', t)).toBe(true);
    const s = marketStatus('^GSPC', t);
    expect(s.holiday).toBe(true);
    expect(s.next?.toISOString()).toBe('2026-11-27T14:30:00.000Z');
    // NZX on a holiday loaded from Nager.Date.
    const nzDay = new Date('2027-06-24T23:00:00Z'); // Friday 25 June 2027, 11 am in Auckland
    expect(isOpen(EXCHANGES.nzx, nzDay)).toBe(true);
    expect(isOpen(EXCHANGES.nzx, nzDay, { NZ: ['2027-06-25'] })).toBe(false);
    expect(marketStatus('^NZ50', nzDay, { NZ: ['2027-06-25'] }).holiday).toBe(true);
  });

  it('knows which countries to load holidays for', () => {
    expect(holidayCountries(['^NZ50', '^GSPC', '^AXJO', 'NZDUSD=X', '^FTSE', '^GDAXI', 'FPH.NZ'])).toEqual(['AU', 'GB', 'NZ']);
  });
});
