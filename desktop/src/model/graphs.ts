/** What the graphs beside the tables show: a few that the finance app has as well, with the tool's own figures. */
import type { Book, PlanColumn } from './book';
import { fromSerial, monthRange } from './dates';
import { budgetAt, type Figures } from './figures';
import { countsOf, incomeTotal, leftOverOf, moneyIn, spendingTotal } from './planColumns';
import type { Calc } from './sheetCalc';
import type { Tab } from './tabs';

// ---- Planning: a year against its budget ----

export interface Running {
  name: string;
  year: string;
  /** The months of that year that the plan has. */
  months: string[];
  /** Everything up to and with each month. */
  sums: number[];
  /** How many of the months are over. The others are forecasts. */
  over: number;
  total: number;
  budget?: number;
  /** All of the year before, when the plan has all of it. */
  before?: number;
  /** Money that comes in, money that is spent, or something else, such as what goes into investments. */
  is: 'in' | 'spent' | 'other';
}

/** What the graph is about when someone is in this column: its group, or all income for a kind of income. Percentages and the like have all spending. */
function groupOf(plan: PlanColumn[], key: string): PlanColumn | undefined {
  const byKey = new Map(plan.map((c) => [c.key, c]));
  let c = byKey.get(key);
  while (c && (c.detail || c.holds === 'words')) c = byKey.get(c.under ?? '');
  if (c && c.holds !== 'total') c = byKey.get(c.under ?? '') ?? (c.income ? incomeTotal(plan) : undefined) ?? c;
  return c ?? spendingTotal(plan);
}

function kindOf(plan: PlanColumn[], c: PlanColumn): Running['is'] {
  if (moneyIn(plan).has(c.key)) return 'in';
  const all = spendingTotal(plan);
  const spent = all && countsOf(plan, all);
  return [c.key, ...countsOf(plan, c).keys()].some((k) => (spent?.get(k) ?? 0) > 0) ? 'spent' : 'other';
}

/** The running total of a year, for the group that this column is in. */
export function runningTotal(book: Book, f: Figures, key: string, year: string): Running | null {
  const c = groupOf(book.plan, key);
  const months = f.months.filter((m) => m.startsWith(year));
  if (!c || !months.length) return null;
  let total = 0;
  const sums = months.map((m) => (total += f.at(m, c.key) ?? 0));
  const last = f.months.filter((m) => m.startsWith(String(Number(year) - 1)));
  const budget = budgetAt(book, year, c.key);
  return {
    name: c.name, year, months, sums, total,
    over: months.filter((m) => m <= f.over).length,
    is: kindOf(book.plan, c),
    ...(budget !== undefined ? { budget } : {}),
    ...(last.length === 12 ? { before: f.sum(last, c.key) } : {}),
  };
}

// ---- Planning: what is left over ----

export interface LeftOver {
  name: string;
  months: string[];
  values: number[];
  /** The last month that is over. */
  over: number;
  /** The month ahead with the least, and how many of those ahead are below zero. */
  low?: { month: string; n: number };
  below: number;
}

/** What is left over in each month of this year and the next two. */
export function leftOver(book: Book, f: Figures): LeftOver | null {
  const c = leftOverOf(book.plan);
  if (!c || !f.over) return null;
  const year = Number(f.over.slice(0, 4));
  const months = monthRange(`${year}-01`, `${year + 2}-12`).filter((m) => f.months.includes(m));
  const values = months.map((m) => f.at(m, c.key) ?? 0);
  const ahead = months.flatMap((month, i) => (month > f.over ? [{ month, n: values[i] }] : []));
  const low = ahead.length ? ahead.reduce((a, b) => (b.n < a.n ? b : a)) : undefined;
  return { name: c.name, months, values, over: months.indexOf(f.over), ...(low ? { low } : {}), below: ahead.filter((a) => a.n < -0.5).length };
}

// ---- the other tabs: a plan by age ----

/** Where a tab has a plan with a row for each year of age. Rows and columns are counted from 1. */
export interface PlanPlace {
  /** The row with the headings. */
  head: number;
  age: number;
  year?: number;
  /** What everything is worth. A tab can have more than one plan side by side. */
  worth: { col: number; name: string }[];
}

/** What a column with everything together is called, the surest first. */
const TOGETHER = [/^total invest/i, /^(investments?|savings|balance)\b/i];
const wordsIn = (tab: Tab, row: number, col: number) => {
  const v = tab.cells[row - 1]?.[col - 1]?.v;
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
};

/** The column with this heading, or 0. "balance#2" is the second one that is called that. */
export function columnOf(tab: Tab, row: number, header: string | undefined): number {
  const [name, nth] = (header ?? '').split('#').map((s) => s.trim().toLowerCase());
  const heads = Array.from({ length: tab.cells[row - 1]?.length ?? 0 }, (_, i) => wordsIn(tab, row, i + 1).toLowerCase());
  return name ? (heads.flatMap((h, i) => (h === name ? [i + 1] : []))[(Number(nth) || 1) - 1] ?? 0) : 0;
}

/**
 * Finds the plan in a tab, by the headings that the app's settings name, or else by the usual words for them.
 * `headers` has them in small letters, and "balance#2" is the second one that is called that.
 */
export function planIn(tab: Tab, headers: Record<string, string> = {}): PlanPlace | null {
  for (let row = 1; row <= Math.min(tab.cells.length, 40); row++) {
    const heads = Array.from({ length: tab.cells[row - 1].length }, (_, i) => wordsIn(tab, row, i + 1));
    const named = (header: string | undefined) => columnOf(tab, row, header);
    const own = [named(headers.age), named(headers.investments)];
    const isOwn = own[0] > 0 && own[1] > 0;
    const age = isOwn ? own[0] : named('age');
    if (!age || !(typeof tab.cells[row]?.[age - 1]?.v === 'number' || tab.cells[row]?.[age - 1]?.f !== undefined)) continue;
    const cols = isOwn ? [own[1]] : (TOGETHER.map((is) => heads.flatMap((h, i) => (is.test(h) ? [i + 1] : []))).find((l) => l.length) ?? []);
    if (!cols.length) continue;
    const year = (isOwn && named(headers.year)) || named('year');
    // What stands over the headings tells such plans apart.
    const nameOf = (col: number) => Array.from({ length: row - 1 }, (_, i) => wordsIn(tab, i + 1, col)).find((w) => w && !w.endsWith(':')) ?? '';
    return { head: row, age, ...(year ? { year } : {}), worth: cols.map((col) => ({ col, name: cols.length > 1 ? nameOf(col) : '' })) };
  }
  return null;
}

export interface PlanByAge {
  /** Which plan it is, when the tab has more than one. */
  name: string;
  ages: number[];
  /** The year of each, when the tab has them. */
  years?: number[];
  /** Where they are in the tab, and the column with what everything is worth. */
  rows: number[];
  col: number;
  /** What everything is worth at each age. */
  now: number[];
  /** The same before the changes that were made here. Missing when it comes to the same. */
  was?: number[];
  /** The place in the list of the row that someone is in. -1 when it isn't in the plan. */
  at: number;
}

/** The year in a cell, which can also have the first day of it. */
const yearIn = (n: number) => (n > 9999 && n < 200000 ? Number(fromSerial(n).slice(0, 4)) : n);

/** The plan by age from this year on, for the columns that someone is in. */
export function planByAge(tab: Tab, place: PlanPlace, calc: Calc, before: Calc | null, { row, col }: { row: number; col: number }, thisYear: number): PlanByAge | null {
  const one = place.worth.findLast((w) => w.col <= col) ?? place.worth[0];
  const read = (c: Calc, r: number, at: number) => {
    const v = c.value(tab.name, r, at);
    return typeof v === 'number' ? v : NaN;
  };
  let rows: number[] = [];
  for (let r = place.head + 1; r <= tab.cells.length; r++) {
    const age = read(calc, r, place.age);
    if (!(age > (rows.length ? read(calc, rows[rows.length - 1], place.age) : 0))) break;
    rows.push(r);
  }
  // Years that are over aren't a plan any more.
  const first = place.year ? rows.findIndex((r) => yearIn(read(calc, r, place.year!)) >= thisYear) : 0;
  rows = rows.slice(Math.max(0, first));
  // One plan can end sooner than the others beside it.
  rows = rows.slice(0, rows.findLastIndex((r) => Number.isFinite(read(calc, r, one.col))) + 1);
  const now = rows.map((r) => read(calc, r, one.col));
  if (now.filter(Number.isFinite).length < 2) return null;
  const was = before && rows.map((r) => read(before, r, one.col));
  const least = Math.max(1, ...now.filter(Number.isFinite).map((n) => Math.abs(n) / 2000));
  const isNew = was?.some((n, i) => Math.abs(n - now[i]) >= least || Number.isFinite(n) !== Number.isFinite(now[i]));
  const years = place.year ? { years: rows.map((r) => yearIn(read(calc, r, place.year!))) } : {};
  return { name: one.name, ages: rows.map((r) => read(calc, r, place.age)), ...years, rows, col: one.col, now, ...(isNew ? { was: was! } : {}), at: rows.indexOf(row) };
}

/** What another plan has at the same time as this one: in the same years, or else at the same ages. */
export function besidePlan(plan: Pick<PlanByAge, 'ages' | 'years'>, other: Pick<PlanByAge, 'ages' | 'years' | 'now'>): number[] {
  const [mine, its] = plan.years && other.years ? [plan.years, other.years] : [plan.ages, other.ages];
  const at = new Map(its.map((x, i) => [x, other.now[i]]));
  return mine.map((x) => at.get(x) ?? NaN);
}

/** The first age at which the money is gone. Null when it lasts. */
export function runsOut(ages: number[], worth: number[]): number | null {
  const i = worth.findIndex((n) => n < 0);
  return i < 0 ? null : ages[i];
}
