/**
 * Where cell values come from. The app only ever asks for ranges, so the same
 * loading code runs against Google Sheets and against the made-up sample grid.
 */
import { parseRange } from './a1';

export type Grid = string[][];
export type Dimension = 'ROWS' | 'COLUMNS';

export interface SheetSource {
  /** Returns one grid per range, in order. Missing tabs come back as empty grids. */
  batchGet(ranges: string[], dimension: Dimension): Promise<Grid[]>;
  /** Tab names in the spreadsheet. */
  tabs(): Promise<string[]>;
}

function trimTrailing(rows: Grid): Grid {
  const out = rows.map((r) => {
    let end = r.length;
    while (end > 0 && (r[end - 1] ?? '') === '') end--;
    return r.slice(0, end);
  });
  let end = out.length;
  while (end > 0 && out[end - 1].length === 0) end--;
  return out.slice(0, end);
}

/** Cuts a range out of a full tab grid, the way the Sheets API would return it. */
export function sliceGrid(grid: Grid, range: string, dimension: Dimension): Grid {
  const { c0 = 0, c1, r0 = 0, r1 } = parseRange(range);
  const width = Math.max(0, ...grid.map((r) => r.length));
  const lastC = Math.min(c1 ?? width - 1, width - 1);
  const lastR = Math.min(r1 ?? grid.length - 1, grid.length - 1);
  const rows: Grid = [];
  for (let r = r0; r <= lastR; r++) {
    const row: string[] = [];
    for (let c = c0; c <= lastC; c++) row.push(grid[r]?.[c] ?? '');
    rows.push(row);
  }
  if (dimension === 'ROWS') return trimTrailing(rows);
  const cols: Grid = [];
  for (let c = 0; c <= lastC - c0; c++) cols.push(rows.map((r) => r[c] ?? ''));
  return trimTrailing(cols);
}

/** A source backed by in-memory grids (used for the sample data and tests). */
export function gridSource(book: Record<string, Grid>): SheetSource {
  return {
    async tabs() {
      return Object.keys(book);
    },
    async batchGet(ranges, dimension) {
      return ranges.map((range) => {
        const grid = book[parseRange(range).tab];
        return grid ? sliceGrid(grid, range, dimension) : [];
      });
    },
  };
}
