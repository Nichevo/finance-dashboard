/** What the planning tab's columns are to each other. */
import type { PlanColumn } from './book';
import { catKey } from './text';

/** What a column is known by. Bank rows know theirs by its name alone, so the others have a sign in front of it. */
export const columnKey = (name: string, holds?: PlanColumn['holds']) => `${holds === 'total' ? '= ' : holds ? '# ' : ''}${catKey(name)}`;

/** A total in front of its own parts, and not one over several groups, such as what is left over. */
export function headsOf(plan: PlanColumn[]): Set<string> {
  const under = new Map(plan.map((c) => [c.key, c.under]));
  return new Set(plan.filter((c) => c.holds === 'total' && !c.takes && c.adds?.every((k) => under.get(k) === c.key)).map((c) => c.key));
}

/** Columns where more is better: income, and totals of only that, such as all income or what is left over. */
export function moneyIn(plan: PlanColumn[]): Set<string> {
  const byKey = new Map(plan.map((c) => [c.key, c]));
  const isIn = (c: PlanColumn | undefined): boolean => !!c && (c.holds === 'total' ? !!c.adds?.length && c.adds.every((k) => isIn(byKey.get(k))) : c.income);
  return new Set(plan.filter(isIn).map((c) => c.key));
}

/** For a planning tab without totals over everything, the tool has its own. */
export function withOverallTotals(plan: PlanColumn[]): PlanColumn[] {
  const heads = headsOf(plan);
  if (!plan.length || plan.some((c) => c.holds === 'total' && !heads.has(c.key))) return plan;
  // A group counts once, by its total.
  const top = plan.filter((c) => c.holds !== 'words' && !heads.has(c.under ?? ''));
  const keys = (income: boolean) => top.filter((c) => c.income === income).map((c) => c.key);
  const own = (name: string, adds: string[], takes?: string[]): PlanColumn => ({ key: columnKey(name, 'total'), name, income: false, holds: 'total', adds, ...(takes ? { takes } : {}) });
  return [...plan, own('Left over', keys(true), keys(false)), own('All income', keys(true)), own('All spending', keys(false))];
}
