import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config/appConfig';
import { buildLedger, monthIndex, monthRows, sumGetter } from '../data/ledger';
import { loadSheet } from '../data/load';
import { gridSource } from '../data/source';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import type { CspLine } from './conscious';
import { cspData, cspDefs, cspNetWorth, cspSummary, cspYears, periodMonths } from './conscious';

const today = new Date('2026-10-05T00:00:00Z');
const load = async (extra: string[][] = [], drop = false) => {
  const sheet = sampleSheet();
  sheet.AppConfig = [...sheet.AppConfig.filter((r) => !(drop && r[0] === 'csp')), ...extra];
  return buildLedger(await loadSheet(gridSource(sheet), () => today, () => gridSource(sampleHoldings())));
};
const P = { year: 2024, kind: 'calendar' as const, forecast: false };
const getter = async (l: Awaited<ReturnType<typeof load>>) => sumGetter(l, monthRows(l, monthIndex(2024, 1), monthIndex(2024, 12)));

describe('conscious spending plan', () => {
  it('covers calendar and tax years, cut at the last actual month', async () => {
    const l = await load();
    expect(periodMonths(l, P)).toEqual({ from: monthIndex(2024, 1), to: monthIndex(2024, 12) });
    expect(periodMonths(l, { year: 2025, kind: 'tax', forecast: false })).toEqual({ from: monthIndex(2024, 4), to: monthIndex(2025, 3) });
    const last = l.lastActual!;
    expect(periodMonths(l, { year: last.year, kind: 'calendar', forecast: false }).to).toBe(monthIndex(last.year, last.month));
    expect(periodMonths(l, { year: last.year, kind: 'calendar', forecast: true }).to).toBe(monthIndex(last.year, 12));
    expect(cspYears(l)[0]).toBeGreaterThanOrEqual(last.year);
  });

  it('reads csp rows from the settings tab', () => {
    const cfg = parseConfig([...sampleSheet().AppConfig, ['csp', 'rent2', 'Rent / Mortgage', '', '', '', 'need', 'Fixed costs', 'housing - principal', '', '']]);
    expect(cfg.csp.find((d) => d.key === 'rent2')).toEqual({ key: 'rent2', label: 'Rent / Mortgage', group: 'fixedcosts', pool: 'need', formula: 'housing - principal' });
    expect(cspDefs(cfg).find((d) => d.key === 'rent2')!.group).toBe('fixed');
  });

  it('with no csp rows, makes a line per needs/wants bucket that adds up to total spending', async () => {
    const l = await load([], true);
    const get = await getter(l);
    const { lines, months } = cspData(l, P);
    expect(months).toBe(12);
    const spend = lines.filter((x) => x.id.startsWith('line:') && !['line:invest', 'line:principal'].includes(x.id) || x.id === 'misc' || x.id === 'other');
    expect(spend.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(get('expenses_total'), 6);
    expect(lines.find((x) => x.id === 'line:nc')!.section).toBe('fixed');
    expect(lines.find((x) => x.id === 'line:wc')!.section).toBe('guiltfree');
    expect(lines.find((x) => x.id === 'line:invest')!.amount).toBeCloseTo(get('invest_net'), 6);
    const income = lines.filter((x) => x.section === 'income').reduce((s, x) => s + x.amount, 0);
    expect(income).toBeCloseTo(get('salary') + get('bonus') + get('rent_in') - get('rent_tax'), 6);
  });

  it('with csp rows, puts what is not on a line into Miscellaneous and guilt-free spending', async () => {
    const l = await load([
      ['csp', 'groceries', 'Groceries', '', '', '', 'need', 'fixed', 'groceries', '', ''],
      ['csp', 'travel', 'Vacations', '', '', '', 'want', 'savings', 'travel', '', ''],
      ['csp', 'invest', 'Investing', '', '', '', '', 'invest', 'invest_net', '', ''],
    ], true);
    const get = await getter(l);
    const { lines } = cspData(l, P);
    const by = Object.fromEntries(lines.map((x) => [x.id, x]));
    expect(by['line:groceries'].amount).toBeCloseTo(get('groceries'), 6);
    expect(by['line:travel'].section).toBe('savings');
    const spend = by['line:groceries'].amount + by['line:travel'].amount + by.misc.amount + by.other.amount;
    expect(spend).toBeCloseTo(get('expenses_total'), 6);
    expect(by.misc.parts.map((p) => p.label)).not.toContain('Groceries');
    expect(by.misc.parts.reduce((s, p) => s + p.amount, 0)).toBeCloseTo(by.misc.amount, 6);
    expect(by.other.parts.map((p) => p.label)).not.toContain('Travel');
    expect(by.other.label).toBe('Guilt-free spending');
  });

  it('leaves out of Miscellaneous the detail columns of a category a line already covers', async () => {
    const l = await load([
      ['csp', 'food', 'Groceries', '', '', '', 'need', 'fixed', 'food', '', ''],
    ], true);
    const { lines } = cspData(l, P);
    const misc = lines.find((x) => x.id === 'misc')!;
    expect(misc.parts.map((p) => p.label)).not.toContain('Groceries');
    const other = lines.find((x) => x.id === 'other')!;
    expect(other.parts.map((p) => p.label)).toContain('Lunches');
  });

  it('totals each section, puts what is left over in savings, and applies what-ifs', () => {
    const line = (id: string, section: CspLine['section'], amount: number): CspLine => ({ id, label: id, section, amount, parts: [] });
    const lines = [line('inc:pay', 'income', 1000), line('line:rent', 'fixed', 550), line('line:inv', 'invest', 100), line('other', 'guiltfree', 300)];
    const s = cspSummary(lines);
    const g = Object.fromEntries(s.sections.map((x) => [x.key, x]));
    expect(s.income).toBe(1000);
    expect(s.leftOver).toBe(50);
    expect(g.fixed.share).toBeCloseTo(0.55);
    expect(g.fixed.status).toBe('in');
    expect(g.invest.status).toBe('in');
    expect(g.savings.amount).toBe(50);
    expect(g.savings.lines.at(-1)).toMatchObject({ id: 'left', derived: true });
    expect(g.guiltfree.status).toBe('in');

    const w = cspSummary(lines, { other: 150, 'inc:pay': 1200, left: 999 });
    const h = Object.fromEntries(w.sections.map((x) => [x.key, x]));
    expect(w.income).toBe(1200);
    expect(h.guiltfree.amount).toBe(150);
    expect(w.leftOver).toBe(1200 - 550 - 100 - 150);
    expect(h.savings.amount).toBe(w.leftOver);
  });

  it('gives net worth at the end of the period', async () => {
    const l = await load();
    const n = cspNetWorth(l, P)!;
    expect(n.asOf).toEqual({ year: 2024, month: 12 });
    expect(n.total).toBeCloseTo(n.investments - n.debt, 6);
  });
});
