import { describe, expect, it } from 'vitest';
import { currencySummary, dairySummary, datesSummary, figuresSummary, leadersSummary, moversSummary, rangeSummary, ratesSummary, splitSummary, weightsSummary } from './cardSummary';

const money = (n: number) => `$${Math.round(n).toLocaleString('en-NZ')}`;

describe('card summaries', () => {
  it('splits your move into shares and currency', () => {
    expect(splitSummary({ shares: 1610, currency: -370, covered: 1 }, money)).toBe('About +$1,240: shares +$1,610, NZD −$370');
    expect(splitSummary({ shares: 0, currency: 0, covered: 0 }, money)).toBe('');
  });
  it('says which way the currency effect went', () => {
    expect(currencySummary({ total: -370, rows: [1] }, money)).toBe('NZD moves took about $370 off this week');
    expect(currencySummary({ total: 120, rows: [1] }, money)).toBe('NZD moves added about $120 this week');
    expect(currencySummary({ total: 0, rows: [] }, money)).toBe('');
  });
  it('lists the next two dates from today', () => {
    const d = [{ date: '2026-12-01', title: 'Old' }, { date: '2026-12-10', title: 'US inflation' }, { date: '2026-12-16', title: 'NZ GDP' }, { date: '2026-12-17', title: 'Fed' }];
    expect(datesSummary(d, '2026-12-05', (x) => x.slice(5))).toBe('12-10 US inflation · 12-16 NZ GDP');
  });
  it('names the biggest riser and faller', () => {
    expect(moversSummary([{ name: 'A', move: 0.031 }], [{ name: 'B', move: -0.02 }])).toBe('A +3.1%, B −2.0%');
    expect(moversSummary([], [{ name: 'B', move: -0.02 }])).toBe('B −2.0%');
    expect(moversSummary([], [])).toBe('');
  });
  it('gives the best and worst of a list', () => {
    expect(rangeSummary([{ label: 'Energy', move: -0.018 }, { label: 'Tech', move: 0.024 }, { label: 'X', move: null }])).toBe('Tech +2.4%, Energy −1.8%');
    expect(rangeSummary([{ label: 'Tech', move: 0.024 }])).toBe('');
  });
  it('names the sector leader and laggard', () => {
    expect(leadersSummary([{ label: 'Energy', m3: -0.05 }, { label: 'Tech', m3: 0.04 }, { label: 'Health', m3: 0 }])).toBe('Tech leads, Energy lags over 3 months');
    expect(leadersSummary([])).toBe('');
  });
  it('finds the biggest gap between your sectors and the market', () => {
    expect(weightsSummary({ Tech: 0.31, Health: 0.12 }, { Tech: 24, Health: 11, Energy: 65 }, 'MSCI World')).toBe('Energy 0% vs 65% in MSCI World');
    expect(weightsSummary({ Tech: 0.4, Health: 0.6 }, { Tech: 24, Health: 76 }, 'MSCI World')).toBe('Tech 40% vs 24% in MSCI World');
    expect(weightsSummary({ Tech: 0.5, Other: 0.5 }, { Tech: 50, Other: 50 }, 'X')).toBe('');
  });
  it('writes rates and mood', () => {
    expect(ratesSummary({ ocr: 2.25, us10: 4.214, vix: 15.2, vixLow: 12, vixHigh: 22 })).toBe('OCR 2.25%, US 10-year 4.21%, VIX 15 normal');
    expect(ratesSummary({ ocr: null, us10: null, vix: 30, vixLow: 12, vixHigh: 22 })).toBe('VIX 30 nervous');
    expect(ratesSummary({ ocr: null, us10: null, vix: null, vixLow: null, vixHigh: null })).toBe('');
  });
  it('writes the dairy auction', () => {
    expect(dairySummary([{ change: 1.4 }, { change: -0.6 }])).toBe('Dairy +1.4% at the last auction');
    expect(dairySummary([{ change: -0.6 }])).toBe('Dairy −0.6% at the last auction');
    expect(dairySummary([])).toBe('');
  });
  it('joins figures, keeping acronyms', () => {
    expect(figuresSummary([{ label: 'Inflation', text: '2.7%' }, { label: 'Unemployment', text: '5.1%' }, { label: 'GDP', text: null }])).toBe('Inflation 2.7%, unemployment 5.1%');
    expect(figuresSummary([{ label: 'Inflation', text: '2.7%' }, { label: 'NZ GDP', text: '1.2%' }])).toBe('Inflation 2.7%, NZ GDP 1.2%');
  });
});
