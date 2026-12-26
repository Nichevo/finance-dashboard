/** How the planning table is set up on this PC. */
import { useMemo } from 'react';
import type { PlanColumn } from '../model/book';
import { headsOf, leftOverOf, typesOf } from '../model/planColumns';
import { typesWithin } from '../model/planTable';
import { USUAL, useSaved, type TableView } from './tableView';

/** What there is a column for. */
export const COLUMNS = { groups: 'Groups', categories: 'Categories' } as const;

export interface View extends TableView {
  columns: keyof typeof COLUMNS;
  /** Totals that are folded. Missing until one was folded or opened after the columns were chosen. */
  folded?: string[];
  /** The blocks with overall figures that are folded. They stay that way. */
  closed: string[];
  /** Whether there are rows for budgets. */
  budgets: boolean;
  /** The columns that stay beside the months. Missing until one was chosen or let go: then it is what is left over. */
  kept?: string[];
}

export function keptIn(plan: PlanColumn[], { kept }: Pick<View, 'kept'>): string[] {
  const usual = leftOverOf(plan)?.key;
  return kept ?? (usual ? [usual] : []);
}

/** The kept columns with this one in front of another of them, or behind them all. */
export function withKept(kept: string[], key: string, before?: string): string[] {
  if (key === before) return kept;
  const others = kept.filter((k) => k !== key);
  const at = before === undefined ? -1 : others.indexOf(before);
  return at < 0 ? [...others, key] : [...others.slice(0, at), key, ...others.slice(at)];
}

/** What was saved. An earlier version had one choice for the rows and the columns together, called `zoom`. */
export function readView(saved: string | null): View {
  const usual: View = { ...USUAL, columns: 'categories', closed: [], budgets: true };
  try {
    const { zoom, empty: _, ...view } = JSON.parse(saved ?? '{}') as Partial<View> & { zoom?: string; empty?: boolean };
    return { ...usual, ...(zoom ? { rows: zoom === 'years' ? 'years' : 'months', columns: zoom === 'categories' ? 'categories' : 'groups' } : {}), ...view };
  } catch {
    return usual;
  }
}

export const useView = (open?: (saved: View) => View) => useSaved('planning view', readView, open);

type Folds = Pick<View, 'columns' | 'folded' | 'closed'>;

/** What is folded at first: every group when there is a column for each, and always the expense types with parts. */
function foldsOf(plan: PlanColumn[], { columns, folded, closed }: Folds): ReadonlySet<string> {
  const [heads, wholes] = [headsOf(plan), new Set(typesWithin(typesOf(plan)).values())];
  const usual = () => plan.filter((c) => wholes.has(c.key) || (columns === 'groups' && heads.has(c.key))).map((c) => c.key);
  return new Set([...(folded ?? usual()), ...closed]);
}

export function useFolds(plan: PlanColumn[], { columns, folded, closed }: View): ReadonlySet<string> {
  return useMemo(() => foldsOf(plan, { columns, folded, closed }), [plan, columns, folded, closed]);
}

/** The view with the groups open that this column is in. */
export function withColumn(plan: PlanColumn[], view: View, key: string): View {
  const under = new Map(plan.map((c) => [c.key, c.under]));
  const folded = new Set(foldsOf(plan, view));
  let isFolded = false;
  for (let k = under.get(key); k; k = under.get(k)) isFolded = folded.delete(k) || isFolded;
  return isFolded ? { ...view, folded: [...folded].filter((k) => !view.closed.includes(k)) } : view;
}
