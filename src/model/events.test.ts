import { describe, expect, it } from 'vitest';
import type { Profile } from './company';
import { readProfile } from './company';
import { bigMoves, isoDate, noteEvents, noteSections, notesFor, placeEvents, priceEvents, readCompanyNotes, secEvents } from './events';
import { readYahooChart } from './price';
import type { PriceHistory } from './price';
import { companyNotesTab } from '../sample/sampleSheet';
import { readWatchlist } from './watchlist';

const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000;

describe('key events', () => {
  it('keeps annual reports and notable announcements from the SEC, and drops routine ones', () => {
    const p = readProfile({
      name: 'Robot maker H',
      filings: { recent: {
        form: ['8-K', '10-K', '8-K', '8-K'],
        accessionNumber: ['1', '2', '3', '4'],
        primaryDocument: ['a.htm', 'b.htm', 'c.htm', 'd.htm'],
        filingDate: ['2025-11-03', '2025-08-27', '2025-06-01', '2025-03-03'],
        reportDate: ['', '2025-06-30', '', ''],
        items: ['2.02,9.01', '', '5.07', '5.02,2.06'],
      } },
    }, 123);
    const ev = secEvents(p);
    expect(ev.map((e) => [e.date, e.kind])).toEqual([['2025-08-27', 'report'], ['2025-11-03', 'results'], ['2025-03-03', 'warning']]);
    expect(ev[2].tone).toBe('bad');
    expect(ev[0].detail).toBe('Year to 2025-06-30');
  });
  it('reads dividends and splits from Yahoo, and marks dividend changes and splits', () => {
    const h = readYahooChart({ chart: { result: [{
      meta: { symbol: 'RBTH', currency: 'USD' },
      timestamp: [day('2024-01-01'), day('2025-01-01')],
      indicators: { quote: [{ close: [10, 12] }] },
      events: {
        dividends: { a: { amount: 0.5, date: day('2024-03-01') }, b: { amount: 0.52, date: day('2024-09-01') }, c: { amount: 0.6, date: day('2025-03-01') } },
        splits: { s: { numerator: 4, denominator: 1, date: day('2024-06-10') } },
      },
    }] } })!;
    expect(h.dividends).toHaveLength(3);
    const ev = priceEvents(h);
    expect(ev.map((e) => e.title)).toEqual(['Dividend raised 15%', 'Share split 4-for-1']);
    expect(ev[0].tone).toBe('good');
  });
  it('finds only the biggest price moves', () => {
    const closes = [100, 101, 100, 102, 101, 75, 76, 77, 76, 95, 96];
    const h: PriceHistory = { symbol: 'X', currency: 'USD', dates: closes.map((_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`), closes };
    const ev = bigMoves(h, 4);
    expect(ev.map((e) => [e.date, e.title])).toEqual([['2025-01-06', 'Price down 26% in a day'], ['2025-01-10', 'Price up 25% in a day']]);
    expect(bigMoves({ ...h, closes: h.closes.map(() => 100) })).toEqual([]);
  });
  it('places events on the chart, sharing a number when they fall on the same point', () => {
    const dates = ['2025-01-06', '2025-01-13', '2025-01-20', '2025-01-27'];
    const ms = placeEvents([
      { date: '2025-01-14', kind: 'results', title: 'Results' },
      { date: '2025-01-15', kind: 'note', title: 'New CEO' },
      { date: '2024-12-01', kind: 'report', title: 'Too early' },
      { date: '2025-01-28', kind: 'move', title: 'Last week' },
    ], dates);
    expect(ms.map((m) => [m.n, m.i, m.events.length])).toEqual([[1, 1, 2], [2, 3, 1]]);
  });
});

describe('company notes', () => {
  const notes = readCompanyNotes(companyNotesTab());
  it('reads the tab and matches a company by ticker or name', () => {
    expect(notes).toHaveLength(8);
    expect(notesFor(notes, 'Something else', 'RBTH.US')).toHaveLength(8);
    expect(notesFor(notes, 'Robot Maker H Inc', '')).toHaveLength(8);
    expect(notesFor(notes, 'Chipmaker A', 'CHPA')).toHaveLength(0);
    expect(notes[0].by).toBe('Claude');
  });
  it('groups the latest report into sections and keeps earlier years', () => {
    const ps = noteSections(notes);
    expect(ps.map((p) => p.period)).toEqual(['FY2025', 'FY2024']);
    expect(ps[0].sections.map((s) => [s.key, s.notes.length])).toEqual([['summary', 1], ['change', 2], ['outlook', 1], ['risk', 1], ['view', 1]]);
  });
  it('turns Event rows into chart events', () => {
    expect(noteEvents(notes)).toEqual([{ date: '2025-03-03', kind: 'note', title: 'New chief executive started', detail: 'Came from a logistics software company.', url: 'https://example.com/ceo' }]);
  });
  it('reads dates written in the usual ways', () => {
    expect(isoDate('2025-8-7')).toBe('2025-08-07');
    expect(isoDate('27/08/2025')).toBe('2025-08-27');
    expect(isoDate('27 Aug 2025')).toBe('2025-08-27');
    expect(isoDate('27/Aug/2025')).toBe('2025-08-27');
    expect(isoDate('August 2025')).toBe('2025-08-01');
    expect(isoDate('soon')).toBe('');
  });
  it('reads the Follow column of the watchlist', () => {
    expect(readWatchlist([['Company', 'Ticker', 'Follow'], ['A', 'AA', 'yes'], ['B', 'BB', 'no'], ['C', 'CC', '']]).map((w) => w.follow)).toEqual([true, false, true]);
    expect(readWatchlist([['Company'], ['A']])[0].follow).toBe(true);
  });
});

// Keep the type import used.
export type _P = Profile;
