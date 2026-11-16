/**
 * The Home screen: headline numbers, what changed since last month, and a
 * health check of the sheet. Pure functions of the ledger.
 */
import { headerRow } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES, fromMonthIndex, monthIndex, monthRows, sumGetter } from '../data/ledger';
import { evalFormula } from './formula';
import { FLOW_KEYS, categoryValues } from './flow';

export interface YearMonth {
  year: number;
  month: number;
}

export interface Compare {
  value: number;
  was: number | null;
}

export interface Change {
  id: string;
  label: string;
  value: number;
  was: number;
  /** True when going up is good (investments), false when going up is bad (spending). */
  upIsGood: boolean;
  note?: string;
}

export interface HealthItem {
  level: 'ok' | 'warn' | 'error';
  text: string;
}

export interface HomeSummary {
  asOf: YearMonth | null;
  spentLastMonth: Compare;
  spentYearToDate: Compare;
  dayToDay: { average: number; nextYear: number | null; budget: number | null } | null;
  investedYearToDate: Compare;
  investments: { total: number; locked: number; previous: number | null } | null;
  mortgage: { balance: number; monthlyPrincipal: number } | null;
  takeaway: string;
  changes: Change[];
  oneOffs: { amount: number; note: string } | null;
  health: HealthItem[];
}

export const monthName = (ym: YearMonth) => MONTH_NAMES[ym.month - 1];
const shift = (ym: YearMonth, by: number) => fromMonthIndex(monthIndex(ym.year, ym.month) + by);
const pct = (a: number, b: number) => (b ? (a - b) / Math.abs(b) : 0);

export function balanceAt(ledger: Ledger, ym: YearMonth) {
  const r = ledger.monthRow(ym.year, ym.month);
  if (!r) return null;
  const cfg = ledger.data.config;
  let total = 0, locked = 0, debt = 0;
  let any = false;
  for (const b of cfg.balances) {
    if (!ledger.has(b.key)) continue;
    any = true;
    const v = ledger.num(b.key, r.row);
    if (b.group === 'debt') debt += v;
    else {
      total += v;
      if (b.group === 'locked') locked += v;
    }
  }
  return any ? { total, locked, debt: -debt } : null;
}

const ERROR_CELL = /^#(REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|ERROR!)/;

export function sheetHealth(ledger: Ledger): HealthItem[] {
  const { data } = ledger;
  const items: HealthItem[] = [];
  for (const p of data.config.problems) items.push({ level: 'warn', text: p });
  for (const m of data.missing) items.push({ level: 'error', text: `Can't find "${data.config.fields[m.key]?.label ?? m.key}": ${m.reason}.` });
  for (const k of Object.values(FLOW_KEYS)) {
    if (!data.config.fields[k]) items.push({ level: 'error', text: `AppConfig has no field row for "${k}".` });
  }
  if (ledger.months.length === 0) items.push({ level: 'error', text: 'No month rows found (labels like "Oct/2026").' });
  if (!ledger.lastActual) items.push({ level: 'warn', text: 'Could not tell which month is the latest actual one.' });

  // Only rows the app actually uses: month and year rows on the plan tab, and
  // the rows below the header elsewhere. Helper rows (index tables, summaries
  // above the header) often hold harmless #DIV/0! and would only add noise.
  const cfg = data.config;
  const planTab = cfg.fields[cfg.settings.month_field]?.tab;
  const planRows = new Set([...ledger.months, ...ledger.years].map((r) => r.row));
  for (const [key, cells] of Object.entries(data.columns)) {
    const tab = cfg.fields[key]?.tab;
    const used = tab === planTab ? (i: number) => planRows.has(i) : (i: number) => i >= headerRow(cfg, tab ?? '');
    const rows = cells.flatMap((c, i) => (used(i) && ERROR_CELL.test((c ?? '').trim()) ? [i + 1] : []));
    if (rows.length) {
      const where = data.found[key] ?? key;
      const label = data.config.fields[key]?.label ?? key;
      const list = rows.slice(0, 3).join(', ') + (rows.length > 3 ? ` and ${rows.length - 3} more` : '');
      items.push({ level: 'warn', text: `${label}: ${rows.length} error cell${rows.length > 1 ? 's' : ''} in ${where}, row ${list}.` });
    }
  }

  // Balances should move by roughly what was added plus growth.
  const last = ledger.lastActual;
  if (last && ledger.has('invest_growth') && ledger.has('invest_addition')) {
    const now = balanceAt(ledger, last);
    const before = balanceAt(ledger, shift(last, -1));
    const r = ledger.monthRow(last.year, last.month);
    if (now && before && r) {
      const expected = ledger.num('invest_growth', r.row) + ledger.num('invest_addition', r.row);
      const gap = now.total - before.total - expected;
      if (Math.abs(gap) > Math.max(100, Math.abs(now.total) * 0.005)) {
        items.push({
          level: 'warn',
          text: `${monthName(last)}: balances moved ${Math.round(gap).toLocaleString()} more than growth plus money added.`,
        });
      }
    }
  }

  const loaded = Object.keys(data.columns).length;
  if (!items.some((i) => i.level !== 'ok')) items.push({ level: 'ok', text: `All ${loaded} columns loaded, no error cells.` });
  else items.unshift({ level: 'ok', text: `${loaded} of ${Object.keys(data.config.fields).length} columns loaded.` });
  return items;
}

export function homeSummary(ledger: Ledger): HomeSummary {
  const cfg = ledger.data.config;
  const asOf = ledger.lastActual ?? null;
  const exp = FLOW_KEYS.expenses;
  const at = (ym: YearMonth, key: string): number | null => {
    const r = ledger.monthRow(ym.year, ym.month);
    return r ? ledger.num(key, r.row) : null;
  };
  const range = (from: YearMonth, to: YearMonth) =>
    monthRows(ledger, monthIndex(from.year, from.month), monthIndex(to.year, to.month));
  const sumOver = (rows: number[], key: string) => sumGetter(ledger, rows)(key);

  const empty: Compare = { value: 0, was: null };
  if (!asOf) {
    return {
      asOf, spentLastMonth: empty, spentYearToDate: empty, dayToDay: null, investedYearToDate: empty,
      investments: null, mortgage: null, takeaway: '', changes: [], oneOffs: null, health: sheetHealth(ledger),
    };
  }
  const lastYear = { year: asOf.year - 1, month: asOf.month };
  const prev = shift(asOf, -1);
  const ytd = range({ year: asOf.year, month: 1 }, asOf);
  const ytdBefore = range({ year: asOf.year - 1, month: 1 }, lastYear);
  const has = (rows: number[]) => (rows.length ? rows : null);

  const spentLastMonth: Compare = { value: at(asOf, exp) ?? 0, was: at(lastYear, exp) };
  const spentYearToDate: Compare = { value: sumOver(ytd, exp), was: has(ytdBefore) ? sumOver(ytdBefore, exp) : null };
  const investedYearToDate: Compare = {
    value: sumOver(ytd, FLOW_KEYS.investTotal),
    was: has(ytdBefore) ? sumOver(ytdBefore, FLOW_KEYS.investTotal) : null,
  };

  let dayToDay: HomeSummary['dayToDay'] = null;
  const d2d = cfg.settings.day_to_day;
  if (d2d) {
    const ev = (rows: number[]) => evalFormula(d2d, sumGetter(ledger, rows)) / (rows.length || 1);
    const back = range(shift(asOf, -11), asOf);
    const ahead = range(shift(asOf, 1), shift(asOf, 12));
    const budget = Number(cfg.settings.day_to_day_budget);
    dayToDay = {
      average: ev(back),
      nextYear: ahead.length ? ev(ahead) : null,
      budget: Number.isFinite(budget) && budget > 0 ? budget : null,
    };
  }

  const bal = balanceAt(ledger, asOf);
  const balPrev = balanceAt(ledger, prev);
  const investments = bal ? { total: bal.total, locked: bal.locked, previous: balPrev?.total ?? null } : null;
  const mortgage = bal && cfg.balances.some((b) => b.group === 'debt')
    ? { balance: bal.debt, monthlyPrincipal: Math.max(0, (at(asOf, FLOW_KEYS.investTotal) ?? 0) - (at(asOf, FLOW_KEYS.investNet) ?? 0)) }
    : null;

  // What changed since last month.
  const changes: Change[] = [];
  const rNow = ledger.monthRow(asOf.year, asOf.month);
  const rPrev = ledger.monthRow(prev.year, prev.month);
  if (rNow && rPrev) {
    const gNow = sumGetter(ledger, [rNow.row]);
    const gPrev = sumGetter(ledger, [rPrev.row]);
    changes.push({ id: 'spending', label: 'Spending', value: gNow(exp), was: gPrev(exp), upIsGood: false });
    const cNow = categoryValues(cfg, gNow);
    const cPrev = new Map(categoryValues(cfg, gPrev).map((c) => [c.key, c.value]));
    cNow
      .map((c) => ({ c, d: c.value - (cPrev.get(c.key) ?? 0) }))
      .filter(({ d }) => Math.abs(d) >= 50)
      .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
      .slice(0, 3)
      .forEach(({ c }) => changes.push({ id: `cat:${c.key}`, label: c.label, value: c.value, was: cPrev.get(c.key) ?? 0, upIsGood: false }));
    changes.push({ id: 'income', label: 'Income', value: gNow(FLOW_KEYS.income), was: gPrev(FLOW_KEYS.income), upIsGood: true });
    if (bal && balPrev) {
      const delta = bal.total - balPrev.total;
      const added = ledger.has('invest_addition') ? gNow('invest_addition') : gNow(FLOW_KEYS.investNet);
      const growth = ledger.has('invest_growth') ? gNow('invest_growth') : delta - added;
      changes.push({
        id: 'investments', label: 'Investments', value: bal.total, was: balPrev.total, upIsGood: true,
        note: `${fmtPlain(added)} added, ${fmtPlain(growth)} growth`,
      });
      if (mortgage) changes.push({ id: 'mortgage', label: 'Mortgage left', value: bal.debt, was: balPrev.debt, upIsGood: false });
    }
  }
  let oneOffs: HomeSummary['oneOffs'] = null;
  if (rNow && ledger.has('oneoff')) {
    const amount = ledger.num('oneoff', rNow.row);
    const note = ledger.has('oneoff_comment') ? ledger.text('oneoff_comment', rNow.row) : '';
    if (amount > 0 || note) oneOffs = { amount, note };
  }

  const parts: string[] = [];
  if (spentLastMonth.was) {
    const p = pct(spentLastMonth.value, spentLastMonth.was);
    parts.push(`${monthName(asOf)} spending was ${fmtPlain(spentLastMonth.value)}, ${Math.abs(Math.round(p * 100))}% ${p <= 0 ? 'less' : 'more'} than last ${monthName(asOf)}.`);
  } else parts.push(`${monthName(asOf)} spending was ${fmtPlain(spentLastMonth.value)}.`);
  if (oneOffs && oneOffs.amount > 0 && spentLastMonth.value > 0) {
    parts.push(`One-offs were ${Math.round((oneOffs.amount / spentLastMonth.value) * 100)}% of it.`);
  }
  if (dayToDay) {
    parts.push(`Day-to-day spending averages ${fmtPlain(dayToDay.average)} a month${dayToDay.budget ? ` against a ${fmtPlain(dayToDay.budget)} plan` : ''}.`);
  }

  return {
    asOf, spentLastMonth, spentYearToDate, dayToDay, investedYearToDate, investments, mortgage,
    takeaway: parts.join(' '), changes, oneOffs, health: sheetHealth(ledger),
  };
}

/** Plain money text for sentences built in the model; the UI uses the configured currency. */
function fmtPlain(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? '−' : ''}$${Math.abs(r).toLocaleString('en-US')}`;
}
