/** How the planning table is set up on this PC, and how wide its columns are. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PlanColumn } from '../model/book';
import { headsOf } from '../model/planColumns';

/** From far away to close by: a row for each year, group totals by month, or every category by month. */
export const ZOOMS = { years: 'Years', months: 'Months', categories: 'Categories' } as const;
export type Zoom = keyof typeof ZOOMS;

export interface View {
  zoom: Zoom;
  /** Totals that are folded. Missing until something was folded or opened after the last zoom. */
  folded?: string[];
  /** Years that are open although years are folded, or folded although they aren't. */
  turned: string[];
  /** How many calendar years to show before this one. When years are folded, all of them are shown at first. */
  back: number;
  yearsBack: number;
  /** Which rows there are besides the months. */
  totals: boolean;
  budgets: boolean;
  /** Also columns with nothing in them. */
  empty: boolean;
  size: number;
}

const KEY = 'planning view';
const USUAL: View = { zoom: 'categories', turned: [], back: 1, yearsBack: 99, totals: true, budgets: true, empty: false, size: 1 };
export const SIZES = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4];

export function useView(): [View, (v: Partial<View>) => void] {
  const [view, set] = useState<View>(() => {
    try {
      return { ...USUAL, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<View>) };
    } catch {
      return USUAL;
    }
  });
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

/** What is folded at this zoom. Totals that split up an overall total again are only opened by hand. */
export function useFolds(plan: PlanColumn[], view: View): ReadonlySet<string> {
  return useMemo(() => {
    if (view.folded) return new Set(view.folded);
    const heads = headsOf(plan);
    return new Set(plan.filter((c) => c.holds === 'total' && plan.some((x) => x.under === c.key) && (view.zoom !== 'categories' || !heads.has(c.key))).map((c) => c.key));
  }, [plan, view.folded, view.zoom]);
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
