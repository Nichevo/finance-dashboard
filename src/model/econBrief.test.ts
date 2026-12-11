import { describe, expect, it } from 'vitest';
import {
  BRIEF_DEFAULTS, calendarHighlights, dayLabel, extremeAge, flagFor, levelsFromChanges, moveSize, nextFor, pickHighlights, rangeOver, relDay, seriesHighlights, streak, whenText,
} from './econBrief';
import type { BriefSeries } from './econBrief';
import { econCalendar } from './economy';
import type { EconDate, Obs } from './economy';

const quarterly = (vals: number[], from = 2015): Obs[] => vals.map((value, i) => ({ date: `${from + Math.floor(i / 4)}-${String((i % 4) * 3 + 1).padStart(2, '0')}-01`, value }));

describe('dates', () => {
  it('says how far away a date is', () => {
    expect(relDay('2026-12-11', '2026-12-11')).toBe('Today');
    expect(relDay('2026-12-12', '2026-12-11')).toBe('Tomorrow');
    expect(relDay('2026-12-17', '2026-12-11')).toBe('in 6 days');
    expect(relDay('2026-12-10', '2026-12-11')).toBe('Yesterday');
    expect(relDay('2026-12-08', '2026-12-11')).toBe('3 days ago');
  });
  it('labels days without the year unless it differs', () => {
    expect(dayLabel('2026-12-12', '2026-12-11')).toBe('Sat 12 Dec');
    expect(dayLabel('2027-01-13', '2026-12-11')).toBe('Wed 13 Jan 2027');
    expect(whenText('2026-12-09', '2026-12-11')).toBe('on Wed');
    expect(whenText('2026-12-10', '2026-12-11')).toBe('yesterday');
  });
  it('finds the next date for a figure', () => {
    const d: EconDate[] = [{ date: '2026-12-01', title: 'a', key: 'nz_gdp', source: 'built-in' }, { date: '2026-12-18', title: 'b', key: 'nz_gdp', source: 'built-in' }];
    expect(nextFor('nz_gdp', d, '2026-12-11')?.date).toBe('2026-12-18');
    expect(nextFor('us_cpi', d, '2026-12-11')).toBeNull();
  });
});

describe('rules', () => {
  it('finds how long since a value was this high or low', () => {
    const obs = quarterly([5, 4, 3, 3.5, 4, 4.2, 4.5, 4.8, 5.1, 5.2, 5.4, 5.6]);
    expect(extremeAge(obs, 'high')?.ever).toBe(true);
    expect(extremeAge(obs, 'high')?.years).toBeCloseTo(2.75, 1);
    expect(extremeAge(obs, 'low')?.years).toBeCloseTo(0.25, 1);
    expect(extremeAge(obs.slice(0, 1), 'high')).toBeNull();
  });
  it('counts streaks', () => {
    expect(streak([1, 2, 3, 4])).toBe(3);
    expect(streak([4, 3, 2, 3])).toBe(1);
    expect(streak([4, 3, 2, 1])).toBe(-3);
    expect(streak([1, 2, 2])).toBe(0);
  });
  it('compares the newest move with the usual one', () => {
    const m = moveSize([1, 1.1, 1.2, 1.1, 1.2, 1.3, 1.9])!;
    expect(m.usual).toBeCloseTo(0.1);
    expect(m.times).toBeCloseTo(6);
    expect(moveSize([1, 2])).toBeNull();
  });
  it('turns auction changes into levels', () => {
    expect(levelsFromChanges([10, -50], 100)).toEqual([100, 50, 55.00000000000001]);
  });
  it('ranges over recent years', () => {
    expect(rangeOver(quarterly([9, 1, 2, 3, 4, 5, 6, 7, 8]), 1.1)).toEqual([4, 8]);
  });
});

describe('series highlights', () => {
  const unemp: BriefSeries = { id: 'nz_unemp', label: 'Unemployment', unit: '%', why: 'w', obs: quarterly([5.6, 4.5, 4.0, 3.8, 3.6, 3.4, 3.4, 3.6, 3.9, 4.3, 4.6, 4.8, 5.1, 5.4]) };
  it('flags a high not seen for years, and the streak', () => {
    const h = seriesHighlights(unemp);
    expect(h[0]).toMatchObject({ kind: 'unusual', id: 'nz_unemp' });
    expect(h[0].title).toBe('Unemployment 5.4%, highest in 3 years');
    expect(h.find((x) => x.kind === 'streak')?.title).toBe('Unemployment up 7 times in a row');
  });
  it('flags a figure outside its band when nothing else stands out', () => {
    const cpi: BriefSeries = { id: 'nz_cpi', label: 'Inflation', unit: '%', why: 'w', band: [1, 3], bandName: "RBNZ's 1–3% target", obs: quarterly([3.5, 3.4, 3.2, 3.3, 3.1, 3.2]) };
    expect(seriesHighlights(cpi, { ...BRIEF_DEFAULTS, years: 99 })[0].title).toBe("Inflation 3.2%, above the RBNZ's 1–3% target");
  });
  it('flags a move bigger than usual', () => {
    const s: BriefSeries = { id: 'x', label: 'Rate', unit: '%', why: 'w', obs: quarterly([4, 4.1, 4.0, 4.1, 4.0, 4.1, 4.0, 4.6]) };
    expect(seriesHighlights(s, { ...BRIEF_DEFAULTS, years: 99 })[0]).toMatchObject({ tag: 'Big move' });
  });
  it('is quiet for an ordinary figure', () => {
    const s: BriefSeries = { id: 'x', label: 'Rate', unit: '%', why: 'w', obs: quarterly([4, 4.1, 4.0, 4.1, 4.0, 4.1, 4.0, 4.05]) };
    expect(seriesHighlights(s, { ...BRIEF_DEFAULTS, years: 99 })).toEqual([]);
  });
});

describe('calendar highlights and picking', () => {
  const dates: EconDate[] = [
    { date: '2026-12-09', title: 'RBNZ cash rate decision + Monetary Policy Statement (new forecasts)', key: 'ocr', big: true, source: 'built-in' },
    { date: '2026-12-12', title: 'US inflation (CPI)', key: 'us_cpi', source: 'built-in' },
    { date: '2026-12-25', title: 'NZ GDP', key: 'nz_gdp', source: 'setting' },
    { date: '2026-11-20', title: 'Old', big: true, source: 'built-in' },
  ];
  const h = calendarHighlights(dates, '2026-12-11', (d) => (d.key === 'ocr' ? 'Cash rate now 2.25%' : d.key === 'us_cpi' ? 'Last 3.0%' : ''));
  it('picks just-out and coming-soon events only', () => {
    expect(h.map((x) => x.kind)).toEqual(['changed', 'next']);
    expect(h[0]).toMatchObject({ title: 'RBNZ cash rate decision and new forecasts on Wed', why: 'Cash rate now 2.25%' });
    expect(h[1]).toMatchObject({ tag: 'Tomorrow', title: 'US inflation (CPI) tomorrow' });
  });
  it('keeps the best one per tile and the count', () => {
    const all = [...h, { kind: 'streak' as const, tag: 'Streak', title: 'Other ocr', why: '', score: 10, id: 'ocr' }, { kind: 'streak' as const, tag: 'Streak', title: 'Dairy', why: '', score: 51, id: 'dairy' }];
    expect(pickHighlights(all, { ...BRIEF_DEFAULTS, count: 2 }).map((x) => x.id)).toEqual(['ocr', 'us_cpi']);
    expect(flagFor('ocr', all)?.kind).toBe('changed');
  });
});

describe('calendar duplicates', () => {
  it('treats a typed date a day or two off the built-in one as the same release', () => {
    const out = econCalendar({
      marketDates: [{ date: '2026-12-13', title: 'US inflation (CPI)' }], notes: [], today: '2026-12-01',
      builtIn: [{ date: '2026-12-11', title: 'US inflation (CPI)', key: 'us_cpi', source: 'built-in' }, { date: '2026-12-20', title: 'US inflation (CPI)', key: 'us_cpi', source: 'built-in' }],
    });
    expect(out.map((d) => d.date)).toEqual(['2026-12-13', '2026-12-20']);
  });
});
