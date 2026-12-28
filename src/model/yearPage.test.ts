import { describe, expect, it } from 'vitest';
import { buildLedger, type Ledger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { FLOW_KEYS } from './flow';
import { bankTransactions, type Txn } from './merchants';
import { firstPageYear, pageYears, yearPage } from './yearPage';

const today = new Date('2026-10-05T00:00:00Z');
const load = async () => buildLedger(await loadSheet(gridSource(sampleSheet()), () => today, () => gridSource(sampleHoldings())));
/** The same ledger with something added to a column in one year or month. */
const more = (l: Ledger, row: number, key: string, by: number): Ledger => ({ ...l, num: (k, r) => l.num(k, r) + (k === key && r === row ? by : 0) });
const paid = (merchant: string, year: number, month: number, amount: number, column = 'streaming'): Txn => ({ table: 'card', year, month, column, category: 'fun', merchant, amount, description: '' });

describe('the year on one page', () => {
  it('begins with the last year that is over', async () => {
    const l = await load();
    expect(l.lastActual).toEqual({ year: 2026, month: 9 });
    expect(pageYears(l)[0]).toBe(2026);
    expect(firstPageYear(l)).toBe(2025);
    expect(yearPage(l, [], 2027)).toBeNull();
  });

  it('has what was kept, and what was left over in each month', async () => {
    const l = await load();
    const p = yearPage(l, bankTransactions(l), 2025)!;
    const row = l.yearRow(2025)!.row;
    expect(p.kept).toBeCloseTo(l.num(FLOW_KEYS.income, row) - l.num(FLOW_KEYS.expenses, row), 6);
    expect(p.putAway + p.leftOver).toBeCloseTo(p.kept, 6);
    expect([p.upTo, p.months.length, p.months[0].month]).toEqual([12, 12, '2025-01']);
    expect(p.months.reduce((n, m) => n + m.left, 0)).toBeCloseTo(p.leftOver, 0);
    expect(p.keptBefore).toBeGreaterThan(0);
    expect(p.biggest!.amount).toBe(Math.max(...bankTransactions(l).filter((t) => t.year === 2025 && t.category).map((t) => t.amount)));
  });

  it('puts the months so far beside the same months of the year before', async () => {
    const l = await load();
    const p = yearPage(l, [], 2026)!;
    const sum = (year: number, key: string) => l.months.filter((m) => m.year === year && m.month <= 9).reduce((n, m) => n + l.num(key, m.row), 0);
    expect([p.upTo, p.months.length]).toEqual([9, 9]);
    expect(p.income).toBeCloseTo(sum(2026, FLOW_KEYS.income), 6);
    expect(p.keptBefore).toBeCloseTo(1 - sum(2025, FLOW_KEYS.expenses) / sum(2025, FLOW_KEYS.income), 6);
  });

  it('says which category changed the most, either way', async () => {
    const l = await load();
    const row = l.yearRow(2025)!.row;
    const was = yearPage(l, [], 2025)!;
    const up = yearPage(more(more(l, row, 'car', 5000), row, FLOW_KEYS.expenses, 5000), [], 2025)!;
    expect(up.wentUp!.label).toBe('Car');
    expect(up.wentUp!.by).toBeGreaterThan(4000);
    expect(up.kept).toBeCloseTo(was.kept - 5000, 6);
  });

  it('finds the subscriptions that stopped in the year', async () => {
    const l = await load();
    const months = (year: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => [year, from + i] as const);
    const txns = [
      ...months(2025, 1, 6).map(([y, m]) => paid('Old Films', y, m, 18)),
      ...[...months(2025, 1, 12), ...months(2026, 1, 9)].map(([y, m]) => paid('Music', y, m, 12)),
      ...months(2025, 1, 12).map(([y, m]) => paid('Paper', y, m, 9)),
    ];
    expect(yearPage(l, txns, 2025)!.stopped).toEqual({ names: ['Old Films'], aMonth: 18 });
    // Its last payment was in December, so it stopped in the new year.
    expect(yearPage(l, txns, 2026)!.stopped).toEqual({ names: ['Paper'], aMonth: 9 });
    expect(yearPage(l, txns, 2024)!.stopped).toBeNull();
  });
});
