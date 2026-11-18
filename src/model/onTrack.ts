/**
 * On track: where the investments actually are against where the yearly plan
 * expected them by now. Pure function of the ledger and the plan.
 *
 * The plan's balance for a year is taken as the balance at the start of that
 * year (as the Future tab does), so the expected balance at the end of month m
 * is the start balance plus m/12 of the way to next year's balance. Money the
 * plan adds in a year is its leftover plus added (what reaches investments).
 *
 * Optional setting `track_balances` (comma-separated balance keys) limits which
 * balances count as investments; by default every balance that isn't debt.
 */
import type { Ledger } from '../data/ledger';
import { monthRows, monthIndex, sumGetter } from '../data/ledger';
import { FLOW_KEYS } from './flow';
import type { Plan } from './future';

export interface TrackPoint {
  /** 0 = start of the year (end of December before), 1–12 = end of that month. */
  month: number;
  plan: number;
  actual: number | null;
}

export interface OnTrack {
  year: number;
  month: number;
  age: number;
  actual: number;
  expected: number;
  /** actual − expected: positive is ahead. */
  gap: number;
  /** How far ahead or behind the year started (null without a December balance). */
  startGap: number | null;
  added: { actual: number; plan: number };
  growth: { actual: number; plan: number } | null;
  points: TrackPoint[];
}

function invested(ledger: Ledger, year: number, month: number): number | null {
  const r = ledger.monthRow(year, month);
  if (!r) return null;
  const only = (ledger.data.config.settings.track_balances ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let total = 0, any = false;
  for (const b of ledger.data.config.balances) {
    if (b.group === 'debt' || !ledger.has(b.key) || (only.length && !only.includes(b.key))) continue;
    const v = ledger.num(b.key, r.row);
    if (!Number.isFinite(v)) continue;
    total += v;
    any = true;
  }
  return any ? total : null;
}

export function onTrack(ledger: Ledger, plan: Plan): OnTrack | null {
  const asOf = ledger.lastActual;
  if (!asOf) return null;
  const i = plan.years.findIndex((y) => y.year === asOf.year);
  if (i < 0 || i + 1 >= plan.years.length) return null;
  const y = plan.years[i];
  const s = y.balance, e = plan.years[i + 1].balance;
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  const actual = invested(ledger, asOf.year, asOf.month);
  if (actual == null) return null;

  const at = (m: number) => s + ((e - s) * m) / 12;
  const expected = at(asOf.month);
  const start = invested(ledger, asOf.year - 1, 12);
  const points: TrackPoint[] = [];
  for (let m = 0; m <= 12; m++) {
    points.push({ month: m, plan: at(m), actual: m === 0 ? start : m <= asOf.month ? invested(ledger, asOf.year, m) : null });
  }

  const plannedIn = y.income + y.pension + y.inheritance - y.expenses + y.other;
  const rows = monthRows(ledger, monthIndex(asOf.year, 1), monthIndex(asOf.year, asOf.month));
  const g = sumGetter(ledger, rows);
  const addedActual = ledger.has('invest_addition') ? g('invest_addition') : g(FLOW_KEYS.investNet);
  const addedPlan = (plannedIn * asOf.month) / 12;
  const growth = start != null
    ? { actual: actual - start - addedActual, plan: expected - s - addedPlan }
    : null;

  return {
    year: asOf.year, month: asOf.month, age: y.age, actual, expected, gap: actual - expected,
    startGap: start != null ? start - s : null,
    added: { actual: addedActual, plan: addedPlan },
    growth, points,
  };
}
