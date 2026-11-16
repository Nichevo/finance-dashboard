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
import type { Ledger } from '../data/ledger';
import { toNumber } from '../data/types';
import { parseDay } from './extras';

type Grid = string[][];

const AMOUNT = /^[-−(]?\s*[$€£]?\s*[-−]?[\d,]*\.?\d+\)?$/;

/** IRD's income tax assessment lines, in its order. */
export type Section = 'employment' | 'interest' | 'dividends' | 'overseas' | 'rental' | 'other' | 'pie' | 'donations';

export const SECTIONS: { key: Section; label: string }[] = [
  { key: 'employment', label: 'Employment income' },
  { key: 'interest', label: 'Interest' },
  { key: 'dividends', label: 'Dividends' },
  { key: 'overseas', label: 'Overseas income' },
  { key: 'rental', label: 'Rental income' },
  { key: 'other', label: 'Other income' },
  { key: 'pie', label: 'PIE income' },
  { key: 'donations', label: 'Donations' },
];

/** Which assessment line a type name belongs to ("Salary", "Interest", "PIE", "Rents"…). */
export function sectionOf(text: string): Section {
  const t = text.toLowerCase();
  if (/pie\b|portfolio/.test(t)) return 'pie';
  if (/employ|salary|wage|paye|pay\b/.test(t)) return 'employment';
  if (/interest/.test(t)) return 'interest';
  if (/divid/.test(t)) return 'dividends';
  if (/overseas|foreign|fif\b/.test(t)) return 'overseas';
  if (/rent/.test(t)) return 'rental';
  if (/donat|charit|receipt/.test(t)) return 'donations';
  return 'other';
}

export interface TaxGroup {
  label: string;
  /** Header refs for each figure; "A|B" takes the first filled, "Header#2" the second column of that name. */
  gross: string;
  deducted: string;
  credits: string;
  expenses: string;
}

export interface TaxItem {
  /** Tax year, named by the year it ends (2026 = April 2025 to March 2026). */
  year: number;
  name: string;
  kind: string;
  /** Day received as a UTC time, or NaN. */
  date: number;
  section: Section;
  /** Gross income (for donations, the amount given). */
  gross: number;
  /** Tax taken off before it was paid: PAYE, RWT, tax paid inside a PIE. */
  deducted: number;
  /** Credits for tax paid elsewhere: imputation credits, overseas tax paid. */
  credits: number;
  /** Costs claimed against it (rental expenses). */
  expenses: number;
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

/**
 * Two layouts are read. The IRD-style one has a column naming the income type
 * (tax_columns type=…) and one column each for gross, deducted, credits and
 * expenses. The older wide layout has many amount columns; tax_groups says
 * which ones make up each type.
 */
const DEFAULT_COLUMNS: Record<string, string> = {
  year: 'Tax Year', date: 'Date', kind: 'Kind', name: 'Name', document: 'Document',
  type: 'Income type', payer: 'Payer', gross: 'Gross income', deducted: 'Tax deducted', credits: 'Tax credits', expenses: 'Expenses',
};
const DEFAULT_GROUPS = 'PIE=PIE income/PIE tax, Interest=Gross Interest/Interest RWT, Dividends=Gross dividends/Dividend RWT/Imputation credits, Overseas=Overseas income//Overseas tax paid, Rents=Rents///Rental expenses, Donations=Donation, Other=Net Taxable';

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

/** Types for the wide layout: "Label=gross/deducted/credits/expenses, …". */
export function taxGroups(cfg: AppConfig): TaxGroup[] {
  return (cfg.settings.tax_groups || DEFAULT_GROUPS).split(',').map((g) => {
    const i = g.indexOf('=');
    if (i < 0) return null;
    const [gross, deducted = '', credits = '', expenses = ''] = g.slice(i + 1).split('/').map((x) => x.trim());
    return { label: g.slice(0, i).trim(), gross, deducted, credits, expenses };
  }).filter((g): g is TaxGroup => !!g && !!g.label && !!g.gross);
}

/** Reads the tax tab: the first row of the range is the header row. */
export function readTax(grid: Grid | undefined, cfg: AppConfig): TaxYear[] {
  if (!grid?.length) return [];
  const head = grid[0].map((h) => h ?? '');
  const map = { ...DEFAULT_COLUMNS, ...Object.fromEntries(pairs(cfg.settings.tax_columns ?? '').map(([k, v]) => [k.toLowerCase(), v])) };
  const c = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, findColumn(head, v)]));
  const get = (r: string[], k: string) => (c[k] >= 0 ? (r[c[k]] ?? '').trim() : '');
  const cols = (refs: string) => refs.split('|').map((x) => findColumn(head, x.trim())).filter((i) => i >= 0);
  const irdStyle = c.type >= 0;
  const groups = taxGroups(cfg).map((g) => ({ ...g, g: cols(g.gross), d: cols(g.deducted), c: cols(g.credits), e: cols(g.expenses) }));
  const summaryName = (cfg.settings.tax_summary_name || 'Summary').toLowerCase();
  const summaryCols = pairs(cfg.settings.tax_summary ?? '').map(([label, h]) => ({ label, i: findColumn(head, h) })).filter((x) => x.i >= 0);
  // Every column that isn't one of the descriptive ones counts as an amount.
  const textCols = new Set(['year', 'date', 'kind', 'name', 'document', 'type', 'payer'].map((k) => c[k]).filter((i) => i >= 0));
  const yearStart = c.year;
  const num = (r: string[], i: number) => (i >= 0 ? toNumber(r[i] ?? '') : NaN);
  /** The first of several columns with a non-zero figure, or 0. */
  const firstOf = (r: string[], is: number[]) => {
    for (const i of is) {
      const v = num(r, i);
      if (Number.isFinite(v) && v !== 0) return v;
    }
    return 0;
  };

  const years = new Map<number, TaxYear>();
  for (const r of grid.slice(1)) {
    const year = Number(get(r, 'year'));
    const name = get(r, 'payer') || get(r, 'name');
    if (!Number.isInteger(year) || year < 1990 || !name) continue;
    const y = years.get(year) ?? { year, items: [], summary: null };
    years.set(year, y);
    if (name.toLowerCase() === summaryName) {
      y.summary = summaryCols.map((s) => ({ label: s.label, value: num(r, s.i) })).filter((s) => Number.isFinite(s.value));
      continue;
    }
    const kind = get(r, 'kind') || (irdStyle ? get(r, 'type') : '');
    // IRD-style: a "Filed result" row holds IRD's own refund (−) or tax to pay.
    if (irdStyle && /filed|result|assessment/i.test(get(r, 'type'))) {
      const v = firstOf(r, c.gross >= 0 ? [c.gross] : []);
      if (v) y.summary = [...(y.summary ?? []), { label: 'Filed result (to pay, refund −)', value: v }];
      continue;
    }
    // A figure is a plain amount ("$1,234.50", "-12", "(5)"); dates and notes don't count.
    const filled = r.some((v, i) => i > yearStart && !textCols.has(i) && AMOUNT.test((v ?? '').trim()) && toNumber(v ?? '') !== 0);
    let section: Section, gross: number, deducted: number, credits: number, expenses: number;
    if (irdStyle) {
      section = sectionOf(get(r, 'type'));
      [gross, deducted, credits, expenses] = ['gross', 'deducted', 'credits', 'expenses'].map((k) => firstOf(r, c[k] >= 0 ? [c[k]] : []));
    } else {
      // The type named by the kind (e.g. PIE) wins; otherwise the first type with an amount.
      const g = groups.find((x) => x.label.toLowerCase() === kind.toLowerCase()) ?? groups.find((x) => firstOf(r, x.g) !== 0);
      section = sectionOf(g?.label ?? 'Other');
      [gross, deducted, credits, expenses] = g ? [firstOf(r, g.g), firstOf(r, g.d), firstOf(r, g.c), firstOf(r, g.e)] : [0, 0, 0, 0];
    }
    y.items.push({ year, name, kind, date: parseDay(get(r, 'date')), section, gross, deducted, credits, expenses, filled, document: !!get(r, 'document') });
  }
  return [...years.values()].sort((a, b) => a.year - b.year);
}

/** The tax year a day falls in, named by the year it ends. */
export const taxYearOf = (d: Date) => (d.getMonth() >= 3 ? d.getFullYear() + 1 : d.getFullYear());

export interface ToCollect {
  name: string;
  kind: string;
  section: Section;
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
    const e = expected.get(key(i)) ?? { name: i.name, kind: i.kind, section: i.section, expected: 0, have: 0, started: false, months: [] };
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

// ---------------------------------------------------------------------------
// The year laid out like IRD's income tax assessment

export type Brackets = [number, number][];

/** "15600:10.5%, 53500:17.5%, …, :39%" -> [[15600, 0.105], …, [Infinity, 0.39]]. */
export function parseBrackets(text: string): Brackets | null {
  const out: Brackets = [];
  for (const part of text.split(',')) {
    const [lim, rate] = part.split(':').map((x) => x.trim());
    const r = toNumber(rate ?? '');
    if (!Number.isFinite(r)) return null;
    out.push([lim ? toNumber(lim) : Infinity, r > 1 ? r / 100 : r]);
  }
  return out.length && out.every(([l]) => !Number.isNaN(l)) ? out : null;
}

/** Income tax rates by tax year, used when the Reference tab has no tax_brackets_YYYY row. */
export function defaultBrackets(year: number): Brackets | null {
  if (year >= 2026) return [[15600, 0.105], [53500, 0.175], [78100, 0.3], [180000, 0.33], [Infinity, 0.39]];
  // 2024–25: the composite rates for the year the thresholds changed (31 July 2024).
  if (year === 2025) return [[14000, 0.105], [15600, 0.1282], [48000, 0.175], [53500, 0.2164], [70000, 0.3], [78100, 0.3194], [180000, 0.33], [Infinity, 0.39]];
  if (year >= 2022 && year <= 2024) return [[14000, 0.105], [48000, 0.175], [70000, 0.3], [180000, 0.33], [Infinity, 0.39]];
  if (year >= 2011 && year <= 2021) return [[14000, 0.105], [48000, 0.175], [70000, 0.3], [Infinity, 0.33]];
  return null;
}

export function taxOn(income: number, b: Brackets): number {
  let tax = 0, from = 0;
  for (const [limit, rate] of b) {
    if (income <= from) break;
    tax += (Math.min(income, limit) - from) * rate;
    from = limit;
  }
  return tax;
}

export interface AssessLine {
  key: string;
  label: string;
  value: number;
  /** The items behind it (empty for worked-out lines). */
  items: TaxItem[];
  section?: Section;
  note?: string;
}

export interface Assessment {
  year: number;
  income: AssessLine[];
  totalIncome: number;
  /** Tax on the total, from the rates (or the summary row when rates aren't known). */
  tax: number | null;
  taxFrom: 'rates' | 'summary' | null;
  credits: AssessLine[];
  totalCredits: number;
  /** Tax − credits: positive to pay, negative a refund. Null when the tax isn't known. */
  result: number | null;
  /** PIE income is taxed inside the fund and isn't in the total. */
  pie: AssessLine | null;
  donations: { given: number; credit: number; items: TaxItem[] } | null;
  /** The summary row's own result, if one is mapped (a tax_summary label with "due", "pay" or "refund"). */
  filed: number | null;
}

/** Employment income from elsewhere (the plan tab's pay), used when the tab has no employment rows. */
export interface Employment { gross: number; paye: number | null; note?: string }

export function assess(ty: TaxYear, brackets: Brackets | null, employment?: Employment | null): Assessment {
  const by = (s: Section) => ty.items.filter((i) => i.section === s && i.filled);
  const sum = (xs: TaxItem[], f: (i: TaxItem) => number) => xs.reduce((s, i) => s + f(i), 0);
  const income: AssessLine[] = [];
  for (const { key, label } of SECTIONS) {
    if (key === 'pie' || key === 'donations') continue;
    const items = by(key);
    let value = key === 'rental' ? sum(items, (i) => i.gross - i.expenses) : sum(items, (i) => i.gross);
    let note: string | undefined;
    if (key === 'employment' && !value && employment && employment.gross) {
      value = employment.gross;
      note = employment.note;
    }
    if (value || items.length) income.push({ key, label: key === 'rental' ? 'Rental income (after expenses)' : label, value, items, section: key, note });
  }
  const totalIncome = income.reduce((s, l) => s + l.value, 0);
  const summaryTax = ty.summary?.find((x) => /tax on/i.test(x.label))?.value;
  const tax = brackets ? taxOn(Math.max(0, totalIncome), brackets) : summaryTax ?? null;
  const taxFrom = brackets ? 'rates' : summaryTax != null ? 'summary' : null;

  const credits: AssessLine[] = [];
  const add = (key: string, label: string, items: TaxItem[], value: number, note?: string) => {
    if (value) credits.push({ key, label, value, items, note });
  };
  const emp = by('employment');
  const summaryPaye = ty.summary?.find((x) => /paye/i.test(x.label))?.value;
  const empPaye = sum(emp, (i) => i.deducted);
  add('paye', 'PAYE deducted', emp, empPaye || (employment?.paye ?? summaryPaye ?? 0), empPaye ? undefined : employment?.paye ? 'From the plan tab' : 'From the summary row');
  add('rwt_interest', 'RWT on interest', by('interest'), sum(by('interest'), (i) => i.deducted));
  add('rwt_dividends', 'RWT on dividends', by('dividends'), sum(by('dividends'), (i) => i.deducted));
  add('imputation', 'Imputation credits', by('dividends'), sum(by('dividends'), (i) => i.credits));
  add('overseas', 'Overseas tax paid', by('overseas'), sum(by('overseas'), (i) => i.credits + i.deducted), 'Credited up to the NZ tax on that income');
  add('other', 'Other tax deducted', by('other'), sum(by('other'), (i) => i.deducted + i.credits));
  const totalCredits = credits.reduce((s, l) => s + l.value, 0);

  const pieItems = by('pie');
  const pie = pieItems.length ? { key: 'pie', label: 'PIE income', value: sum(pieItems, (i) => i.gross), items: pieItems, section: 'pie' as const } : null;
  const don = by('donations');
  const given = sum(don, (i) => i.gross);
  const filed = ty.summary?.find((x) => /due|to pay|refund|filed/i.test(x.label))?.value ?? null;
  return {
    year: ty.year,
    income,
    totalIncome,
    tax,
    taxFrom,
    credits,
    totalCredits,
    result: tax == null ? null : tax - totalCredits,
    pie,
    donations: don.length ? { given, credit: given / 3, items: don } : null,
    filed,
  };
}

/**
 * Pay before tax for the tax year from the plan tab (setting tax_pay_field,
 * default gross_pay), and PAYE if a field for it is set (tax_paye_field).
 */
export function employmentFromLedger(ledger: Ledger, year: number): Employment | null {
  const cfg = ledger.data.config;
  const payKey = cfg.settings.tax_pay_field || 'gross_pay';
  if (!ledger.has(payKey)) return null;
  const payeKey = cfg.settings.tax_paye_field || '';
  let gross = 0, paye = 0, months = 0, forecast = 0;
  const last = ledger.lastActual;
  for (let k = 0; k < 12; k++) {
    const m = ((3 + k) % 12) + 1, y = m >= 4 ? year - 1 : year;
    const r = ledger.monthRow(y, m);
    if (!r) continue;
    months++;
    if (!last || y > last.year || (y === last.year && m > last.month)) forecast++;
    gross += ledger.num(payKey, r.row);
    if (payeKey && ledger.has(payeKey)) paye += Math.abs(ledger.num(payeKey, r.row));
  }
  if (!months || !gross) return null;
  const note = `Pay before tax from the plan tab, ${months} month${months === 1 ? '' : 's'}${forecast ? `, ${forecast} of them forecast` : ''}`;
  return { gross, paye: payeKey && ledger.has(payeKey) ? paye : null, note };
}
