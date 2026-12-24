/** What the planning tab's columns are to each other. */
import type { PlanColumn } from './book';
import { catKey } from './text';

/** What a column is known by. Bank rows know theirs by its name alone, so the others have a sign in front of it. */
export const columnKey = (name: string, holds?: PlanColumn['holds']) => `${holds === 'total' ? '= ' : holds ? '# ' : ''}${catKey(name)}`;

/** The plan itself, without the columns that only say more about others. */
export const mainOf = (plan: PlanColumn[]) => plan.filter((c) => !c.detail);

/** Its name where the columns of several tables are together: "Units (Power)" for one that says more about Power. */
export function fullName(plan: PlanColumn[], c: PlanColumn): string {
  const main = c.detail && plan.find((x) => x.key === c.under);
  return main ? `${c.name} (${main.name})` : c.name;
}

/** A total in front of its own parts, and not one over several groups, such as what is left over. */
export function headsOf(plan: PlanColumn[]): Set<string> {
  const under = new Map(plan.map((c) => [c.key, c.under]));
  const heads = new Set(plan.filter((c) => c.holds === 'total' && !c.takes && c.adds?.every((k) => under.get(k) === c.key)).map((c) => c.key));
  // An expense type with nothing in it yet has no parts either, but it stands under a total over several groups.
  for (const c of plan) if (c.under && heads.has(c.key) && under.has(c.under) && !heads.has(c.under)) heads.delete(c.key);
  return heads;
}

/** Totals over several groups. The others are at the head of the group that they add up. */
export function overallTotals(plan: PlanColumn[]): PlanColumn[] {
  const heads = headsOf(plan);
  return plan.filter((c) => c.holds === 'total' && !heads.has(c.key));
}

/** Expense types: totals that split up another one in their own way, such as needs and wants. */
export const typesOf = (plan: PlanColumn[]) => overallTotals(plan).filter((c) => c.under);

/** What is left of the income after everything that is taken off it. */
export function leftOverOf(plan: PlanColumn[]): PlanColumn | undefined {
  const incomes = new Set(plan.filter((c) => c.income).map((c) => c.key));
  return plan.find((c) => c.holds === 'total' && c.takes && c.adds?.some((k) => incomes.has(k)));
}

/** Columns where more is better: income, and totals of only that, such as all income or what is left over. */
export function moneyIn(plan: PlanColumn[]): Set<string> {
  const byKey = new Map(plan.map((c) => [c.key, c]));
  const isIn = (c: PlanColumn | undefined): boolean => !!c && (c.holds === 'total' ? !!c.adds?.length && c.adds.every((k) => isIn(byKey.get(k))) : c.income);
  return new Set(plan.filter(isIn).map((c) => c.key));
}

/** What a total comes down to: how often it counts each column that isn't a total itself. Less than 0 when it takes it off. */
export function countsOf(plan: PlanColumn[], total: PlanColumn): Map<string, number> {
  const byKey = new Map(plan.map((c) => [c.key, c]));
  const counts = new Map<string, number>();
  const add = (c: PlanColumn, times: number) => {
    const each = (keys: string[] | undefined, n: number) => {
      for (const k of keys ?? []) {
        const part = byKey.get(k);
        if (part?.holds === 'total') add(part, n);
        else if (part) counts.set(k, (counts.get(k) ?? 0) + n);
      }
    };
    each(c.adds, times);
    each(c.takes, -times);
  };
  add(total, 1);
  return new Map([...counts].filter(([, n]) => n));
}

/** The total of all income, without anything taken off for spending. */
export function incomeTotal(plan: PlanColumn[]): PlanColumn | undefined {
  const incomes = moneyIn(plan);
  return overallTotals(plan).filter((t) => incomes.has(t.key)).sort((a, b) => (a.takes?.length ?? 0) - (b.takes?.length ?? 0))[0];
}

/** The total that counts the most spending. The expense types are under it. */
export function spendingTotal(plan: PlanColumn[]): PlanColumn | undefined {
  const [incomes, spent] = [moneyIn(plan), new Set(plan.filter((c) => !c.holds && !c.income).map((c) => c.key))];
  const size = (t: PlanColumn) => [...countsOf(plan, t)].filter(([k, n]) => n > 0 && spent.has(k)).length;
  return overallTotals(plan).filter((t) => !t.under && !incomes.has(t.key)).map((t) => ({ t, n: size(t) })).sort((a, b) => b.n - a.n)[0]?.t;
}

/** For a planning tab without totals over everything, the tool has its own. */
export function withOverallTotals(plan: PlanColumn[]): PlanColumn[] {
  if (!plan.length || overallTotals(plan).length) return plan;
  // A group counts once, by its total.
  const heads = headsOf(plan);
  const top = mainOf(plan).filter((c) => c.holds !== 'words' && !heads.has(c.under ?? ''));
  const keys = (income: boolean) => top.filter((c) => c.income === income).map((c) => c.key);
  const own = (name: string, adds: string[], takes?: string[]): PlanColumn => ({ key: columnKey(name, 'total'), name, income: false, holds: 'total', adds, ...(takes ? { takes } : {}) });
  return [...plan, own('Left over', keys(true), keys(false)), own('All income', keys(true)), own('All spending', keys(false))];
}
