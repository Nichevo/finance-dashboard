/**
 * The planning table: months going down with a total for each year, and the planning tab's columns across in blocks.
 * A block is a total with its parts behind it, and folds away to the total alone.
 */
import type { Book, PlanColumn } from './book';
import { addMonths, monthRange } from './dates';
import { budgetAt, type Figures } from './figures';
import { headsOf, moneyIn } from './planColumns';
import { unplanned } from './totals';
import { catKey } from './text';

export interface TableColumn {
  key: string;
  name: string;
  /** Its colour goes by the block it is in. */
  block: number;
  /** How far down it is folded: 0 for a block's own total and for columns that have none. */
  depth: number;
  total: boolean;
  words: boolean;
  /** Whether more is better, as with income. */
  income: boolean;
  /** Whether the columns under it are in view. Missing when there are none. */
  open?: boolean;
  /** Whether no total counts it. */
  uncounted: boolean;
}

export interface Block {
  key: string;
  name: string;
  /** Its first column is its total, so it can fold away behind it. */
  folds: boolean;
  open: boolean;
  columns: TableColumn[];
}

export const TOTALS = 'totals';
export const INCOME = 'income';
export const OTHER = 'other';
/** Categories without a column in the planning tab, so no total counts them. */
export const UNPLANNED = 'unplanned';

/** Blocks take turns in these colours. */
const COLOURS = 11;
/** A group that is a block of its own. */
export const isGroup = (b: Block) => b.folds && b.key !== TOTALS;

/** The colour of a block: "c0" to "c10" for groups, "income", or "grey" for the others. */
export function colourOf(blocks: Block[], i: number): string {
  if (blocks[i].key === INCOME) return 'income';
  return isGroup(blocks[i]) ? `c${blocks.slice(0, i).filter(isGroup).length % COLOURS}` : 'grey';
}

export interface TableOptions {
  /** Totals that are folded, and TOTALS for the block with the overall ones. */
  folded: ReadonlySet<string>;
  /** The months that are shown. Columns with nothing in them are left out, unless they are new or `empty` is set. */
  months: string[];
  empty?: boolean;
}

/** The columns in view, block by block. */
export function blocksOf(book: Book, f: Figures, { folded, months, empty }: TableOptions): Block[] {
  const { plan } = book;
  const heads = headsOf(plan);
  const income = moneyIn(plan);
  const byKey = new Map(plan.map((c) => [c.key, c]));
  const counted = new Set(plan.flatMap((c) => [...(c.adds ?? []), ...(c.takes ?? [])]));
  const below = new Map<string, PlanColumn[]>();
  for (const c of plan) if (c.under && byKey.has(c.under)) below.set(c.under, [...(below.get(c.under) ?? []), c]);
  const mine = new Set(book.shape?.added.map((c) => c.key));
  const isUsed = (c: PlanColumn): boolean =>
    empty || mine.has(c.key) || months.some((m) => (c.holds === 'words' ? book.words[m]?.[c.key] : Math.abs(f.at(m, c.key) ?? 0) >= 0.005)) || (below.get(c.key) ?? []).some(isUsed);

  const blocks: Block[] = [];
  const add = (key: string, name: string, columns: PlanColumn[], folds: boolean) => {
    const block: Block = { key, name, folds, open: !folds || !folded.has(key), columns: [] };
    const put = (c: PlanColumn, depth: number) => {
      const parts = (below.get(c.key) ?? []).filter(isUsed);
      const open = parts.length ? !folded.has(c.key) : undefined;
      const head = byKey.get(c.under ?? '');
      block.columns.push({
        key: c.key, name: c.name, block: blocks.length, depth, total: c.holds === 'total', words: c.holds === 'words', income: income.has(c.key),
        uncounted: c.holds !== 'words' && (head && heads.has(head.key) ? !head.adds!.includes(c.key) : c.holds !== 'total' && !counted.has(c.key)),
        ...(open === undefined ? {} : { open }),
      });
      if (open) for (const p of parts) put(p, depth + 1);
    };
    for (const c of folds && !block.open ? columns.slice(0, 1) : columns) if (isUsed(c)) put(c, 0);
    if (block.columns.length) blocks.push(block);
  };
  const loose = plan.filter((c) => !c.under && !heads.has(c.key));
  add(TOTALS, 'Totals', loose.filter((c) => c.holds === 'total'), true);
  add(INCOME, 'Income', loose.filter((c) => c.holds !== 'total' && c.income), false);
  for (const c of plan) if (heads.has(c.key) && !c.under) add(c.key, c.name, [c], true);
  add(OTHER, 'Other', loose.filter((c) => c.holds !== 'total' && !c.income), false);
  add(UNPLANNED, 'Not in totals', unplanned(book, months).map((o) => ({ key: catKey(o.name), name: o.name, income: false })), false);
  return blocks;
}

export type TableRow =
  | { is: 'month'; when: string; ahead: boolean }
  /** A year's total, its budget, and what is left of that. */
  | { is: 'year' | 'budget' | 'left'; when: string };

export interface RowOptions {
  /** From January of this year on. */
  from: string;
  /** Years that are folded to their total. */
  folded: ReadonlySet<string>;
  /**
   * Whether years that are open have a row with their total, and whether there are rows for budgets. This year and the
   * next one have a row for that before there is anything in it, and other years once they have one.
   */
  totals: boolean;
  budgets: boolean;
}

export function rowsFrom(book: Book, f: Figures, { from, folded, totals, budgets }: RowOptions): TableRow[] {
  const rows: TableRow[] = [];
  const months = f.months.filter((m) => m >= from);
  const thisYear = Number(addMonths(f.over, 1).slice(0, 4));
  months.forEach((when, i) => {
    const y = when.slice(0, 4);
    if (!folded.has(y)) rows.push({ is: 'month', when, ahead: when > f.over });
    if (months[i + 1]?.startsWith(y)) return;
    if (totals || folded.has(y)) rows.push({ is: 'year', when: y });
    if (budgets && (book.entered[y] || Number(y) === thisYear || Number(y) === thisYear + 1)) rows.push({ is: 'budget', when: y });
    if (budgets && book.entered[y]) rows.push({ is: 'left', when: y });
  });
  return rows;
}

export const yearsOf = (f: Figures) => [...new Set(f.months.map((m) => m.slice(0, 4)))];

/** The last twelve months that are over, and the next twelve. */
export const lastTwelve = (f: Figures) => (f.over ? monthRange(addMonths(f.over, -11), f.over) : []);
export const nextTwelve = (f: Figures) => (f.over ? monthRange(addMonths(f.over, 1), addMonths(f.over, 12)) : []);

/** The figure in a cell. Undefined when it is empty. */
export function cellAt(book: Book, f: Figures, row: TableRow, c: { key: string; income: boolean }): number | undefined {
  if (row.is === 'month') return f.at(row.when, c.key);
  const year = () => f.sum(f.months.filter((m) => m.startsWith(row.when)), c.key);
  if (row.is === 'year') return year();
  const budget = budgetAt(book, row.when, c.key);
  return row.is === 'budget' || budget === undefined ? budget : (budget - year()) * (c.income ? -1 : 1);
}
