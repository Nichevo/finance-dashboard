/** How the planning table is set up on this PC, and how wide its columns are. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PlanColumn } from '../model/book';
import { headsOf, typesOf } from '../model/planColumns';
import { typesWithin } from '../model/planTable';

/** What there is a row for, and what there is a column for. */
export const ROWS = { years: 'Years', months: 'Months' } as const;
export const COLUMNS = { groups: 'Groups', categories: 'Categories' } as const;

export interface View {
  rows: keyof typeof ROWS;
  columns: keyof typeof COLUMNS;
  /** Totals that are folded. Missing until one was folded or opened after the columns were chosen. */
  folded?: string[];
  /** The blocks with overall figures that are folded. They stay that way. */
  closed: string[];
  /** Years that are open although years are folded, or folded although they aren't. */
  turned: string[];
  /** How many calendar years to show before this one. When years are folded, all of them are shown at first. */
  back: number;
  yearsBack: number;
  /** Which rows there are besides the months. */
  totals: boolean;
  budgets: boolean;
  /** Also the hidden columns. */
  hidden: boolean;
  size: number;
}

const KEY = 'planning view';
const USUAL: View = { rows: 'months', columns: 'categories', closed: [], turned: [], back: 1, yearsBack: 99, totals: true, budgets: true, hidden: false, size: 1 };
export const SIZES = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4];

/** What was saved. An earlier version had one choice for the rows and the columns together, called `zoom`. */
export function readView(saved: string | null): View {
  try {
    const { zoom, empty: _, ...view } = JSON.parse(saved ?? '{}') as Partial<View> & { zoom?: string; empty?: boolean };
    return { ...USUAL, ...(zoom ? { rows: zoom === 'years' ? 'years' : 'months', columns: zoom === 'categories' ? 'categories' : 'groups' } : {}), ...view };
  } catch {
    return USUAL;
  }
}

export function useView(): [View, (v: Partial<View>) => void] {
  const [view, set] = useState<View>(() => readView(localStorage.getItem(KEY)));
  const change = useCallback((part: Partial<View>) => set((v) => ({ ...v, ...part })), []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(view));
    } catch {
      // Then it starts out the usual way next time.
    }
  }, [view]);
  return [view, change];
}

/** What is folded at first: every group when there is a column for each, and always the expense types with parts. */
export function useFolds(plan: PlanColumn[], view: View): ReadonlySet<string> {
  return useMemo(() => {
    const [heads, wholes] = [headsOf(plan), new Set(typesWithin(typesOf(plan)).values())];
    const usual = () => plan.filter((c) => wholes.has(c.key) || (view.columns === 'groups' && heads.has(c.key))).map((c) => c.key);
    return new Set([...(view.folded ?? usual()), ...view.closed]);
  }, [plan, view.folded, view.closed, view.columns]);
}

/** Lets a long name go on to the next line after a sign, and not only after a space. */
export const breakable = (name: string) => name.replace(/([+/.&-])(?=\w)/g, '$1\u200b');

let pen: CanvasRenderingContext2D | null = null;
/** How wide a text is in the table's own font, at its usual size. */
export function widthOfText(text: string, bold: boolean): number {
  pen ??= document.createElement('canvas').getContext('2d')!;
  pen.font = `${bold ? 650 : 500} 12.5px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

/** Wide enough for its figures, and for its name on three lines, or on two when that takes little. */
export function widthFor(name: string, { bold, words, folds }: { bold: boolean; words: boolean; folds: boolean }, figures: string[]): number {
  if (words) return 150;
  const parts = breakable(name).split(/(?<=\s)|\u200b/).map((w) => widthOfText(w, bold));
  let room = Math.max(...parts);
  const lines = () => parts.reduce(([n, used], w) => (used + w > room ? [n + 1, w] : [n, used + w]), [1, 0])[0];
  while (lines() > (room < 72 ? 2 : 3)) room += 4;
  // The figures of a year are always bold.
  const longest = figures.reduce((a, b) => (b.length > a.length ? b : a), '').replace(/\d/g, '0');
  return Math.ceil(Math.max(56, room + (folds ? 28 : 16), widthOfText(longest, true) + 17));
}
