/** How the planning table is set up on this PC. */
import { useMemo } from 'react';
import type { PlanColumn } from '../model/book';
import { headsOf, typesOf } from '../model/planColumns';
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

export const useView = () => useSaved('planning view', readView);

/** What is folded at first: every group when there is a column for each, and always the expense types with parts. */
export function useFolds(plan: PlanColumn[], view: View): ReadonlySet<string> {
  return useMemo(() => {
    const [heads, wholes] = [headsOf(plan), new Set(typesWithin(typesOf(plan)).values())];
    const usual = () => plan.filter((c) => wholes.has(c.key) || (view.columns === 'groups' && heads.has(c.key))).map((c) => c.key);
    return new Set([...(view.folded ?? usual()), ...view.closed]);
  }, [plan, view.folded, view.closed, view.columns]);
}
