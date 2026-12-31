/** The key figures of a month and of its year so far, beside what was budgeted. */
import type { Book, PlanColumn } from './book';
import { addMonths } from './dates';
import { budgetAt, type Figures } from './figures';
import { kindOf, type Running } from './graphs';
import { isCounted, type Worths } from './holdings';
import { measureOver, savedIn } from './measures';
import { countsOf, headsOf, incomeTotal, leftOverOf, overallTotals, spendingTotal } from './planColumns';

/** What something came to, and its budget when there is one. */
export interface Against {
  came: number;
  budget?: number;
}

export interface SummaryRow {
  key: string;
  name: string;
  is: Running['is'];
  /** A part of all spending. */
  isPart: boolean;
  /** Taken off all spending again, although it is in one of its parts. Its figures are the other way round. */
  isOff?: true;
  month: Against;
  /** From January up to and including the month. */
  soFar: Against;
  /** All of the year, with the forecasts for what is ahead. */
  year: Against;
  /** As a part of all income. Only for spending and for what is put away. */
  share?: { month?: number; soFar?: number };
}

export interface Summary {
  /** The month that it is about: the one that was asked for, or the last one that is over when that isn't yet. */
  month: string;
  year: string;
  rows: SummaryRow[];
  hasBudget: boolean;
}

/** What all spending is made of: groups, categories that are in none, and what is taken off again. Together they are all of it. */
function partsOf(plan: PlanColumn[], spending: PlanColumn): { parts: PlanColumn[]; off: PlanColumn[] } {
  const byKey = new Map(plan.map((c) => [c.key, c]));
  const [heads, overall, counts] = [headsOf(plan), new Set(overallTotals(plan).map((c) => c.key)), countsOf(plan, spending)];
  const [found, off] = [new Set<PlanColumn>(), new Set<PlanColumn>()];
  const add = (key: string) => {
    let c = byKey.get(key);
    if (!c) return;
    if (overall.has(key)) return through(c);
    // A sum over single categories counts by their groups, as long as all of a group is in it.
    for (let up = byKey.get(c.under ?? ''); up && heads.has(up.key) && [...countsOf(plan, up).keys()].every((k) => counts.has(k)); up = byKey.get(up.under ?? '')) c = up;
    found.add(c);
  };
  const through = (c: PlanColumn) => {
    c.adds?.forEach(add);
    for (const k of c.takes ?? []) if (byKey.has(k)) off.add(byKey.get(k)!);
  };
  through(spending);
  return { parts: plan.filter((c) => found.has(c)), off: plan.filter((c) => off.has(c)) };
}

/** The key figures of a month. Null while no month is over. A month's budget is a twelfth of its year's. */
export function summaryOf(book: Book, f: Figures, asked: string): Summary | null {
  const month = asked > f.over ? f.over : asked;
  if (!month || !f.months.includes(month)) return null;
  const { plan } = book;
  const year = month.slice(0, 4);
  const whole = f.months.filter((m) => m.startsWith(year));
  const soFar = whole.filter((m) => m <= month);
  const [income, spending, saved, left] = [incomeTotal(plan), spendingTotal(plan), savedIn(plan), leftOverOf(plan)];

  const rowOf = (c: PlanColumn, more: Partial<SummaryRow> = {}): SummaryRow => {
    const [all, sign] = [budgetAt(book, year, c.key), more.isOff ? -1 : 1];
    const against = (months: string[], n: number): Against => ({ came: sign * f.sum(months, c.key), ...(all === undefined ? {} : { budget: (sign * all * n) / 12 }) });
    return { key: c.key, name: c.name, is: kindOf(plan, c), isPart: false, month: against([month], 1), soFar: against(soFar, Number(month.slice(5))), year: against(whole, 12), ...more };
  };
  const share = (c: PlanColumn): Partial<SummaryRow> => {
    const over = (months: string[]) => measureOver({ of: c.key, as: 'share', months: months.length }, f, months, income?.key);
    return { share: { month: over([month]), soFar: over(soFar) } };
  };
  const isSome = (r: SummaryRow) => [r.month, r.soFar, r.year].some((a) => Math.abs(a.came) >= 0.5 || Math.abs(a.budget ?? 0) >= 0.5);
  const { parts, off } = spending ? partsOf(plan, spending) : { parts: [], off: [] };
  const rows = [
    ...(income ? [rowOf(income)] : []),
    ...(spending ? [rowOf(spending, share(spending)), ...[...parts.map((c) => rowOf(c, { isPart: true })), ...off.map((c) => rowOf(c, { isPart: true, isOff: true, is: 'other' }))].filter(isSome)] : []),
    ...saved.filter((c) => c !== left).map((c) => rowOf(c, share(c))).filter(isSome),
    ...(left ? [rowOf(left)] : []),
  ];
  return rows.length ? { month, year, rows, hasBudget: rows.some((r) => r.month.budget !== undefined) } : null;
}

/** What you own less what you owe at the values of a month, and how much that is more than the month before. Undefined without values for it. */
export function wealthIn({ holdings }: Pick<Book, 'holdings'>, w: Worths, month: string): { worth: number; more?: number } | undefined {
  const all = w.of(holdings.filter(isCounted));
  const [worth, before] = [month <= w.last ? all.worth(month) : undefined, all.worth(addMonths(month, -1))];
  return worth === undefined ? undefined : { worth, ...(before === undefined ? {} : { more: worth - before }) };
}
