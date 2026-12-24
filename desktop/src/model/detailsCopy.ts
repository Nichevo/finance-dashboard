/** What is behind the plan's figures, in the spreadsheet copy: the same months in the same rows as the planning tab. */
import type { Book, Detail } from './book';
import { BREAKDOWNS, heads, layout, monthCell, placed, startOf, type FormulaOf, type Placed } from './copyParts';
import { detailBlocks, detailColour, type DetailColumn } from './detailTable';
import type { Figures } from './figures';
import type { OutCell, OutTab } from './makeXlsx';
import type { Hidden } from './planHide';

/** Every column of the table, with everything open. The hidden ones are there as well, folded away. */
export function detailColumns(book: Book, hidden: Hidden): Placed<DetailColumn>[] {
  const blocks = detailBlocks(book, { folded: new Set(), hidden, all: true });
  return placed(blocks, (n) => detailColour(blocks, n));
}

/** How a sheet writes figures like these. */
export function formatOf({ sign, digits }: Detail): string {
  const decimals = digits ? `.${'0'.repeat(digits)}` : '';
  return sign === '%' ? `0${decimals}%` : `${sign === '$' ? '"$"' : ''}#,##0${decimals}`;
}

/** `atPlanning` gives the cell with a column's own figure. */
export function breakdownsTab(book: Book, figures: Figures, columns: Placed<DetailColumn>[], formulaOf: FormulaOf, atPlanning: (key: string, month: string) => string | undefined): OutTab {
  const cell = (c: Placed<DetailColumn>, m: string): OutCell | undefined => {
    if (c.words) return { v: book.words[m]?.[c.key] };
    const v = figures.at(m, c.key);
    if (!c.detail) return { v: v ?? 0, f: atPlanning(c.key, m), look: 'sum', fill: c.fills[1] };
    const [entry, format] = [book.entered[m]?.[c.key], formatOf(c.detail)];
    const f = typeof entry === 'string' ? formulaOf(BREAKDOWNS, c.key, m, entry) : undefined;
    if (f) return { v, f, look: 'total', format };
    return v === undefined ? undefined : { v, look: 'typed', format };
  };
  return {
    name: BREAKDOWNS,
    ...layout(columns, startOf(figures.months, figures.over), (c) => (c.detail || c.words ? 1 : 0)),
    rows: [...heads('Month', columns), ...figures.months.map((m) => [monthCell(m, figures.over), ...columns.map((c) => cell(c, m))])],
  };
}
