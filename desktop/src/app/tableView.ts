/** How a big table is set up on this PC, which years it shows, and how wide its columns are. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Figures } from '../model/figures';
import { yearsOf } from '../model/planTable';

/** What there is a row for. */
export const ROWS = { years: 'Years', months: 'Months' } as const;

export interface TableView {
  rows: keyof typeof ROWS;
  /** Years that are open although years are folded, or folded although they aren't. */
  turned: string[];
  /** How many calendar years to show before this one. When years are folded, all of them are shown at first. */
  back: number;
  yearsBack: number;
  /** Whether years that are open have a row of their own as well. */
  totals: boolean;
  /** Also the hidden columns. */
  hidden: boolean;
  size: number;
}

export const USUAL: TableView = { rows: 'months', turned: [], back: 1, yearsBack: 99, totals: true, hidden: false, size: 1 };
export const SIZES = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4];

/** Something about the screen that is kept on this PC. `read` makes sense of what was saved, and `open` can start with a little more in view. */
export function useSaved<T extends object>(key: string, read: (saved: string | null) => T, open?: (saved: T) => T): [T, (part: Partial<T>) => void] {
  const [value, set] = useState<T>(() => {
    const saved = read(localStorage.getItem(key));
    return open ? open(saved) : saved;
  });
  const change = useCallback((part: Partial<T>) => set((v) => ({ ...v, ...part })), []);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Then it starts out the usual way next time.
    }
  }, [key, value]);
  return [value, change];
}

/** Makes sense of a saved view: the usual one, with what was saved in place of that. */
export const readOver = <T extends object>(usual: T) => (saved: string | null): T => {
  try {
    return { ...usual, ...(JSON.parse(saved ?? '{}') as Partial<T>) };
  } catch {
    return usual;
  }
};

/** The view with this month or year in it as well, for someone who comes from another table. `over` is the last month that isn't a forecast. */
export function showing<V extends TableView>(view: V, when: string, over: string): V {
  const year = when.slice(0, 4);
  const [byYear, isTurned] = [view.rows === 'years', view.turned.includes(year)];
  const reach = byYear ? 'yearsBack' : 'back';
  const isOpen = when.length === 4 || byYear === isTurned;
  return {
    ...view,
    [reach]: Math.max(view[reach], Number(over.slice(0, 4)) - Number(year)),
    turned: isOpen ? view.turned : isTurned ? view.turned.filter((y) => y !== year) : [...view.turned, year],
  };
}

export interface Years {
  all: string[];
  /** The first one that is shown. */
  from: string;
  thisYear: number;
  /** The ones that are folded to one row. */
  folded: ReadonlySet<string>;
  /** Whether each of them has a row of its own. */
  haveRows: boolean;
  turn: (year: string) => void;
}

/** The years of a table with these months. `over` is the last one that isn't a forecast. */
export function useYears({ months, over }: Pick<Figures, 'months' | 'over'>, view: TableView, onView: (v: Partial<TableView>) => void): Years {
  const { rows, turned, back, yearsBack, totals } = view;
  const byYear = rows === 'years';
  const all = useMemo(() => yearsOf({ months }), [months]);
  const folded = useMemo(() => new Set(all.filter((y) => byYear !== turned.includes(y))), [all, byYear, turned]);
  const thisYear = Number(over.slice(0, 4));
  return {
    all, folded, thisYear,
    from: all.find((y) => Number(y) >= thisYear - (byYear ? yearsBack : back)) ?? '',
    // When the rows are the years, those stay, also to fold one again that was opened.
    haveRows: totals || byYear,
    turn: (y) => onView({ turned: turned.includes(y) ? turned.filter((x) => x !== y) : [...turned, y] }),
  };
}

/** Lets a long name go on to the next line after a sign, and not only after a space. */
export const breakable = (name: string) => name.replace(/([+/.&-])(?=\w)/g, '$1\u200b');

let pen: CanvasRenderingContext2D | null = null;
/** How wide a text is in the table's own font, at its usual size. */
export const widthOfText = (text: string, bold: boolean) => widthIn(getComputedStyle(document.body).fontFamily, bold ? 650 : 500, text);

/** How wide a text is in this font, at the usual size of a table. */
export function widthIn(family: string, weight: number, text: string): number {
  pen ??= document.createElement('canvas').getContext('2d')!;
  pen.font = `${weight} 12.5px ${family}`;
  return pen.measureText(text).width;
}

/** Wide enough for its figures, and for its name on this many lines: three, or two when that takes little. */
export function widthFor(name: string, { bold, words, folds, lines: most }: { bold: boolean; words?: boolean; folds?: boolean; lines?: number }, figures: string[]): number {
  if (words) return 150;
  const parts = breakable(name).split(/(?<=\s)|\u200b/).map((w) => widthOfText(w, bold));
  let room = Math.max(...parts);
  const lines = () => parts.reduce(([n, used], w) => (used + w > room ? [n + 1, w] : [n, used + w]), [1, 0])[0];
  while (lines() > (most ?? (room < 72 ? 2 : 3))) room += 4;
  // The figures of a year are always bold.
  const longest = figures.reduce((a, b) => (b.length > a.length ? b : a), '').replace(/\d/g, '0');
  return Math.ceil(Math.max(56, room + (folds ? 28 : 16), widthOfText(longest, true) + 17));
}
