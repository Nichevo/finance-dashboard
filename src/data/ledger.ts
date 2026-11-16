/**
 * Turns the loaded columns into rows the calculations can use: one row per
 * month (labels like "Oct/2026"), one per year (4-digit labels after the
 * years marker), and the last month that has real bank data.
 */
import { listSetting } from '../config/appConfig';
import type { SheetData } from './load';
import { toNumber } from './types';

export interface MonthRow {
  year: number;
  /** 1-12 */
  month: number;
  /** 0-based sheet row. */
  row: number;
}

export interface YearRow {
  year: number;
  row: number;
}

export interface Ledger {
  data: SheetData;
  months: MonthRow[];
  years: YearRow[];
  /** Goal/budget rows by year (4-digit labels after the goals marker). */
  goals: YearRow[];
  /** The latest month with bank transactions, or undefined if none was found. */
  lastActual?: { year: number; month: number };
  has(key: string): boolean;
  num(key: string, row: number): number;
  text(key: string, row: number): string;
  monthRow(year: number, month: number): MonthRow | undefined;
  yearRow(year: number): YearRow | undefined;
  goalRow(year: number): YearRow | undefined;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Oct/2026", "Oct 2026", "October 2026" or "2026-10" -> { year, month }. */
export function parseMonthLabel(s: string): { year: number; month: number } | null {
  const t = s.trim().toLowerCase();
  let m = t.match(/^([a-z]{3})[a-z]*[\s/\-]+(\d{4})$/);
  if (m) {
    const i = MONTHS.indexOf(m[1]);
    return i >= 0 ? { year: Number(m[2]), month: i + 1 } : null;
  }
  m = t.match(/^(\d{4})-(\d{1,2})$/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { year: Number(m[1]), month: Number(m[2]) };
  return null;
}

/** A date cell -> its month. Accepts day/month/year, ISO dates and month labels. */
export function parseDateMonth(s: string): { year: number; month: number } | null {
  const t = s.trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const month = Number(m[2]);
    return month >= 1 && month <= 12 ? { year: Number(m[3]), month } : null;
  }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { year: Number(m[1]), month: Number(m[2]) };
  return parseMonthLabel(t);
}

export const monthIndex = (y: number, m: number) => y * 12 + (m - 1);
export const fromMonthIndex = (i: number) => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });

export function buildLedger(data: SheetData): Ledger {
  const cfg = data.config;
  const label = data.columns[cfg.settings.month_field] ?? [];
  const yearsMarker = cfg.settings.years_marker.trim().toLowerCase();
  const goalsMarker = cfg.settings.goals_marker.trim().toLowerCase();

  const months: MonthRow[] = [];
  const years: YearRow[] = [];
  const goals: YearRow[] = [];
  let section: 'months' | 'years' | 'goals' | 'done' = 'months';
  label.forEach((cell, row) => {
    const t = (cell ?? '').trim();
    const lower = t.toLowerCase();
    if (yearsMarker && lower === yearsMarker) section = 'years';
    else if (goalsMarker && lower === goalsMarker) section = 'goals';
    else if (section === 'months') {
      const p = parseMonthLabel(t);
      if (p) months.push({ ...p, row });
    } else if (section === 'years' && /^\d{4}$/.test(t)) years.push({ year: Number(t), row });
    else if (section === 'goals') {
      // Goal rows run until the next heading (e.g. a "vs goals" block below them).
      if (/^\d{4}$/.test(t)) goals.push({ year: Number(t), row });
      else if (t) section = 'done';
    }
  });
  months.sort((a, b) => monthIndex(a.year, a.month) - monthIndex(b.year, b.month));

  let best = -1;
  for (const key of listSetting(cfg, 'actual_month_fields')) {
    for (const cell of data.columns[key] ?? []) {
      const p = parseDateMonth(cell ?? '');
      if (p) best = Math.max(best, monthIndex(p.year, p.month));
    }
  }
  if (best < 0 && cfg.settings.last_actual_month) {
    const p = parseMonthLabel(cfg.settings.last_actual_month);
    if (p) best = monthIndex(p.year, p.month);
  }

  const byMonth = new Map(months.map((m) => [monthIndex(m.year, m.month), m]));
  const byYear = new Map(years.map((y) => [y.year, y]));
  const byGoal = new Map(goals.map((y) => [y.year, y]));
  return {
    data,
    months,
    years,
    goals,
    lastActual: best >= 0 ? fromMonthIndex(best) : undefined,
    has: (key) => key in data.columns,
    num(key, row) {
      const n = toNumber(data.columns[key]?.[row]);
      return Number.isFinite(n) ? n : 0;
    },
    text: (key, row) => (data.columns[key]?.[row] ?? '').trim(),
    monthRow: (y, m) => byMonth.get(monthIndex(y, m)),
    yearRow: (y) => byYear.get(y),
    goalRow: (y) => byGoal.get(y),
  };
}

/** A getter that adds a field up over several rows. */
export function sumGetter(ledger: Ledger, rows: number[]): (key: string) => number {
  return (key) => rows.reduce((s, r) => s + ledger.num(key, r), 0);
}

/** Sheet rows for an inclusive range of months; months with no row are skipped. */
export function monthRows(ledger: Ledger, from: number, to: number): number[] {
  const rows: number[] = [];
  for (let i = from; i <= to; i++) {
    const { year, month } = fromMonthIndex(i);
    const r = ledger.monthRow(year, month);
    if (r) rows.push(r.row);
  }
  return rows;
}
