/**
 * The planning table: months going down with a total for each year, and the planning tab's columns across in blocks.
 * A block is a total with its parts behind it, and folds away to the total alone.
 */
import type { Book, PlanColumn } from './book';
import { asColumn, type Borrowed } from './borrowed';
import { addMonths, monthRange } from './dates';
import { budgetAt, type Figures } from './figures';
import { measureAt, measureName, measureOver, measuresOf, type Measure } from './measures';
import { headsOf, incomeTotal, mainOf, moneyIn, typesOf } from './planColumns';
import type { Hidden, Why } from './planHide';
import { unplanned } from './totals';
import { catKey } from './text';

export interface TableColumn {
  key: string;
  name: string;
  /** What it says over the column: shorter than its name when the block around it says the rest. */
  heading: string;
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
  /** Why it is hidden, when it is in view all the same. */
  hidden?: Why;
  /** Hidden columns that this total counts, when they have something in the months that are shown. */
  also?: string[];
  /** Set when it is kept in view: the colour of the block that it comes from. */
  colour?: string;
  /** Set when it isn't in the plan, but worked out from a column that is. `income` is the key of the total of all income. */
  measure?: Measure & { income?: string };
  /** Set when it is a column of another table, which is kept in view here as well. */
  from?: Borrowed;
}

export interface Block {
  key: string;
  name: string;
  /** Its first column is its total, so it can fold away behind it. */
  folds: boolean;
  open: boolean;
  /** Which group it is, counted from 0, for its colour. */
  nth?: number;
  columns: TableColumn[];
}

/** The columns that stay in view, taken out of their own blocks. */
export const KEPT = 'kept';
export const TOTALS = 'totals';
export const MEASURES = 'measures';
export const TYPES = 'types';
export const INCOME = 'income';
export const OTHER = 'other';
/** Categories without a column in the planning tab, so no total counts them. */
export const UNPLANNED = 'unplanned';

/** Blocks take turns in these colours. */
export const COLOURS = 11;
/** A group that is a block of its own. */
export const isGroup = (b: Block) => b.folds && b.key !== TOTALS && b.key !== MEASURES;

/** The colour of a block: "c0" to "c10" for groups, "income", or "grey" for the others. */
export function colourOf(blocks: Block[], i: number): string {
  if (blocks[i].key === INCOME) return 'income';
  return isGroup(blocks[i]) ? `c${blocks[i].nth! % COLOURS}` : 'grey';
}

/** Expense types without the start that they share, so that "Expenses - Needs" and "Expenses - Wants" are Needs and Wants. */
function shortNames(names: string[]): Map<string, string> {
  return new Map(names.map((name) => {
    const starts = [...name.matchAll(/\s*[-–:]\s+/g)].map((m) => name.slice(0, m.index + m[0].length));
    const shared = starts.find((s) => s.length < name.length && names.some((other) => other !== name && other.startsWith(s)));
    return [name, name.slice(shared?.length ?? 0)];
  }));
}

/** By key, the expense type that another one is a part of, going by their names: "Needs, one-off" is a part of "Needs". */
export function typesWithin(types: Pick<PlanColumn, 'key' | 'name'>[]): Map<string, string> {
  const isIn = (name: string, whole: string) => name.length > whole.length && name.toLowerCase().startsWith(whole.toLowerCase()) && !/^[\p{L}\d]/u.test(name.slice(whole.length));
  return new Map(types.flatMap((t) => {
    const whole = types.filter((o) => isIn(t.name, o.name)).sort((a, b) => b.name.length - a.name.length)[0];
    return whole ? [[t.key, whole.key]] : [];
  }));
}

export interface TableOptions {
  /** Totals that are folded, and TOTALS for the block with the overall ones. */
  folded: ReadonlySet<string>;
  /** The months that are shown. */
  months: string[];
  hidden?: Hidden;
  /** Whether the hidden columns are in view as well. */
  all?: boolean;
  /** Columns that come first, in a block of their own, in this order. */
  kept?: string[];
  /** The ones of those that come from another table. */
  borrowed?: Borrowed[];
}

/** The columns in view, block by block. */
export function blocksOf(book: Book, f: Figures, { folded, months, hidden = new Map(), all, kept = [], borrowed = [] }: TableOptions): Block[] {
  const plan = mainOf(book.plan);
  const heads = headsOf(plan);
  const income = moneyIn(plan);
  const types = typesOf(plan);
  const byKey = new Map(plan.map((c) => [c.key, c]));
  const counted = new Set(plan.flatMap((c) => [...(c.adds ?? []), ...(c.takes ?? [])]));
  // Expense types stand in a block of their own, one inside another when their names say so.
  const under = new Map([...plan.map((c) => [c.key, c.under] as const), ...types.map((t) => [t.key, undefined] as const), ...typesWithin(types)]);
  const below = new Map<string, PlanColumn[]>();
  for (const c of plan) {
    const whole = under.get(c.key);
    if (whole && byKey.has(whole)) below.set(whole, [...(below.get(whole) ?? []), c]);
  }
  const short = shortNames(types.map((t) => t.name));
  const isShown = (c: { key: string }) => all || !hidden.has(c.key);
  const familyOf = (c: PlanColumn): PlanColumn[] => (below.get(c.key) ?? []).flatMap((p) => [p, ...familyOf(p)]);
  const hasSome = (c: PlanColumn) => c.holds !== 'total' && c.holds !== 'words' && months.some((m) => Math.abs(f.at(m, c.key) ?? 0) >= 0.005);

  const blocks: Block[] = kept.length ? [{ key: KEPT, name: 'Fixed', folds: false, open: true, columns: [] }] : [];
  const isKept = new Set(kept);
  const taken = new Map<string, TableColumn>(borrowed.map((b) => [b.key, asColumn(b)]));
  let groups = 0;
  const add = (key: string, name: string, columns: PlanColumn[], folds: boolean) => {
    const block: Block = { key, name, folds, open: !folds || !folded.has(key), columns: [] };
    if (isGroup(block)) block.nth = groups;
    const partsOf = (c: PlanColumn) => (below.get(c.key) ?? []).filter(isShown);
    const columnOf = (c: PlanColumn, depth: number): TableColumn => {
      const parts = partsOf(c);
      const open = parts.length ? !folded.has(c.key) : undefined;
      const head = byKey.get(under.get(c.key) ?? '');
      const also = heads.has(c.key) && !all ? familyOf(c).filter((p) => hidden.has(p.key) && hasSome(p)).map((p) => p.name) : [];
      const why = hidden.get(c.key);
      return {
        key: c.key, name: c.name, heading: heads.has(c.key) && !depth && block.open && !isKept.has(c.key) ? 'Total' : (short.get(c.name) ?? c.name),
        block: blocks.length, depth, total: c.holds === 'total', words: c.holds === 'words', income: income.has(c.key),
        uncounted: c.holds !== 'words' && (head && heads.has(head.key) ? !head.adds!.includes(c.key) : c.holds !== 'total' && !counted.has(c.key)),
        ...(open === undefined ? {} : { open }), ...(why ? { hidden: why } : {}), ...(also.length ? { also } : {}),
      };
    };
    const put = (c: PlanColumn, depth: number) => {
      if (!isKept.has(c.key)) block.columns.push(columnOf(c, depth));
      if (!folded.has(c.key)) for (const p of partsOf(c)) put(p, depth + 1);
    };
    // What is kept in view stays there when its group folds away.
    const take = (c: PlanColumn, depth: number) => {
      if (isKept.has(c.key)) taken.set(c.key, { ...columnOf(c, depth), block: 0, colour: colourOf([block], 0) });
      for (const p of partsOf(c)) take(p, depth + 1);
    };
    const some = columns.filter(isShown);
    for (const c of some) take(c, 0);
    for (const c of block.open ? some : some.filter((c) => !isKept.has(c.key)).slice(0, 1)) put(c, 0);
    if (block.columns.length) blocks.push(block);
    // A group that is only its kept total still has its colour, so the others don't change theirs.
    if (some.length && isGroup(block)) groups++;
  };
  const loose = plan.filter((c) => !under.get(c.key) && !heads.has(c.key));
  add(TOTALS, 'Totals', loose.filter((c) => c.holds === 'total' && !types.includes(c)), true);
  const measures = measuresOf(book).map((m): TableColumn => {
    const name = measureName(m, byKey.get(m.of)!.name);
    return {
      key: `% ${m.as} ${m.months} ${m.of}`, name, heading: name, block: blocks.length, depth: 0, total: true, words: false, income: income.has(m.of),
      uncounted: false, measure: { ...m, income: m.as === 'share' ? incomeTotal(plan)?.key : undefined },
    };
  });
  for (const m of measures) if (isKept.has(m.key)) taken.set(m.key, { ...m, block: 0, colour: 'grey' });
  const open = !folded.has(MEASURES);
  const others = measures.filter((m) => !isKept.has(m.key));
  if (others.length) blocks.push({ key: MEASURES, name: 'Percentages and averages', folds: true, open, columns: open ? others : others.slice(0, 1) });
  add(TYPES, 'Expense types', loose.filter((c) => types.includes(c)), false);
  add(INCOME, 'Income', loose.filter((c) => c.holds !== 'total' && c.income), false);
  for (const c of plan) if (heads.has(c.key) && !c.under) add(c.key, c.name, [c], true);
  add(OTHER, 'Other', loose.filter((c) => c.holds !== 'total' && !c.income), false);
  add(UNPLANNED, 'Not in totals', unplanned(book, months).map((o) => ({ key: catKey(o.name), name: o.name, income: false })), false);
  if (!kept.length) return blocks;
  blocks[0].columns = kept.flatMap((key) => taken.get(key) ?? []);
  if (blocks[0].columns.length) return blocks;
  return blocksOf(book, f, { folded, months, hidden, all });
}

export type TableRow =
  | { is: 'month'; when: string; ahead: boolean }
  /** A year's total, its budget, and what is left of that. */
  | { is: 'year' | 'budget' | 'left'; when: string }
  /** The line between what happened and the forecasts, with the first month behind it. */
  | { is: 'now'; when: string };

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

/** The months of a table, and the last one that isn't a forecast. */
type Span = Pick<Figures, 'months' | 'over'>;

/** Whether a row is about what happened, about forecasts, or about both, as this year is. */
export function timeOf(f: Span, row: TableRow): 'past' | 'ahead' | 'both' {
  if (row.is === 'month') return row.ahead ? 'ahead' : 'past';
  const months = f.months.filter((m) => m.startsWith(row.when));
  return months.every((m) => m > f.over) ? 'ahead' : months.every((m) => m <= f.over) ? 'past' : 'both';
}

export function rowsFrom(book: Pick<Book, 'entered'>, f: Span, { from, folded, totals, budgets }: RowOptions): TableRow[] {
  const rows: TableRow[] = [];
  const months = f.months.filter((m) => m >= from);
  const thisYear = Number(addMonths(f.over, 1).slice(0, 4));
  let someAhead = false;
  const add = (row: TableRow, first: string) => {
    const isAhead = timeOf(f, row) === 'ahead';
    if (isAhead && !someAhead && rows.length) rows.push({ is: 'now', when: first });
    someAhead ||= isAhead;
    rows.push(row);
  };
  months.forEach((when, i) => {
    const y = when.slice(0, 4);
    if (!folded.has(y)) add({ is: 'month', when, ahead: when > f.over }, when);
    if (months[i + 1]?.startsWith(y)) return;
    if (totals || folded.has(y)) add({ is: 'year', when: y }, `${y}-01`);
    if (budgets && (book.entered[y] || Number(y) === thisYear || Number(y) === thisYear + 1)) rows.push({ is: 'budget', when: y });
    if (budgets && book.entered[y]) rows.push({ is: 'left', when: y });
  });
  return rows;
}

export const yearsOf = (f: Pick<Figures, 'months'>) => [...new Set(f.months.map((m) => m.slice(0, 4)))];

/** The last twelve months that are over, and the next twelve. */
export const lastTwelve = (f: Figures) => (f.over ? monthRange(addMonths(f.over, -11), f.over) : []);
export const nextTwelve = (f: Figures) => (f.over ? monthRange(addMonths(f.over, 1), addMonths(f.over, 12)) : []);

type Cell = Pick<TableColumn, 'key' | 'income' | 'measure' | 'from'>;

/** The figure in a cell. Undefined when it is empty. */
export function cellAt(book: Book, f: Figures, row: TableRow, c: Cell): number | undefined {
  if (row.is === 'now') return undefined;
  if (c.from) return c.from.at(row);
  if (c.measure) return measureAt(book, f, row, c.measure, c.measure.income);
  if (row.is === 'month') return f.at(row.when, c.key);
  const year = () => f.sum(f.months.filter((m) => m.startsWith(row.when)), c.key);
  if (row.is === 'year') return year();
  const budget = budgetAt(book, row.when, c.key);
  return row.is === 'budget' || budget === undefined ? budget : (budget - year()) * (c.income ? -1 : 1);
}

/** The figure for some months together. */
export const sumAt = (f: Figures, months: string[], c: Cell): number | undefined => (c.from ? c.from.over(months) : c.measure ? measureOver(c.measure, f, months, c.measure.income) : f.sum(months, c.key));
