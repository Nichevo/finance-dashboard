import { describe, expect, it } from 'vitest';
import { layoutSankey } from '../charts/sankey';
import { parseConfig } from '../config/appConfig';
import { colToIndex, indexToCol, parseRange } from '../data/a1';
import { buildLedger, parseDateMonth, parseMonthLabel, sumGetter } from '../data/ledger';
import { findHeader, loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { buildFlow } from './flow';
import { evalFormula, parseFormula } from './formula';
import { homeSummary } from './home';

const load = (book = sampleSheet()) => loadSheet(gridSource(book), () => new Date('2026-10-05T00:00:00Z'), () => gridSource(sampleHoldings()));

describe('A1 helpers', () => {
  it('converts column letters both ways', () => {
    expect(colToIndex('A')).toBe(0);
    expect(colToIndex('AA')).toBe(26);
    expect(colToIndex('HG')).toBe(214);
    for (const i of [0, 25, 26, 51, 52, 214, 700]) expect(colToIndex(indexToCol(i))).toBe(i);
  });
  it('parses the range shapes the loader uses', () => {
    expect(parseRange("'My ''Tab'''!B:B")).toEqual({ tab: "My 'Tab'", c0: 1, c1: 1, r0: undefined, r1: undefined });
    expect(parseRange("'Plan'!3:3")).toMatchObject({ tab: 'Plan', r0: 2, r1: 2 });
    expect(parseRange('Plan')).toEqual({ tab: 'Plan' });
  });
});

describe('formulas', () => {
  const get = (k: string) => ({ a: 10, b: 3, c: 1 })[k] ?? 0;
  it('adds and subtracts keys and numbers', () => {
    expect(evalFormula('a - b - c', get)).toBe(6);
    expect(evalFormula('-a + 2', get)).toBe(-8);
    expect(evalFormula('a', get)).toBe(10);
  });
  it('rejects junk', () => expect(() => parseFormula('a * b')).toThrow());
});

describe('labels and dates', () => {
  it('reads month labels', () => {
    expect(parseMonthLabel('Oct/2026')).toEqual({ year: 2026, month: 10 });
    expect(parseMonthLabel('2026-03')).toEqual({ year: 2026, month: 3 });
    expect(parseMonthLabel('Year:')).toBeNull();
  });
  it('reads day/month/year dates', () => expect(parseDateMonth('01/09/2026')).toEqual({ year: 2026, month: 9 }));
});

describe('AppConfig and loading', () => {
  it('finds repeated headers by occurrence', () => {
    expect(findHeader(['A', 'Insurance', 'B', 'insurance '], 'Insurance', 2)).toBe(3);
    expect(findHeader(['A'], 'Insurance')).toBe(-1);
  });
  it('reports bad config rows', () => {
    const cfg = parseConfig([['Type', 'Key', 'Tab', 'Header'], ['field', 'x', '', ''], ['nonsense', 'y']]);
    expect(cfg.problems).toHaveLength(2);
  });
  it('loads every sample field and survives an inserted column', async () => {
    const book = sampleSheet();
    const before = await load(book);
    expect(before.missing).toEqual([]);
    // Insert a column at C in the plan tab: nothing should move for the app.
    book.Plan = book.Plan.map((r, i) => [...r.slice(0, 2), i === 2 ? 'New column' : '', ...r.slice(2)]);
    const after = await load(book);
    expect(after.missing).toEqual([]);
    expect(after.columns.expenses_total).toEqual(before.columns.expenses_total);
    expect(after.found.expenses_total).not.toEqual(before.found.expenses_total);
  });
  it('explains a missing column', async () => {
    const book = sampleSheet();
    book.Plan[2] = book.Plan[2].map((h) => (h === 'Fuel' ? 'Petrol' : h));
    const data = await load(book);
    expect(data.missing[0]).toMatchObject({ key: 'fuel' });
    expect(data.missing[0].reason).toContain('Fuel');
  });
});

describe('ledger', () => {
  it('finds month rows, year rows and the last actual month', async () => {
    const l = buildLedger(await load());
    expect(l.months).toHaveLength(60);
    expect(l.years.map((y) => y.year)).toEqual([2023, 2024, 2025, 2026, 2027]);
    expect(l.lastActual).toEqual({ year: 2026, month: 9 });
  });
  it('year rows equal the sum of their months', async () => {
    const l = buildLedger(await load());
    const rows = l.months.filter((m) => m.year === 2025).map((m) => m.row);
    const sum = sumGetter(l, rows)('expenses_total');
    expect(Math.abs(sum - l.num('expenses_total', l.yearRow(2025)!.row))).toBeLessThan(12);
  });
});

describe('money flow', () => {
  const inOut = (f: ReturnType<typeof buildFlow>) => {
    const into = f.links.filter((l) => l.to === 'hub').reduce((s, l) => s + l.value, 0);
    const out = f.links.filter((l) => l.from === 'hub').reduce((s, l) => s + l.value, 0);
    return { into, out };
  };

  it('balances for every sample year', async () => {
    const l = buildLedger(await load());
    for (const y of l.years) {
      const f = buildFlow(l.data.config, (k) => l.num(k, y.row), { details: true });
      const { into, out } = inOut(f);
      expect(Math.abs(into - out)).toBeLessThan(0.01);
      const spend = f.nodes.find((n) => n.id === 'use:spending')!;
      const cats = f.nodes.filter((n) => n.col === 3).reduce((s, n) => s + n.value, 0);
      expect(Math.abs(cats - spend.value)).toBeLessThan(0.01);
      // Breakdown never exceeds its category.
      for (const c of f.nodes.filter((n) => n.col === 3)) {
        const parts = f.nodes.filter((n) => n.col === 4 && n.category === c.category).reduce((s, n) => s + n.value, 0);
        expect(parts).toBeLessThanOrEqual(c.value + 0.01);
      }
    }
  });

  it('moves negatives to the other side and still balances', () => {
    const cfg = parseConfig([
      ['Type', 'Key', 'Label', 'Formula', 'Value', 'Group'],
      ['source', 'pay', 'Pay', 'pay', '', ''],
      ['source', 'side', 'Side job', 'side', '', ''],
      ['category', 'a', 'A', 'a', '', 'need'],
      ['category', 'b', 'B', 'b', '', 'want'],
      ['category', 'one', 'One-offs', 'one', 'capped', 'want'],
    ]);
    const v: Record<string, number> = {
      pay: 5000, side: -200, income_total: 4900, a: 3000, b: -150, one: 9000,
      expenses_total: 4000, invest_net: -500, invest_total: -300,
    };
    const f = buildFlow(cfg, (k) => v[k] ?? 0);
    const { into, out } = inOut(f);
    expect(into).toBeCloseTo(out, 6);
    const ids = f.nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining(['src:_sold', 'src:_refunds', 'use:adjust', 'use:principal', 'use:leftover']));
    // One-offs are capped at what is left of total spending: 4000 - (3000 - 150) = 1150.
    expect(f.nodes.find((n) => n.id === 'cat:one')!.value).toBeCloseTo(1150);
  });
});

describe('home', () => {
  it('summarises the last actual month', async () => {
    const h = homeSummary(buildLedger(await load()));
    expect(h.asOf).toEqual({ year: 2026, month: 9 });
    expect(h.spentLastMonth.value).toBeGreaterThan(0);
    expect(h.spentLastMonth.was).not.toBeNull();
    expect(h.investments!.total).toBeGreaterThan(h.investments!.locked);
    expect(h.mortgage!.balance).toBeGreaterThan(0);
    expect(h.changes.map((c) => c.id)).toEqual(expect.arrayContaining(['spending', 'income', 'investments', 'mortgage']));
    expect(h.takeaway).toContain('September');
    expect(h.health[0].level).toBe('ok');
  });
  it('flags error cells', async () => {
    const book = sampleSheet();
    book.Plan[10][book.Plan[2].indexOf('Total Expenses')] = '#REF!';
    const h = homeSummary(buildLedger(await load(book)));
    expect(h.health.some((i) => i.level === 'warn' && i.text.includes('#') === false && i.text.includes('error cell'))).toBe(true);
  });
});

describe('sheet health scope', () => {
  it('ignores error cells outside month and year rows', async () => {
    const book = sampleSheet();
    const col = book.Plan[2].indexOf('Total Expenses');
    book.Plan[0][col] = '#DIV/0!';
    const helper = new Array(book.Plan[2].length).fill('');
    helper[col] = '#DIV/0!';
    book.Plan.push(['Index'], helper);
    const h = homeSummary(buildLedger(await load(book)));
    expect(h.health.filter((i) => i.level !== 'ok').map((i) => i.text)).toEqual([]);
  });
});

describe('sankey layout', () => {
  it('stacks ribbons without overflowing a node', () => {
    const nodes = [
      { id: 'a', value: 60, col: 0 }, { id: 'b', value: 40, col: 0 },
      { id: 'h', value: 100, col: 1 },
      { id: 'x', value: 70, col: 2 }, { id: 'y', value: 30, col: 2 },
    ];
    const links = [
      { from: 'a', to: 'h', value: 60 }, { from: 'b', to: 'h', value: 40 },
      { from: 'h', to: 'x', value: 70 }, { from: 'h', to: 'y', value: 30 },
    ];
    const l = layoutSankey(nodes, links, { width: 300, height: 200 });
    const h = l.nodes.find((n) => n.node.id === 'h')!;
    const into = l.links.filter((x) => x.link.to === 'h').reduce((s, x) => s + x.width, 0);
    expect(into).toBeCloseTo(h.h, 6);
    expect(Math.max(...l.nodes.map((n) => n.y + n.h))).toBeLessThanOrEqual(200);
  });
});

describe('host sheet', async () => {
  const { withHostSheet } = await import('../settings');
  const base = { source: 'sample' as const, spreadsheetId: '', scenarios: [] };
  const fake = 'a'.repeat(30);
  it('opens the host sheet on a new device', () => {
    expect(withHostSheet(base, fake)).toMatchObject({ source: 'google', spreadsheetId: fake });
  });
  it('keeps a sheet the device was given, and does nothing without a host sheet', () => {
    const own = { ...base, source: 'google' as const, spreadsheetId: 'b'.repeat(30) };
    expect(withHostSheet(own, fake)).toBe(own);
    expect(withHostSheet({ ...base, source: 'tool' }, fake)).toMatchObject({ source: 'tool', spreadsheetId: fake });
    expect(withHostSheet(base, '')).toBe(base);
  });
});

describe('Google client ID', async () => {
  const { cleanClientId } = await import('../google/auth');
  it('drops pasted spaces and quotes', () => {
    expect(cleanClientId(' "123-abc.apps.googleusercontent.com"\n')).toBe('123-abc.apps.googleusercontent.com');
  });
});
