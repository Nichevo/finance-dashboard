/**
 * Conscious spending plan, laid out like the usual template: net worth,
 * income, then four sections (fixed costs, investments, savings goals,
 * guilt-free spending), each a few simple lines and a total, with the share of
 * take-home pay against a guide range and a what-if amount per line.
 *
 * Pure functions of the ledger (plan tab month rows) and the AppConfig:
 * - Income is the `source` rows (take-home); gross is the optional
 *   `csp_gross` field.
 * - Lines are `csp` rows (Group = section, Parent = need/want pool,
 *   Formula over fields). Without any, each needs/wants bucket is a line.
 * - Spending not on a line still counts: needs left over become
 *   "Miscellaneous" in fixed costs, and wants left over (plus any gap to the
 *   plan tab's total spending) become guilt-free spending.
 * - Whatever income is left after every line is a savings goal ("Left over").
 */
import type { AppConfig, CspLineDef } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { fromMonthIndex, monthIndex, monthRows, sumGetter } from '../data/ledger';
import { evalFormula, parseFormula } from './formula';
import { FLOW_KEYS } from './flow';
import { balanceAt } from './home';

export type CspSection = 'fixed' | 'invest' | 'savings' | 'guiltfree';

export const CSP_SECTIONS: { key: CspSection; label: string; lo: number; hi: number; guide: string }[] = [
  { key: 'fixed', label: 'Fixed costs', lo: 0.5, hi: 0.6, guide: '50–60%' },
  { key: 'invest', label: 'Investments', lo: 0.1, hi: Infinity, guide: '10%' },
  { key: 'savings', label: 'Savings goals', lo: 0.05, hi: 0.1, guide: '5–10%' },
  { key: 'guiltfree', label: 'Guilt-free spending', lo: 0.2, hi: 0.35, guide: '20–35%' },
];

const SECTION_WORDS: Record<string, CspSection> = {
  fixed: 'fixed', fixedcosts: 'fixed', need: 'fixed', needs: 'fixed',
  invest: 'invest', investment: 'invest', investments: 'invest',
  savings: 'savings', saving: 'savings', savingsgoals: 'savings', goals: 'savings',
  guiltfree: 'guiltfree', guiltfreespending: 'guiltfree', want: 'guiltfree', wants: 'guiltfree', fun: 'guiltfree',
};

export interface CspPart {
  label: string;
  amount: number;
}

export interface CspLine {
  /** "inc:<source>", "line:<key>", "misc", "other", "left". */
  id: string;
  label: string;
  section: CspSection | 'income';
  amount: number;
  /** The categories behind the line. */
  parts: CspPart[];
  /** Worked out from the other lines, so it can't take a what-if. */
  derived?: boolean;
}

export type CspYearKind = 'calendar' | 'tax';

export interface CspPeriod {
  year: number;
  kind: CspYearKind;
  /** Include forecast months after the last actual month. */
  forecast: boolean;
}

/** Month indexes (inclusive) for the period, cut at the last actual month unless forecasts are included. */
export function periodMonths(ledger: Ledger, p: CspPeriod): { from: number; to: number } {
  const from = p.kind === 'calendar' ? monthIndex(p.year, 1) : monthIndex(p.year - 1, 4);
  let to = p.kind === 'calendar' ? monthIndex(p.year, 12) : monthIndex(p.year, 3);
  const last = ledger.lastActual;
  if (!p.forecast && last) to = Math.min(to, monthIndex(last.year, last.month));
  return { from, to };
}

/** Years that have month rows, newest first. */
export function cspYears(ledger: Ledger): number[] {
  return [...new Set(ledger.months.map((m) => m.year))].sort((a, b) => b - a);
}

/** The csp rows, or one line per needs/wants bucket when there are none. */
export function cspDefs(cfg: AppConfig): CspLineDef[] {
  const rows = cfg.csp.filter((d) => SECTION_WORDS[d.group]);
  if (rows.length) return rows.map((d) => ({ ...d, group: SECTION_WORDS[d.group] }));
  const out: CspLineDef[] = cfg.buckets.map((b) => {
    const need = (b.group || b.key).toLowerCase().startsWith('n');
    return { key: b.key, label: b.label, group: need ? 'fixed' : 'guiltfree', pool: need ? 'need' : 'want', formula: b.formula };
  });
  if (cfg.fields[FLOW_KEYS.investNet]) out.push({ key: 'invest', label: 'Investing', group: 'invest', pool: '', formula: FLOW_KEYS.investNet });
  if (cfg.fields.principal) out.push({ key: 'principal', label: 'Paying off the house', group: 'savings', pool: '', formula: 'principal' });
  return out;
}

const labelOf = (cfg: AppConfig, key: string) =>
  cfg.fields[key]?.label ?? cfg.categories.find((c) => c.key === key)?.label ?? cfg.buckets.find((b) => b.key === key)?.label ?? key;

export interface CspData {
  months: number;
  gross: number | null;
  lines: CspLine[];
}

/** Every line for a period, as totals over its months. */
export function cspData(ledger: Ledger, p: CspPeriod): CspData {
  const cfg = ledger.data.config;
  const { from, to } = periodMonths(ledger, p);
  const rows = to >= from ? monthRows(ledger, from, to) : [];
  const get = sumGetter(ledger, rows);
  const ev = (f: string) => evalFormula(f, get);
  const partsOf = (formula: string): CspPart[] =>
    parseFormula(formula).filter((t) => t.key).map((t) => ({ label: (t.sign < 0 ? 'less ' : '') + labelOf(cfg, t.key!), amount: t.sign * get(t.key!) }));

  const lines: CspLine[] = cfg.sources.map((s) => ({ id: `inc:${s.key}`, label: s.label, section: 'income', amount: ev(s.formula), parts: partsOf(s.formula) }));

  const defs = cspDefs(cfg);
  const used = new Set(defs.flatMap((d) => parseFormula(d.formula).map((t) => t.key).filter(Boolean) as string[]));
  // A line built on a category's total (e.g. shelter for housing) covers that category's detail columns in its pool.
  const covered = new Set<string>();
  for (const d of defs) {
    const keys = parseFormula(d.formula).map((t) => t.key).filter(Boolean) as string[];
    for (const c of cfg.categories) {
      if (parseFormula(c.formula).some((t) => t.key && keys.includes(t.key))) covered.add(`${c.key}|${d.pool}`);
    }
  }
  const poolOf = (code: string) => (code.startsWith('n') ? 'need' : 'want');
  const isUsed = (f: { key: string; parent: string; group: string }) => used.has(f.key) || covered.has(`${f.parent}|${poolOf(f.group.toLowerCase())}`);
  let needs = 0, wants = 0;
  const needCodes: string[] = [], wantCodes: string[] = [];
  for (const b of cfg.buckets) {
    const code = (b.group || b.key).toLowerCase();
    const v = ev(b.formula);
    if (code.startsWith('n')) { needs += v; needCodes.push(code); } else { wants += v; wantCodes.push(code); }
  }
  const total = ledger.has(FLOW_KEYS.expenses) ? get(FLOW_KEYS.expenses) : needs + wants;
  let needLines = 0, wantLines = 0;
  for (const d of defs) {
    const v = ev(d.formula);
    if (d.pool === 'need') needLines += v;
    if (d.pool === 'want') wantLines += v;
    lines.push({ id: `line:${d.key}`, label: d.label, section: d.group as CspSection, amount: v, parts: partsOf(d.formula) });
  }
  // Categories not on any line, from the detail columns of each pool.
  const leftovers = (codes: string[], amount: number): CspPart[] => {
    const parts = Object.values(cfg.fields)
      .filter((f) => codes.includes(f.group.toLowerCase()) && !isUsed(f))
      .map((f) => ({ label: f.label, amount: get(f.key) }))
      .filter((x) => Math.abs(x.amount) >= 0.5);
    const rest = amount - parts.reduce((s, x) => s + x.amount, 0);
    if (Math.abs(rest) >= 0.5) parts.push({ label: 'Other', amount: rest });
    return parts.sort((a, b) => b.amount - a.amount);
  };
  const misc = needs - needLines;
  if (defs.some((d) => d.pool === 'need') && Math.abs(misc) >= 0.5) {
    lines.push({ id: 'misc', label: 'Miscellaneous', section: 'fixed', amount: misc, parts: leftovers(needCodes, misc) });
  }
  const other = wants - wantLines + (total - needs - wants);
  if (Math.abs(other) >= 0.5) {
    const label = defs.some((d) => d.group === 'guiltfree') ? 'Everything else' : 'Guilt-free spending';
    lines.push({ id: 'other', label, section: 'guiltfree', amount: other, parts: leftovers(wantCodes, other) });
  }
  const g = cfg.settings.csp_gross;
  return { months: rows.length, gross: g && ledger.has(g) ? get(g) : null, lines };
}

export interface CspTotal {
  key: CspSection;
  label: string;
  guide: string;
  amount: number;
  share: number;
  status: 'below' | 'in' | 'above';
  lines: CspLine[];
}

export interface CspSummary {
  income: number;
  incomeLines: CspLine[];
  sections: CspTotal[];
  leftOver: number;
}

/** Totals per section; `whatIf` replaces a line's amount, keyed by line id. Left over goes to savings goals. */
export function cspSummary(lines: CspLine[], whatIf: Record<string, number> = {}): CspSummary {
  const amt = (l: CspLine) => (!l.derived && Number.isFinite(whatIf[l.id]) ? whatIf[l.id] : l.amount);
  const incomeLines = lines.filter((l) => l.section === 'income').map((l) => ({ ...l, amount: amt(l) }));
  const income = incomeLines.reduce((s, l) => s + l.amount, 0);
  const out = lines.filter((l) => l.section !== 'income').map((l) => ({ ...l, amount: amt(l) }));
  const leftOver = income - out.reduce((s, l) => s + l.amount, 0);
  const sections = CSP_SECTIONS.map((sec) => {
    const mine = out.filter((l) => l.section === sec.key);
    if (sec.key === 'savings') mine.push({ id: 'left', label: 'Left over', section: 'savings', amount: leftOver, parts: [], derived: true });
    const amount = mine.reduce((s, l) => s + l.amount, 0);
    const share = income ? amount / income : 0;
    const status: CspTotal['status'] = share < sec.lo - 1e-9 ? 'below' : share > sec.hi + 1e-9 ? 'above' : 'in';
    return { key: sec.key, label: sec.label, guide: sec.guide, amount, share, status, lines: mine };
  });
  return { income, incomeLines, sections, leftOver };
}

export interface CspNetWorth {
  asOf: { year: number; month: number };
  investments: number;
  debt: number;
  total: number;
}

/** Balances at the end of the period (investments and debt from the balance fields). */
export function cspNetWorth(ledger: Ledger, p: CspPeriod): CspNetWorth | null {
  const { from, to } = periodMonths(ledger, p);
  for (let i = to; i >= from; i--) {
    const ym = fromMonthIndex(i);
    const b = balanceAt(ledger, ym);
    if (b && (b.total || b.debt)) return { asOf: ym, investments: b.total, debt: b.debt, total: b.total - b.debt };
  }
  return null;
}
