/** Which cells of a big table are chosen, and keeping them in view. */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Cell, GridHandle, Selection } from './Grid';

/** A cell by what it is and not by where it stands, because rows and columns come and go. */
export interface Spot {
  row: { is: string; when: string };
  key: string;
}

/** A column in a month, or in a year ("2027"), to go to in another table. */
export interface Place {
  when: string;
  key: string;
}

interface Options {
  grid: RefObject<GridHandle | null>;
  rows: Spot['row'][];
  columns: { key: string }[];
  /** The cell that is chosen at first. The table opens on its row, and does that again when one of `again` changes. */
  start: Cell;
  again: unknown[];
  /** Where it opens instead, for someone who comes from another table. */
  first?: Place;
  /** What a column is in when it folded away. */
  headOf: (key: string) => string | undefined;
}

export function useChosen({ grid, rows, columns, start, again, first, headOf }: Options) {
  const [spots, setSpots] = useState<{ at: Spot; to: Spot } | null>(() => {
    if (!first) return null;
    const spot = { row: { is: first.when.length === 4 ? 'year' : 'month', when: first.when }, key: first.key };
    return { at: spot, to: spot };
  });
  /** Set when the chosen cell has to be scrolled to, once it is there: just into view, with what comes under it, or with the columns that are in it as well. */
  const follow = useRef<'just' | 'well' | 'all' | null>(first ? 'all' : null);
  const cellOf = ({ row, key }: Spot): Cell => {
    const same = rows.findIndex((r) => r.is === row.is && r.when === row.when);
    // A month that folded away is in the row for its year.
    const r = same >= 0 ? same : rows.findIndex((x) => x.is === 'year' && x.when === row.when.slice(0, 4));
    let k: string | undefined = key;
    while (k && !columns.some((c) => c.key === k)) k = headOf(k);
    return { row: r < 0 ? start.row : r, col: Math.max(0, columns.findIndex((c) => c.key === k)) };
  };
  const chosen: Selection = spots ? { at: cellOf(spots.at), to: cellOf(spots.to) } : { at: start, to: start };
  const spotOf = (c: Cell): Spot => ({ row: rows[c.row], key: columns[c.col].key });
  useLayoutEffect(() => grid.current?.show(start.row), again); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const { row, col } = chosen.at;
    if (follow.current && follow.current !== 'just') grid.current?.show(row);
    if (follow.current === 'all') grid.current?.reveal({ row, col: Math.max(col, columns.findLastIndex((c) => headOf(c.key) === columns[col]?.key)) });
    if (follow.current) grid.current?.reveal(chosen.at);
    follow.current = null;
  });
  return {
    chosen,
    choose: (s: Selection) => setSpots({ at: spotOf(s.at), to: spotOf(s.to) }),
    /** Keeps the chosen cell in view when other columns come beside it. */
    stay: () => {
      if (spots) follow.current = 'just';
    },
    /** Chooses another cell, which can be one that comes with the next change, and scrolls to it. */
    goTo: (to: Partial<Spot>, how: 'just' | 'well' = 'just') => {
      const spot = { ...spotOf(chosen.at), ...to };
      setSpots({ at: spot, to: spot });
      follow.current = how;
    },
    /** Back to the row that the table opens on. */
    goBack: () => {
      const at = { row: start.row, col: chosen.at.col };
      grid.current?.show(at.row);
      grid.current?.focus();
      setSpots({ at: spotOf(at), to: spotOf(at) });
    },
  };
}
