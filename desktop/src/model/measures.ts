/** What is worked out from the totals over some months: percentages of income, and averages. */
import type { Book, PlanColumn } from './book';
import { addMonths } from './dates';
import { budgetAt, type Figures } from './figures';
import { countsOf, headsOf, incomeTotal, moneyIn, overallTotals, spendingTotal } from './planColumns';
import type { TableRow } from './planTable';

export interface Measure {
  /** The key of the column that it is about, which is most often a total. */
  of: string;
  /** A share of all income, or the average for a month. */
  as: 'share' | 'average';
  /** Over so many months, up to and including the one that it stands beside. */
  months: number;
}

/** The totals of what is put away. Without one, that is any group that isn't counted as spending. */
export function savedIn(plan: PlanColumn[]): PlanColumn[] {
  const spending = spendingTotal(plan);
  if (!spending) return [];
  const [heads, incomes, counts] = [headsOf(plan), moneyIn(plan), countsOf(plan, spending)];
  const others = overallTotals(plan).filter((t) => t !== spending && !t.under && !incomes.has(t.key));
  return others.length ? others : plan.filter((c) => heads.has(c.key) && !c.under && !incomes.has(c.key) && ![...countsOf(plan, c).keys()].some((k) => counts.has(k)));
}

/** Spending and what is put away, each as a share of income in the month itself and over half a year, and what a month of spending comes to over a year. */
export function usualMeasures(plan: PlanColumn[]): Measure[] {
  const spending = spendingTotal(plan);
  if (!spending || !incomeTotal(plan)) return [];
  return [...[spending, ...savedIn(plan)].flatMap((c) => [1, 6].map((months): Measure => ({ of: c.key, as: 'share', months }))), { of: spending.key, as: 'average', months: 12 }];
}

export function measuresOf(book: Book): Measure[] {
  const has = new Set(book.plan.map((c) => c.key));
  return (book.measures ?? usualMeasures(book.plan)).filter((m) => has.has(m.of));
}

/** The book with these percentages and averages. The usual ones aren't worth remembering. */
export function withMeasures(book: Book, measures: Measure[]): Book {
  const same = (a: Measure[], b: Measure[]) => JSON.stringify(a.map((m) => [m.of, m.as, m.months])) === JSON.stringify(b.map((m) => [m.of, m.as, m.months]));
  if (same(measures, measuresOf(book))) return book;
  const { measures: _, ...rest } = book;
  return same(measures, usualMeasures(book.plan)) ? rest : { ...rest, measures };
}

/** What it is called: "All spending, % of income, 6 months". */
export const measureName = (m: Measure, name: string) => (m.as === 'average' ? `${name}, ${m.months}-month average` : `${name}, % of income${m.months > 1 ? `, ${m.months} months` : ', that month'}`);

/** The months that it is worked out over in this row. A year has its own. */
export function monthsFor(m: Measure, f: Figures, row: TableRow): string[] {
  if (row.is !== 'month') return f.months.filter((x) => x.startsWith(row.when));
  const first = addMonths(row.when, 1 - m.months);
  // Fewer months than that would be something else.
  return first >= f.months[0] ? f.months.slice(f.months.indexOf(first), f.months.indexOf(row.when) + 1) : [];
}

/** Over these months. Undefined when there are none, or when there is no income to compare it with. */
export function measureOver(m: Measure, f: Figures, months: string[], income: string | undefined): number | undefined {
  if (!months.length) return undefined;
  if (m.as === 'average') return f.sum(months, m.of) / months.length;
  const all = income === undefined ? 0 : f.sum(months, income);
  return Math.abs(all) >= 0.005 ? f.sum(months, m.of) / all : undefined;
}

/** In a row of the planning table. For a budget it goes by what is budgeted. `income` is the key of the total of all income. */
export function measureAt(book: Book, f: Figures, row: TableRow, m: Measure, income: string | undefined): number | undefined {
  if (row.is === 'month' || row.is === 'year') return measureOver(m, f, monthsFor(m, f, row), income);
  if (row.is !== 'budget') return undefined;
  const [part, all] = [budgetAt(book, row.when, m.of), income === undefined ? undefined : budgetAt(book, row.when, income)];
  if (part === undefined) return undefined;
  return m.as === 'average' ? part / 12 : all ? part / all : undefined;
}
