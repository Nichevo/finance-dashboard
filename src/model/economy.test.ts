import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_DATES, BUILT_IN_UNTIL, INDICATORS, changes, countryTable, econCalendar, figure, figureText, gdtRun, imfYears, indicatorsFor, isStale, keyFor,
  econSettings, latest, ocrPath, perYear, periodLabel, rankText, rateGap, readFredCsv, readGdt, readImf, readLabelled, readOcrTrack, trendText, yearOnYear,
} from './economy';

const ind = (k: string) => INDICATORS.find((i) => i.key === k)!;

describe('reading the sources', () => {
  it('reads FRED CSV, skipping missing values', () => {
    const csv = 'observation_date,IRLTLT01NZM156N\n2026-08-01,4.71\n2026-09-01,.\n2026-10-01,5.01\n';
    expect(readFredCsv(csv)).toEqual([{ date: '2026-08-01', value: 4.71 }, { date: '2026-10-01', value: 5.01 }]);
    expect(readFredCsv('<html>error</html>')).toEqual([]);
  });

  it('reads IMF DataMapper JSON', () => {
    const json = { values: { NGDP_RPCH: { NZL: { '2026': 1.2, '2027': 2.1 }, AUS: { '2026': 1.8 } } }, api: { version: '1' } };
    expect(readImf(json, 'NGDP_RPCH')).toEqual({ NZL: { '2026': 1.2, '2027': 2.1 }, AUS: { '2026': 1.8 } });
    expect(readImf({}, 'NGDP_RPCH')).toEqual({});
  });
});

describe('series arithmetic', () => {
  const quarterly = ['2025-01-01', '2025-04-01', '2025-07-01', '2025-10-01', '2026-01-01', '2026-04-01'].map((date, i) => ({ date, value: 100 + i }));

  it('tells monthly from quarterly', () => {
    expect(perYear(quarterly)).toBe(4);
    expect(perYear([{ date: '2026-09-01', value: 1 }, { date: '2026-10-01', value: 1 }])).toBe(12);
    expect(perYear([{ date: '2025-01-01', value: 1 }, { date: '2026-01-01', value: 1 }])).toBe(1);
  });

  it('works out change over a year and change since last', () => {
    expect(yearOnYear(quarterly).map((o) => +o.value.toFixed(2))).toEqual([4, 3.96]);
    expect(changes([{ date: 'a', value: 100 }, { date: 'b', value: 130 }])).toEqual([{ date: 'b', value: 30 }]);
    expect(latest(quarterly)).toMatchObject({ value: 105, prev: 104, yearAgo: 101 });
  });

  it('labels periods the way they are published', () => {
    expect(periodLabel('2026-07-01', 4)).toBe('Sep 2026 qtr');
    expect(periodLabel('2026-10-01', 12)).toBe('Oct 2026');
    expect(periodLabel('2025-01-01', 1)).toBe('2025');
  });

  it('flags figures that have stopped coming', () => {
    expect(isStale('2023-07-01', '2026-12-04', 4)).toBe(true);
    expect(isStale('2026-07-01', '2026-12-04', 4)).toBe(false);
    expect(isStale('2026-06-01', '2026-12-04', 12)).toBe(true);
  });

  it('builds a figure with its trend', () => {
    const f = figure(ind('nz_unemp'), [{ date: '2026-04-01', value: 5.6 }, { date: '2026-07-01', value: 5.7 }], '2026-12-04')!;
    expect(f).toMatchObject({ value: 5.7, prev: 5.6, period: 'Sep 2026 qtr', stale: false });
    expect(figureText(f)).toBe('5.7%');
    expect(trendText(f)).toBe('up 0.1');
    const jobs = figure(ind('us_jobs'), [{ date: '2026-09-01', value: 159000 }, { date: '2026-10-01', value: 159150 }, { date: '2026-11-01', value: 159270 }], '2026-12-04')!;
    expect(figureText(jobs)).toBe('+120k');
    expect(trendText(jobs)).toBe('down 30k');
  });

  it('lets a setting swap the series behind a figure', () => {
    const i = indicatorsFor({ econ_series: 'nz_cpi=abc123; nonsense=XYZ; nz_house = QNZR628BIS' });
    expect(i.nz_cpi.series).toBe('ABC123');
    expect(i.nz_house.series).toBe('QNZR628BIS');
    expect(i.nz_unemp.series).toBe('LRUNTTTTNZQ156S');
  });
});

describe('economic calendar', () => {
  it('has verified built-in dates in order of the schedule', () => {
    expect(BUILT_IN_DATES.find((d) => d.date === '2026-12-09' && d.key === 'ocr')?.title).toMatch(/Monetary Policy Statement/);
    // Fed decides on 9 December in New York: 10 December in NZ.
    expect(BUILT_IN_DATES.some((d) => d.date === '2026-12-10' && d.key === 'us_fed')).toBe(true);
    expect(BUILT_IN_DATES.some((d) => d.date === '2026-12-08' && /RBA/.test(d.title))).toBe(true);
    expect(BUILT_IN_UNTIL).toBe('2028-02-09');
  });

  it('matches typed releases to figures', () => {
    expect(keyFor('NZ CPI (Sep quarter)')).toBe('nz_cpi');
    expect(keyFor('Stats NZ labour market statistics')).toBe('nz_unemp');
    expect(keyFor('US nonfarm payrolls')).toBe('us_jobs');
    expect(keyFor('RBA cash rate decision')).toBeUndefined();
    expect(keyFor('RBNZ OCR')).toBe('ocr');
    expect(keyFor('NZ GDP')).toBe('nz_gdp');
    expect(keyFor('Australian CPI')).toBeUndefined();
  });

  it('merges built-in, setting and notes dates; a typed date replaces the built-in one', () => {
    const cal = econCalendar({
      today: '2026-12-04',
      marketDates: [{ date: '2026-12-09', title: 'RBNZ OCR decision' }, { date: '2027-03-01', title: 'Too far ahead' }],
      notes: [
        { company: 'Economy', kind: 'Upcoming', date: '2026-12-17', title: 'NZ GDP (Sep quarter)' },
        { company: 'Fisher & Paykel', kind: 'Upcoming', date: '2026-12-18', title: 'Half-year result' },
      ],
    });
    const titles = cal.map((d) => `${d.date} ${d.title}`);
    expect(titles).toContain('2026-12-09 RBNZ OCR decision');
    expect(titles.filter((t) => t.startsWith('2026-12-09') && /RBNZ/.test(t))).toHaveLength(1);
    expect(titles).toContain('2026-12-17 NZ GDP (Sep quarter)');
    expect(titles.some((t) => /Half-year/.test(t))).toBe(false);
    expect(titles.some((t) => /Too far/.test(t))).toBe(false);
    // A week back: the US jobs report that landed on 5 December NZ time is still ahead; 4 December's is included as today.
    expect(cal.some((d) => d.key === 'us_jobs' && d.date === '2026-12-05')).toBe(true);
    expect(cal[0].date >= '2026-11-27').toBe(true);
  });
});

describe('settings for what no free source carries', () => {
  it('reads mortgage rates', () => {
    expect(readLabelled('Floating 6.1%; 1 year: 4.9; 2 years=5.0; junk')).toEqual([
      { label: 'Floating', value: 6.1 }, { label: '1 year', value: 4.9 }, { label: '2 years', value: 5 },
    ]);
  });

  it('reads dairy auctions, newest first, and their run', () => {
    const g = readGdt('2026-11-18 -0.8; 2026-12-02 +1.5%; 2026-11-04 2');
    expect(g[0]).toEqual({ date: '2026-12-02', change: 1.5 });
    expect(+gdtRun(g, 3)!.toFixed(2)).toBe(2.7);
    expect(gdtRun(g, 4)).toBeNull();
  });

  it('reads the RBNZ cash rate track and says where it heads', () => {
    const t = readOcrTrack('2027-12 2.5; 2027-03 2.25; nonsense');
    expect(t).toEqual([{ period: '2027-03', rate: 2.25 }, { period: '2027-12', rate: 2.5 }]);
    expect(ocrPath(2.25, t)).toBe("The RBNZ's own track has it rising to about 2.50% by Dec 2027 (+0.25 points).");
    expect(ocrPath(2.5, t)).toMatch(/hold around 2.50% to Dec 2027/);
    expect(ocrPath(null, t)).toBe('');
  });

  it('works out the NZ–US rate gap only for the same month', () => {
    const nz = figure(ind('nz_10y'), [{ date: '2026-09-01', value: 4.94 }, { date: '2026-10-01', value: 5.01 }], '2026-12-04');
    const us = figure(ind('us_10y'), [{ date: '2026-09-01', value: 4.1 }, { date: '2026-10-01', value: 4.0 }], '2026-12-04');
    const g = rateGap(nz, us)!;
    expect(+g.gap.toFixed(2)).toBe(1.01);
    expect(+g.prev!.toFixed(2)).toBe(0.84);
    const usOld = figure(ind('us_10y'), [{ date: '2026-08-01', value: 4.1 }, { date: '2026-09-01', value: 4.0 }], '2026-12-04');
    expect(rateGap(nz, usOld)).toBeNull();
  });
});

describe('country comparison', () => {
  it('builds rows and ranks NZ', () => {
    const data = { NGDP_RPCH: { NZL: { '2026': 1.0 }, AUS: { '2026': 1.8 }, USA: { '2026': 2.0 }, JPN: { '2026': 0.6 } } };
    const rows = countryTable(data, ['2026']);
    expect(rows[0]).toMatchObject({ code: 'NZL', label: 'NZ' });
    expect(rows[0].values.NGDP_RPCH['2026']).toBe(1.0);
    expect(rows[0].values.PCPIPCH['2026']).toBeNull();
    expect(rankText(rows, 'NGDP_RPCH', '2026')).toBe('middle of the pack');
    expect(imfYears('2026-12-04')).toEqual(['2025', '2026', '2027']);
  });
});

describe('figures from the monthly notes run', () => {
  it('fills empty settings from Economy rows, newest first; a typed setting wins', () => {
    const notes = [
      { company: 'Economy', kind: 'Dairy auction', date: '2026-11-18', title: 'GDT price index -0.8%' },
      { company: 'Economy', kind: 'Dairy auction', date: '2026-12-02', title: '+1.5%' },
      { company: 'Economy', kind: 'Mortgage rates', date: '2026-11-01', title: 'Floating 6.3; 1 year 5.0' },
      { company: 'Economy', kind: 'Mortgage rates', date: '2026-12-01', title: 'Floating 6.2; 1 year 4.9' },
      { company: 'Economy', kind: 'OCR track', date: '2026-11-26', title: '2027-03 2.25; 2027-12 2.5' },
      { company: 'Other Co', kind: 'Mortgage rates', date: '2026-12-03', title: 'ignore me 1' },
    ];
    const s = econSettings({}, notes);
    expect(readGdt(s.gdt)).toEqual([{ date: '2026-12-02', change: 1.5 }, { date: '2026-11-18', change: -0.8 }]);
    expect(s.mortgage_rates).toBe('Floating 6.2; 1 year 4.9');
    expect(s.ocr_track).toBe('2027-03 2.25; 2027-12 2.5');
    expect(econSettings({ mortgage_rates: 'Floating 7' }, notes).mortgage_rates).toBe('Floating 7');
  });
});
