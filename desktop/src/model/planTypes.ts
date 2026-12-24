/**
 * Expense types, such as needs and wants, as a table to tick: which categories each of them counts, next to the total
 * of all spending that they split up. The ticks are changed first, and become changes to the plan in one go.
 */
import type { PlanColumn } from './book';
import { countsOf, headsOf, mainOf, moneyIn, spendingTotal, typesOf } from './planColumns';
import { typesWithin } from './planTable';
import { keyFor, planWith, type Change } from './shape';

/** The total of all spending, or an expense type. A new type has a key that the plan doesn't know. */
export interface TypeTicks {
  key: string;
  name: string;
  /** The categories that it counts. */
  counts: ReadonlySet<string>;
}

/** A category, or a group with the categories in it. */
export interface TypeLine {
  key: string;
  name: string;
  depth: number;
  group: boolean;
  categories: string[];
}

/** The total of all spending first, and then the types, with the parts of a type behind it. */
export function typeTicks(plan: PlanColumn[]): TypeTicks[] {
  const whole = spendingTotal(plan);
  if (!whole) return [];
  const types = typesOf(plan);
  const within = typesWithin(types);
  const inOrder = (of?: string): PlanColumn[] => types.filter((t) => within.get(t.key) === of).flatMap((t) => [t, ...inOrder(t.key)]);
  return [whole, ...inOrder()].map((t) => ({ key: t.key, name: t.name, counts: new Set(countsOf(plan, t).keys()) }));
}

/** Everything that can be ticked. Groups that no total for spending counts, such as savings, are left out. */
export function typeLines(plan: PlanColumn[]): TypeLine[] {
  const [heads, incomes] = [headsOf(plan), moneyIn(plan)];
  const counted = new Set(typeTicks(plan).flatMap((t) => [...t.counts]));
  const partsOf = (group?: string) => mainOf(plan).filter((c) => (group ? c.under === group : !heads.has(c.under ?? '')) && (!c.holds || c.holds === 'typed' || heads.has(c.key)) && !incomes.has(c.key));
  const linesFor = (c: PlanColumn, depth: number): TypeLine[] => {
    if (!heads.has(c.key)) return [{ key: c.key, name: c.name, depth, group: false, categories: [c.key] }];
    const lines = partsOf(c.key).flatMap((p) => linesFor(p, depth + 1));
    const categories = lines.filter((l) => !l.group).map((l) => l.key);
    return categories.some((k) => depth || counted.has(k)) ? [{ key: c.key, name: c.name, depth, group: true, categories }, ...lines] : [];
  };
  const all = partsOf().map((c) => linesFor(c, 0));
  // Those without a group come last.
  return [...all.filter((l) => l[0]?.group), ...all.filter((l) => l[0] && !l[0].group)].flat();
}

/**
 * The ticks after one of them counts these categories, or doesn't any more. A type that counts everything that its part
 * counts goes on doing that, so "Needs" gets what "Needs, one-off" gets, and "Needs, one-off" loses what "Needs" loses.
 */
export function tick(ticks: TypeTicks[], key: string, categories: string[], counts: boolean): TypeTicks[] {
  const within = typesWithin(ticks.slice(1));
  const byKey = new Map(ticks.map((t) => [t.key, t]));
  const along = new Set([key]);
  const isPart = (part: TypeTicks, whole: TypeTicks) => [...part.counts].every((k) => whole.counts.has(k));
  if (counts) for (let [part, whole] = [key, within.get(key)]; whole && isPart(byKey.get(part)!, byKey.get(whole)!); [part, whole] = [whole, within.get(whole)]) along.add(whole);
  // A part always stands behind what it is a part of.
  else for (const t of ticks) if (along.has(within.get(t.key) ?? '') && isPart(t, byKey.get(within.get(t.key)!)!)) along.add(t.key);
  return ticks.map((t) => {
    if (!along.has(t.key)) return t;
    const next = new Set(t.counts);
    for (const k of categories) if (counts) next.add(k);
    else next.delete(k);
    return { ...t, counts: next };
  });
}

/** What each of them comes to, from what each category comes to. */
export function typeSums(plan: PlanColumn[], ticks: TypeTicks[], sum: (category: string) => number): number[] {
  const byKey = new Map(plan.map((c) => [c.key, c]));
  const signs = ticks.map((t) => (byKey.has(t.key) ? countsOf(plan, byKey.get(t.key)!) : new Map<string, number>()));
  // What it takes off, such as somebody's share of the costs, it takes off in a type as well.
  return ticks.map((t, i) => [...t.counts].reduce((n, k) => n + sum(k) * Math.sign(signs[i].get(k) ?? signs[0]?.get(k) ?? 1), 0));
}

/** What it takes to make the plan like these ticks. */
export function typeChanges(plan: PlanColumn[], ticks: TypeTicks[]): Change[] {
  const had = new Map(typeTicks(plan).map((t) => [t.key, t]));
  const changes: Change[] = [];
  let now = plan;
  const make = (c: Change) => {
    changes.push(c);
    now = planWith(now, c);
  };
  const wanted = ticks.map((t) => {
    if (had.has(t.key)) {
      if (had.get(t.key)!.name !== t.name) make({ do: 'rename', key: t.key, name: t.name });
      return t;
    }
    const key = keyFor(now, t.name, 'type');
    make({ do: 'add', key, name: t.name, is: 'type', income: false, under: ticks[0].key });
    return { ...t, key };
  });
  for (const key of had.keys()) if (!ticks.some((t) => t.key === key)) make({ do: 'remove', key });
  // One that adds up others changes along with them, so those come first.
  const depth = (key: string): number => {
    const c = now.find((x) => x.key === key)!;
    return 1 + Math.max(0, ...[...(c.adds ?? []), ...(c.takes ?? [])].filter((k) => wanted.some((t) => t.key === k)).map(depth));
  };
  for (const t of wanted.map((t) => ({ t, d: depth(t.key) })).sort((a, b) => a.d - b.d).map((x) => x.t)) {
    const is = countsOf(now, now.find((c) => c.key === t.key)!);
    for (const k of new Set([...is.keys(), ...t.counts])) if (is.has(k) !== t.counts.has(k)) make({ do: 'count', key: k, in: t.key, counts: t.counts.has(k) });
  }
  return changes;
}
