import { describe, expect, it } from 'vitest';
import { comingUp, nextAnnual, nextDividends, nextResults, upcomingNotes } from './upcoming';
import type { CompanyNote } from './events';

const note = (date: string, kind: string, title: string): CompanyNote => ({ company: 'Example Co', ticker: 'EXC', date, kind, title, detail: '', url: '', period: '', by: '' });

describe('coming up', () => {
  it('estimates quarterly results from last year', () => {
    const r = nextResults(['2025-11-05', '2026-02-04', '2026-05-06', '2026-08-05', '2026-11-04'], '2026-11-26')!;
    expect(r.title).toBe('Quarterly results');
    expect(r.date).toBe('2027-02-03'); // a year after 2026-02-04, same weekday
    expect(r.estimate).toBe(true);
  });
  it('estimates half-year results without a year of history', () => {
    const r = nextResults(['2026-02-20', '2026-08-21'], '2026-11-26')!;
    expect(r.title).toBe('Half-year results');
    expect(r.date).toBe('2027-02-19');
    expect(nextResults([], '2026-11-26')).toBeNull();
  });
  it('expects the annual report a year after the last', () => {
    expect(nextAnnual(['2025-02-12', '2026-02-11'], '2026-11-26')!.date).toBe('2027-02-10');
    expect(nextAnnual([], '2026-11-26')).toBeNull();
  });
  it('expects last year\'s dividends again', () => {
    const d = nextDividends([{ date: '2025-11-20', amount: 0.5 }, { date: '2025-12-10', amount: 0.5 }, { date: '2026-06-10', amount: 0.25 }], '2026-11-26', 'NZD');
    expect(d.map((x) => x.date)).toEqual(['2026-12-09', '2027-06-09']);
    expect(d[0].detail).toBe('0.500 NZD a share a year ago');
  });
  it('takes dated sheet rows still ahead', () => {
    const n = upcomingNotes([note('2026-12-01', 'Upcoming', 'Half-year result'), note('2026-10-01', 'Event', 'Old'), note('2026-12-05', 'Summary', 'Not a date')], '2026-11-26');
    expect(n.map((x) => x.title)).toEqual(['Half-year result']);
    expect(n[0].estimate).toBe(false);
  });
  it('lets sheet rows replace nearby estimates and keeps the window', () => {
    const out = comingUp([
      { date: '2026-12-10', kind: 'results', title: 'Half-year results', estimate: true },
      { date: '2026-12-15', kind: 'annual', title: 'Annual report', estimate: true },
      { date: '2026-12-02', kind: 'note', title: 'Half-year result', estimate: false },
      { date: '2026-12-09', kind: 'dividend', title: 'Dividend (ex-date)', estimate: true },
      { date: '2027-06-01', kind: 'dividend', title: 'Dividend (ex-date)', estimate: true },
    ], '2026-11-26', 90);
    expect(out.map((x) => x.title)).toEqual(['Half-year result', 'Dividend (ex-date)']);
  });
});
