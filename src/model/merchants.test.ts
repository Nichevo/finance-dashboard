import { describe, expect, it } from 'vitest';
import { buildLedger } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleSheet } from '../sample/sampleSheet';
import { bankTransactions, cleanMerchant, makeCleaner, MASKED, merchantFor, merchantTable, rangeWindow, yearWindow } from './merchants';

const ledger = async () => buildLedger(await loadSheet(gridSource(sampleSheet()), () => new Date('2026-10-05T00:00:00Z')));

describe('merchant names', () => {
  it('cleans descriptions with brand rules, places and foreign-currency notes', async () => {
    const c = makeCleaner((await ledger()).data.config);
    expect(cleanMerchant('FRESH MART LAKESIDE', c)).toBe('FreshMart');
    expect(cleanMerchant('CORNER CAFE RIVERTON', c)).toBe('Corner Cafe');
    expect(cleanMerchant('NOODLE BARLAKESIDE', c)).toBe('Noodle Bar');
    expect(cleanMerchant('FUELSTOP 88 LAKESIDE', c)).toBe('Fuelstop');
    expect(cleanMerchant('PAYPAL *CRAFTSUPPLY', c)).toBe('Craftsupply');
    expect(cleanMerchant('BOOKNOOK 4.50 EURO at a Conversion Rate of 0.55 incl fee', c)).toBe('Booknook');
  });
  it('never names people on account transfers', async () => {
    const c = makeCleaner((await ledger()).data.config);
    const row = (o: Record<string, string>) => (r: string) => o[r] ?? '';
    expect(merchantFor('account', row({ type: 'A/P', payee: 'A Friend', memo: 'Dinner' }), c)).toEqual([MASKED.toPerson, '']);
    expect(merchantFor('account', row({ type: 'TFR IN', payee: 'Someone' }), c)).toEqual([MASKED.fromPerson, '']);
    expect(merchantFor('account', row({ type: 'BILLPAY', payee: 'City Power', memo: 'Bill payment to CITY POWER 12-3456-0012345-00' }), c)[0]).toBe('City Power');
    expect(merchantFor('wise', row({ text: 'Sent money to Some Person' }), c)).toEqual([MASKED.toPerson, '']);
  });
});

describe('bank transactions', () => {
  it('reads both tables with spending as positive amounts', async () => {
    const txns = bankTransactions(await ledger());
    expect(txns.some((t) => t.table === 'card' && t.merchant === 'FreshMart' && t.amount > 0)).toBe(true);
    expect(txns.some((t) => t.table === 'account' && t.merchant === 'City Power' && t.amount > 0 && t.column === 'power')).toBe(true);
    expect(txns.find((t) => t.description === 'FRESHMART REFUND')?.amount).toBeLessThan(0);
    expect(txns.every((t) => t.category !== undefined)).toBe(true);
  });
  it('compares the same months of the year before', async () => {
    const txns = bankTransactions(await ledger());
    const rows = merchantTable(txns, new Set(['groceries']), yearWindow(2026, 9));
    expect(rows[0].merchant).toBe('FreshMart');
    const sum = (y: number) => txns.filter((t) => t.column === 'groceries' && t.year === y && t.month <= 9).reduce((s, t) => s + t.amount, 0);
    expect(rows.reduce((s, r) => s + r.total, 0)).toBeCloseTo(sum(2026));
    expect(rows.reduce((s, r) => s + r.was, 0)).toBeCloseTo(sum(2025));
  });
  it('compares a run of months with the run just before it', async () => {
    const txns = bankTransactions(await ledger());
    const end = 2026 * 12 + 8;
    const rows = merchantTable(txns, new Set(['power']), rangeWindow(end - 2, end));
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(3);
    expect(rows[0].was).toBeGreaterThan(0);
    expect(rows[0].earlier).toHaveLength(2);
    expect(rows[0].earlier[0]).toBeGreaterThan(0);
  });
});

describe('spending over the years', async () => {
  const { needsWantsByYear, categoryTrends, columnTrends, merchantTrends } = await import('./spending');
  it('splits each year into needs, wants and the rest', async () => {
    const l = await ledger();
    const ys = needsWantsByYear(l);
    expect(ys.map((y) => y.kind)).toEqual(['actual', 'actual', 'actual', 'mixed', 'forecast']);
    for (const y of ys) {
      expect(y.needs + y.wants + y.other).toBeCloseTo(y.total);
      expect(y.needs).toBeGreaterThan(0);
    }
  });
  it('drills from categories to columns to merchants', async () => {
    const l = await ledger();
    const cats = categoryTrends(l);
    const food = cats.find((c) => c.id === 'cat:food')!;
    expect(food.byYear[2024]).toBeGreaterThan(0);
    const cols = columnTrends(l, 'food');
    expect(cols.map((c) => c.id)).toEqual(['col:groceries', 'col:lunches']);
    const m = merchantTrends(bankTransactions(l), 'groceries');
    expect(m[0].label).toBe('FreshMart');
    expect(Object.keys(m[0].byYear)).toEqual(['2025', '2026']);
  });
});

describe('status', async () => {
  const s = await import('./status');
  const today = new Date(2026, 9, 5); // 5 Oct 2026: September is due
  it('knows which month is due and which bank tables are behind', async () => {
    const l = await ledger();
    expect(s.duePeriod(today)).toEqual({ year: 2026, month: 9 });
    const checks = s.updateChecks(l, today);
    expect(checks.filter((c) => c.level === 'due').map((c) => c.title)).toEqual(['Add the 2027 forecast'].filter(() => !l.yearRow(2027)));
    expect(checks.some((c) => c.level === 'ok' && /up to September 2026/.test(c.title))).toBe(true);
    const later = s.updateChecks(l, new Date(2026, 11, 3));
    expect(later.some((c) => c.level === 'due' && /October 2026 to November 2026/.test(c.title))).toBe(true);
  });
  it('reads reminders and works out when they are due', async () => {
    const cfg = (await ledger()).data.config;
    expect(cfg.tasks.map((t) => t.every)).toEqual(['monthly', 'monthly', 'yearly', 'quarterly']);
    const review = cfg.tasks.find((t) => t.key === 'review')!;
    expect(review.months).toEqual([3]);
    expect(s.taskDue(review, { year: 2026, month: 3 })).toBe(true);
    expect(s.taskDue(review, { year: 2026, month: 9 })).toBe(false);
    expect(s.openCount(await ledger(), today, { [s.tickKey(cfg.tasks[0], { year: 2026, month: 9 })]: true })).toBe(1);
  });
  it('finds bank categories that are not linked', async () => {
    const book = sampleSheet();
    book.Bank.push(['02/09/2026', 'GADGET HUT', '$80', 'Gadgets', '01/09/2026', '', '', '', '', '', '', '']);
    const l = buildLedger(await loadSheet(gridSource(book), () => new Date('2026-10-05T00:00:00Z')));
    const u = s.unlinkedCategories(l, today);
    expect(u).toEqual([{ table: 'card', category: 'Gadgets', count: 1, total: 80 }]);
    expect(s.missingChecks(l, today).some((m) => m.level === 'missing' && /Gadgets/.test(m.title))).toBe(true);
  });
});
