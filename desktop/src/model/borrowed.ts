/**
 * Columns that one of the big tables shows from another one, such as what a loan comes to at the end of the month beside
 * what is left over in the plan. They stand with the columns that stay in view, and can only be changed in their own table.
 */
import type { Book, Detail } from './book';
import { addMonths } from './dates';
import { detailAt, detailBlocks, detailOver, type DetailColumn } from './detailTable';
import type { Figures } from './figures';
import { worthsOf, type Worths } from './holdings';
import { holdingAt, holdingBlocks, holdingColour, SHOWS, type HoldingColumn } from './holdingsTable';
import { fullName } from './planColumns';
import { blocksOf, cellAt, colourOf, sumAt, UNPLANNED, type TableColumn, type TableRow } from './planTable';

/** The tables that have columns for each other, as their screens are called. */
export type Table = 'planning' | 'holdings' | 'breakdowns';
export const TABLES: Record<Table, string> = { planning: 'Planning', holdings: 'Holdings', breakdowns: 'Breakdowns' };

export interface Borrowed {
  /** Its key among the kept columns of the other table. */
  key: string;
  from: Table;
  /** Its key in its own table. */
  own: string;
  /** The block that it stands in there. */
  block: string;
  /** What it is about, and which figure of that when there are more. */
  about: string;
  figure?: string;
  /** Both together. */
  name: string;
  /** What its figures are. */
  as: 'money' | 'percent' | 'rate' | Detail;
  total: boolean;
  /** The colour of its block there. */
  colour: string;
  /** The key that formulas know it by, when they can look at it. */
  formula?: string;
  /** The figure in a row for a month or a year. */
  at: (row: TableRow) => number | undefined;
  /** The figure for some months together. For what something is worth, that is what it is worth at the end of them. */
  over: (months: string[]) => number | undefined;
  /** The column itself, and what it is worked out with. */
  its: { is: 'holding'; w: Worths; column: HoldingColumn } | { is: 'plan'; column: TableColumn } | { is: 'detail'; column: DetailColumn };
}

const MARK = '@ ';
export const borrowedKey = (from: Table, own: string) => `${MARK}${from} ${own}`;
export const isBorrowed = (key: string) => key.startsWith(MARK);

const isTime = (row: TableRow) => row.is === 'month' || row.is === 'year';
const all = { folded: new Set<string>(), hidden: new Map(), all: true };

type Parts = Omit<Borrowed, 'key' | 'name'>;
const borrow = (b: Parts): Borrowed => ({ ...b, key: borrowedKey(b.from, b.own), name: b.figure ? `${b.about}, ${b.figure}` : b.about, at: (row) => (isTime(row) ? b.at(row) : undefined) });

const FIGURES = { worth: undefined, paid: 'paid in', gain: 'gain', rate: 'return' } as const;

function fromHoldings(book: Book, w: Worths): Borrowed[] {
  return holdingBlocks(book, w, { ...all, shows: SHOWS, months: [] }).flatMap((b) =>
    b.columns.map((column) => {
      const { is, show, of } = column;
      const figure = is !== 'one' && is !== 'total' ? undefined : show === 'rate' && column.earns === 'costs' ? 'cost' : FIGURES[show];
      const over = (months: string[]) => {
        const last = months.at(-1);
        if (!last) return undefined;
        const from = addMonths(months[0], -1);
        if (is === 'added') return column.sums.added(from, last);
        if (is === 'growth') return column.sums.growth(from, last);
        return holdingAt(w, { is: 'month', when: last, ahead: last > w.last }, column).n;
      };
      return borrow({
        from: 'holdings', own: column.id, block: b.name, figure,
        // Away from its block, a name has to say what it is about.
        about: is === 'one' && b.key.startsWith('apart') ? `${column.name} (${b.name})` : column.name,
        as: show === 'rate' || is === 'return' ? 'percent' : of[0]?.is === 'rate' ? 'rate' : 'money',
        total: is !== 'one', colour: holdingColour(b), at: (row) => holdingAt(w, row, column).n, over, its: { is: 'holding', w, column },
        ...(is === 'one' && show === 'worth' ? { formula: column.key } : {}),
      });
    }),
  );
}

function fromPlan(book: Book, f: Figures): Borrowed[] {
  const blocks = blocksOf(book, f, { ...all, months: f.months });
  return blocks.flatMap((b, i) =>
    b.key === UNPLANNED ? [] : b.columns.filter((c) => !c.words).map((column) =>
      borrow({
        from: 'planning', own: column.key, block: b.name, about: column.name, as: column.measure?.as === 'share' ? 'percent' : 'money', total: column.total, colour: colourOf(blocks, i),
        at: (row) => cellAt(book, f, row, column), over: (months) => sumAt(f, months, column), its: { is: 'plan', column }, ...(column.measure ? {} : { formula: column.key }),
      }),
    ),
  );
}

function fromBreakdowns(book: Book, f: Figures): Borrowed[] {
  return detailBlocks(book, all).flatMap((b) =>
    b.columns.flatMap((column) =>
      !column.detail || column.words ? [] : borrow({
        from: 'breakdowns', own: column.key, block: b.name, about: fullName(book.plan, book.plan.find((c) => c.key === column.key)!), as: column.detail, total: false, colour: b.colour,
        at: (row) => detailAt(f, row, column), over: (months) => detailOver(f, months, column), its: { is: 'detail', column }, formula: column.key,
      }),
    ),
  );
}

/** Every column of a table that another one can show, also the ones that are hidden there. */
export const columnsIn = (from: Table, book: Book, f: Figures): Borrowed[] =>
  from === 'holdings' ? fromHoldings(book, worthsOf(book, f)) : from === 'planning' ? fromPlan(book, f) : fromBreakdowns(book, f);

/** The ones among these kept columns that come from another table. */
export function borrowedIn(kept: string[], book: Book, f: Figures): Borrowed[] {
  const wanted = new Set(kept.filter(isBorrowed));
  const tables = (Object.keys(TABLES) as Table[]).filter((t) => [...wanted].some((key) => key.startsWith(borrowedKey(t, ''))));
  return tables.flatMap((t) => columnsIn(t, book, f).filter((b) => wanted.has(b.key)));
}

/** As a column of the planning table or of the breakdowns. */
export const asColumn = (from: Borrowed): TableColumn => ({
  key: from.key, name: from.name, heading: from.name, block: 0, depth: 0, total: from.total, words: false, income: false, uncounted: false, colour: from.colour, from,
});

/** As a column of the holdings table. */
export const asHolding = (from: Borrowed): HoldingColumn => ({
  id: `worth ${from.key}`, key: from.key, name: from.name, show: 'worth', leads: true, heading: from.name, is: 'other', of: [],
  sums: { worth: () => undefined, added: () => 0, growth: () => 0, earned: () => undefined }, colour: from.colour, from,
});
