/**
 * One year on one page: what was kept, what was left over in each month, and what changed the most.
 *
 * Only months that have happened count. For the year that is still going, the months so far are put beside
 * the same months of the year before, because the sheet's own year row has the forecast in it as well.
 */
import { listSetting } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { monthIndex, monthRows, sumGetter } from '../data/ledger';
import { categoryValues, FLOW_KEYS } from './flow';
import type { Txn } from './merchants';
import { invested } from './planOf';
import { findSubscriptions } from './subscriptions';

/** Smaller than this isn't worth a line. */
const LEAST = 20;

export interface YearPage {
  year: number;
  /** The last month that counts, 12 for a whole year. */
  upTo: number;
  income: number;
  /** What came in and wasn't spent: what was invested, what went off the loan, and what was left over. */
  kept: number;
  putAway: number;
  leftOver: number;
  /** The share that was kept in the same months of the year before. */
  keptBefore: number | null;
  /** What was left over in each month, NaN for a month without a row. */
  months: { month: string; left: number }[];
  wentUp: { label: string; by: number } | null;
  wentDown: { label: string; by: number } | null;
  biggest: { merchant: string; label: string; month: number; amount: number } | null;
  /** Subscriptions with their last payment in this year or in the December before, and nothing after that. */
  stopped: { names: string[]; aMonth: number } | null;
  /** How much more the investments were worth than a year before, with what was put in. */
  investments: number | null;
}

/** The years that have months with figures, the newest first. */
export function pageYears(ledger: Ledger): number[] {
  const last = ledger.lastActual;
  if (!last) return [];
  const years = new Set(ledger.months.filter((m) => monthIndex(m.year, m.month) <= monthIndex(last.year, last.month)).map((m) => m.year));
  return [...years].filter((y) => sumGetter(ledger, monthRows(ledger, monthIndex(y, 1), monthIndex(y, upToOf(ledger, y))))(FLOW_KEYS.income) > 0).sort((a, b) => b - a);
}

/** The year to begin with: the last one that is over, or this one when there is no other. */
export function firstPageYear(ledger: Ledger): number | null {
  const years = pageYears(ledger);
  return years.find((y) => upToOf(ledger, y) === 12) ?? years[0] ?? null;
}

const upToOf = (ledger: Ledger, year: number) => (ledger.lastActual?.year === year ? ledger.lastActual.month : 12);

export function yearPage(ledger: Ledger, txns: Txn[], year: number): YearPage | null {
  if (!pageYears(ledger).includes(year)) return null;
  const cfg = ledger.data.config;
  const upTo = upToOf(ledger, year);
  const over = (y: number) => {
    const whole = upTo === 12 ? ledger.yearRow(y) : undefined;
    const rows = whole ? [whole.row] : monthRows(ledger, monthIndex(y, 1), monthIndex(y, upTo));
    return rows.length === (whole ? 1 : upTo) ? sumGetter(ledger, rows) : null;
  };
  const get = over(year) ?? sumGetter(ledger, monthRows(ledger, monthIndex(year, 1), monthIndex(year, upTo)));
  const before = over(year - 1);
  const income = get(FLOW_KEYS.income);
  const kept = income - get(FLOW_KEYS.expenses);
  const putAway = get(FLOW_KEYS.investTotal);
  const incomeBefore = before?.(FLOW_KEYS.income) ?? 0;

  const months = Array.from({ length: upTo }, (_, i) => {
    const row = ledger.monthRow(year, i + 1)?.row;
    const of = (key: string) => ledger.num(key, row!);
    return { month: `${year}-${String(i + 1).padStart(2, '0')}`, left: row === undefined ? NaN : of(FLOW_KEYS.income) - of(FLOW_KEYS.investTotal) - of(FLOW_KEYS.expenses) };
  });

  // A category that has no figures at all in the year before has only just begun to be kept, so it says nothing about a change.
  const was = new Map((before && incomeBefore > 0 ? categoryValues(cfg, before) : []).map((c) => [c.key, c.value]));
  const changes = categoryValues(cfg, get)
    .filter((c) => was.has(c.key))
    .map((c) => ({ label: c.label, by: c.value - was.get(c.key)! }))
    .sort((a, b) => b.by - a.by);
  const [up, down] = [changes[0], changes.at(-1)];

  const inYear = txns.filter((t) => t.year === year && t.month <= upTo && t.category);
  const most = inYear.reduce<Txn | null>((a, t) => (t.amount > (a?.amount ?? 0) ? t : a), null);

  const [from, to] = [monthIndex(year - 1, 12), monthIndex(year, upTo)];
  // The three months after it show whether something from the last weeks of the year had really stopped.
  const subs = findSubscriptions(txns.filter((t) => monthIndex(t.year, t.month) <= to + 3), { ignore: listSetting(cfg, 'subscription_ignore') });
  const ended = (subs?.stopped ?? []).filter((s) => s.kind === 'subscription' && s.cadence === 'monthly' && s.last >= from && s.last < to);

  const [start, end] = [invested(ledger, year - 1, 12), invested(ledger, year, upTo)];
  return {
    year, upTo, income, kept, putAway, leftOver: kept - putAway,
    keptBefore: before && incomeBefore > 0 ? (incomeBefore - before(FLOW_KEYS.expenses)) / incomeBefore : null,
    months,
    wentUp: up && up.by >= LEAST ? up : null,
    wentDown: down && down.by <= -LEAST ? down : null,
    biggest: most && { merchant: most.merchant, label: cfg.fields[most.column]?.label ?? most.column, month: most.month, amount: most.amount },
    stopped: ended.length ? { names: ended.map((s) => s.merchant), aMonth: ended.reduce((t, s) => t + s.yearly / 12, 0) } : null,
    investments: start && end !== null ? end - start : null,
  };
}
