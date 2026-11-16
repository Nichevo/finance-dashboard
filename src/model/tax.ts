/**
 * Tax: what has been recorded for each New Zealand tax year (1 April to
 * 31 March) in a tax-tracking tab, what is still to collect this year based on
 * what came in last year, and the year's summary as filed.
 *
 * The tab has one row per item (a dividend, an interest or fund statement, a
 * donation receipt, a rental summary…) with the tax year in one column, a name
 * and kind, an optional date, and amounts in named columns. One row per year
 * holds the filed summary. Pure functions of the dataset grid and settings.
 */
import type { AppConfig } from '../config/appConfig';
import { colToIndex } from '../data/a1';
import { toNumber } from '../data/types';
import { parseDay } from './extras';

type Grid = string[][];

const AMOUNT = /^[-−(]?\s*[$€£]?\s*[-−]?[\d,]*\.?\d+\)?$/;

export interface TaxGroup {
  label: string;
  /** Headers of the income column, first filled one wins ("A|B"; "Header#2" for the second of that name). */
  income: string;
  /** Headers of the tax paid or credit column, the same way, or ''. */
  tax: string;
}

export interface TaxItem {
  /** Tax year, named by the year it ends (2026 = April 2025 to March 2026). */
  year: number;
  name: string;
  kind: string;
  /** Day received as a UTC time, or NaN. */
  date: number;
  group: string;
  amount: number;
  tax: number;
  /** Any amount filled in. */
  filled: boolean;
  /** A document (statement, receipt) is linked. */
  document: boolean;
}

export interface TaxYear {
  year: number;
  items: TaxItem[];
  /** The filed summary row's figures, in the order of the tax_summary setting. */
  summary: { label: string; value: number }[] | null;
}

const DEFAULT_COLUMNS: Record<string, string> = { year: 'Tax Year', date: 'Date', kind: 'Kind', name: 'Name', document: 'Document' };
const DEFAULT_GROUPS = 'PIE=PIE income/PIE tax, Interest=Gross Interest/Interest RWT, Dividends=Gross dividends/Imputation credits, Overseas=Overseas income/Overseas tax paid, Rents=Net Rents/, Donations=Donation/, Other=Net Taxable/';

function pairs(text: string): [string, string][] {
  return text.split(';').map((p) => {
    const i = p.indexOf('=');
    return i < 0 ? ['', ''] : [p.slice(0, i).trim(), p.slice(i + 1).trim()];
  }).filter(([k, v]) => k && v) as [string, string][];
}

/** Finds a column by header text ("Header" or "Header#2" for the second of that name), or by letter (counting from the range's first column). */
export function findColumn(head: string[], ref: string): number {
  if (!ref) return -1;
  const m = ref.match(/^(.*?)(?:#(\d+))?$/)!;
  const name = m[1].trim().toLowerCase();
  let seen = 0;
  const want = Number(m[2] ?? 1);
  for (let i = 0; i < head.length; i++) if ((head[i] ?? '').trim().toLowerCase() === name && ++seen === want) return i;
  return /^[A-Z]{1,2}$/.test(ref.trim()) ? colToIndex(ref.trim()) : -1;
}

export function taxGroups(cfg: AppConfig): TaxGroup[] {
  return (cfg.settings.tax_groups || DEFAULT_GROUPS).split(',').map((g) => {
    const i = g.indexOf('=');
    if (i < 0) return null;
    const [income, tax = ''] = g.slice(i + 1).split('/').map((x) => x.trim());
    return { label: g.slice(0, i).trim(), income, tax };
  }).filter((g): g is TaxGroup => !!g && !!g.label && !!g.income);
}

/** Reads the tax tab: the first row of the range is the header row. */
export function readTax(grid: Grid | undefined, cfg: AppConfig): TaxYear[] {
  if (!grid?.length) return [];
  const head = grid[0].map((h) => h ?? '');
  const map = { ...DEFAULT_COLUMNS, ...Object.fromEntries(pairs(cfg.settings.tax_columns ?? '').map(([k, v]) => [k.toLowerCase(), v])) };
  const c = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, findColumn(head, v)]));
  const get = (r: string[], k: string) => (c[k] >= 0 ? (r[c[k]] ?? '').trim() : '');
  const cols = (refs: string) => refs.split('|').map((x) => findColumn(head, x.trim())).filter((i) => i >= 0);
  const groups = taxGroups(cfg).map((g) => ({ ...g, i: cols(g.income), t: cols(g.tax) }));
  const summaryName = (cfg.settings.tax_summary_name || 'Summary').toLowerCase();
  const summaryCols = pairs(cfg.settings.tax_summary ?? '').map(([label, h]) => ({ label, i: findColumn(head, h) })).filter((x) => x.i >= 0);
  // Every column that isn't one of the descriptive ones counts as an amount.
  const textCols = new Set(Object.values(c).filter((i) => i >= 0));
  const yearStart = c.year;
  const num = (r: string[], i: number) => (i >= 0 ? toNumber(r[i] ?? '') : NaN);
  /** The first of several columns with a non-zero figure. */
  const firstOf = (r: string[], is: number[]) => {
    for (const i of is) {
      const v = num(r, i);
      if (Number.isFinite(v) && v !== 0) return v;
    }
    return NaN;
  };

  const years = new Map<number, TaxYear>();
  for (const r of grid.slice(1)) {
    const year = Number(get(r, 'year'));
    const name = get(r, 'name');
    if (!Number.isInteger(year) || year < 1990 || !name) continue;
    const y = years.get(year) ?? { year, items: [], summary: null };
    years.set(year, y);
    if (name.toLowerCase() === summaryName) {
      y.summary = summaryCols.map((s) => ({ label: s.label, value: num(r, s.i) })).filter((s) => Number.isFinite(s.value));
      continue;
    }
    const kind = get(r, 'kind');
    // A figure is a plain amount ("$1,234.50", "-12", "(5)"); dates and notes don't count.
    const filled = r.some((v, i) => i > yearStart && !textCols.has(i) && AMOUNT.test((v ?? '').trim()) && toNumber(v ?? '') !== 0);
    // The group named by the kind (e.g. PIE) wins; otherwise the first group with an amount.
    const byKind = groups.find((g) => g.label.toLowerCase() === kind.toLowerCase());
    const g = byKind ?? groups.find((x) => Number.isFinite(firstOf(r, x.i)));
    const amount = g ? firstOf(r, g.i) : NaN;
    const tax = g ? firstOf(r, g.t) : NaN;
    y.items.push({
      year,
      name,
      kind,
      date: parseDay(get(r, 'date')),
      group: g?.label ?? 'Other',
      amount: Number.isFinite(amount) ? amount : 0,
      tax: Number.isFinite(tax) ? tax : 0,
      filled,
      document: !!get(r, 'document'),
    });
  }
  return [...years.values()].sort((a, b) => a.year - b.year);
}

/** The tax year a day falls in, named by the year it ends. */
export const taxYearOf = (d: Date) => (d.getMonth() >= 3 ? d.getFullYear() + 1 : d.getFullYear());

export interface ToCollect {
  name: string;
  kind: string;
  group: string;
  /** How many came in last year, and how many with figures this year. */
  expected: number;
  have: number;
  /** A row is there this year but its figures aren't filled in yet. */
  started: boolean;
  /** When it came last year: month numbers, empty for yearly statements. */
  months: number[];
}

export interface Checklist {
  year: number;
  items: ToCollect[];
  /** Items this year that weren't there last year. */
  extra: TaxItem[];
  done: number;
  total: number;
}

/** What came in last year against what has been recorded this year, by name. */
export function taxChecklist(years: TaxYear[], year: number): Checklist {
  const last = years.find((y) => y.year === year - 1)?.items.filter((i) => i.filled) ?? [];
  const now = years.find((y) => y.year === year)?.items ?? [];
  const key = (i: TaxItem) => `${i.name.toLowerCase()}|${i.kind.toLowerCase()}`;
  const expected = new Map<string, ToCollect>();
  for (const i of last) {
    const e = expected.get(key(i)) ?? { name: i.name, kind: i.kind, group: i.group, expected: 0, have: 0, started: false, months: [] };
    e.expected++;
    if (Number.isFinite(i.date)) e.months.push(new Date(i.date).getUTCMonth() + 1);
    expected.set(key(i), e);
  }
  const extra: TaxItem[] = [];
  for (const i of now) {
    const e = expected.get(key(i));
    if (!e) {
      extra.push(i);
      continue;
    }
    if (i.filled) e.have++;
    else e.started = true;
  }
  const items = [...expected.values()].map((e) => ({ ...e, months: [...new Set(e.months)].sort((a, b) => ((a + 8) % 12) - ((b + 8) % 12)) }));
  const done = items.filter((e) => e.have >= e.expected).length;
  // Outstanding first, then by when they usually arrive.
  // Months in tax-year order (April first); yearly statements after the dated items.
  const when = (e: ToCollect) => (e.months.length ? Math.min(...e.months.map((m) => (m + 8) % 12)) : 12);
  items.sort((a, b) => Number(a.have >= a.expected) - Number(b.have >= b.expected) || when(a) - when(b) || a.name.localeCompare(b.name));
  return { year, items, extra, done, total: items.length };
}

/** Income and tax by group for each year, from the items. */
export function groupTotals(years: TaxYear[]): { year: number; groups: Record<string, { amount: number; tax: number }> }[] {
  return years.map((y) => {
    const groups: Record<string, { amount: number; tax: number }> = {};
    for (const i of y.items) {
      const g = (groups[i.group] ??= { amount: 0, tax: 0 });
      g.amount += i.amount;
      g.tax += i.tax;
    }
    return { year: y.year, groups };
  });
}
