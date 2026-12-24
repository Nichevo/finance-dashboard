/**
 * What the tool has itself for the cells of the sheet's planning and bank tabs. Other tabs look at those, and so does
 * the finance app, so they get the tool's own figures there.
 */
import { memoOf, rowMonth, type Book, type GoogleSheet, type Role, type Txn } from './book';
import { toSerial, weekStart } from './dates';
import { detailOver } from './detailTable';
import { budgetAt, figuresOf, type Figures } from './figures';
import { DATES, NUMBERS } from './googleSync';
import { worthsOf, type Worths } from './holdings';
import { isHolding } from './holdingValues';
import { googleNames } from './shape';
import { cellName } from './sheetFormula';
import { numberIn } from './sheetValues';
import { KINDS } from './statements';
import { catKey } from './text';

/** Nothing is null. Undefined is what only the sheet knows. */
export type Own = string | number | null | undefined;

/** Which column or month a cell of the planning tab is in, by its number. */
interface PlanPlaces {
  keyIn: Map<number, string>;
  /** The columns of holdings that have their forecasts somewhere else than their values. */
  aheadIn: Map<number, string>;
  /** Months, and years for their budgets. */
  whenIn: Map<number, string>;
}

const turned = (places: Record<string, number> = {}) => new Map(Object.entries(places).map(([what, n]) => [n, what]));
export const planPlaces = (place: GoogleSheet['plan']): PlanPlaces => ({ keyIn: turned(place?.columns), aheadIn: turned(place?.ahead), whenIn: turned(place?.rows) });

/** Whether the tool always has its own answer for this cell of the planning tab: a month of a column in the plan. */
export const isPlanned = ({ keyIn, aheadIn, whenIn }: PlanPlaces, row: number, col: number) => whenIn.get(row)?.length === 7 && keyIn.has(col) && !isHolding(keyIn.get(col)!) && !aheadIn.has(col);

/** The tool's figures by column of the planning tab, for a month, a whole year or the budget of a year. */
export function planCells(book: Book, f: Figures = figuresOf(book), w: Worths = worthsOf(book, f)): (col: number, is: 'month' | 'year' | 'budget', when: string) => Own {
  const place = book.google?.plan;
  const { keyIn, aheadIn } = planPlaces(place);
  const plan = new Map(book.plan.map((c) => [c.key, c]));
  const known = new Set(f.months);
  return (col, is, when) => {
    const ahead = aheadIn.get(col);
    if (ahead) return is === 'month' && when > w.last ? (w.at(when, ahead) ?? null) : undefined;
    const key = keyIn.get(col);
    if (key === undefined) return undefined;
    if (isHolding(key)) return is !== 'month' || (when > w.last && place?.ahead?.[key]) ? undefined : (w.at(when, key) ?? null);
    const c = plan.get(key);
    // A column that was taken out here has nothing any more.
    if (!c) return null;
    if (c.holds === 'words') return is === 'month' ? (book.words[when]?.[key] ?? null) : undefined;
    // The tool has no budgets for details, so those stay as they were.
    if (is === 'budget') return budgetAt(book, when, key) ?? (c.detail ? undefined : null);
    if (is === 'month') return known.has(when) ? (f.at(when, key) ?? null) : undefined;
    const months = f.months.filter((m) => m.startsWith(when));
    return months.length ? ((c.detail ? detailOver(f, months, c) : f.sum(months, key)) ?? null) : undefined;
  };
}

/** What a bank row has in a column of the sheet's table. */
function bankCell(t: Txn, role: Role, nameOf: (category: string) => string, memos: Map<string, string>): Own {
  if (role.startsWith('raw:')) {
    const i = Number(role.slice(4));
    const text = t.raw[i] ?? '';
    return (DATES[t.kind].includes(i) || NUMBERS[t.kind].includes(i) ? numberIn(text) : null) ?? (text || null);
  }
  const month = rowMonth(t);
  switch (role) {
    case 'category':
      return t.category ? nameOf(t.category) : null;
    case 'month':
      return toSerial(`${month}-01`);
    case 'year':
      return Number(month.slice(0, 4));
    case 'week':
      return toSerial(weekStart(t.date));
    case 'details':
      return memos.get(catKey(memoOf(t))) ?? null;
    case 'nzd':
      return t.category ? (t.nzd ?? 0) : 0;
    default:
      return undefined;
  }
}

/** Tells whether a cell is in one of the bank tables, from their first row to their last. */
export function bankTables(blocks: GoogleSheet['blocks'], rows: Txn[]): (row: number, col: number) => boolean {
  const tables = KINDS.flatMap((kind) => {
    const b = blocks[kind];
    const from = rows.reduce((n, r) => (r.kind === kind && r.sheetRow ? Math.min(n, r.sheetRow) : n), Infinity);
    return b ? [{ from, to: b.nextRow, first: b.first, end: b.first + b.roles.length }] : [];
  });
  return (row, col) => tables.some((t) => col >= t.first && col < t.end && row >= t.from && row < t.to);
}

/** The bank rows by where they stand in the sheet. */
function bankCells(book: Book): (row: number, col: number) => Own {
  const { blocks, doubles } = book.google!;
  const nameOf = googleNames(book.shape);
  const memos = new Map(book.memoRules.map((m) => [catKey(m.memo), nameOf(m.category)]));
  const tables = KINDS.flatMap((kind) => {
    const block = blocks[kind];
    if (!block) return [];
    let next = block.nextRow;
    const rows = new Map(book.rows.filter((r) => r.kind === kind).map((r) => [r.sheetRow ?? next++, r]));
    return [{ ...block, rows, twice: new Set(doubles.filter((d) => d.kind === kind).map((d) => d.row)) }];
  });
  return (row, col) => {
    const table = tables.find((b) => col >= b.first && col < b.first + b.roles.length);
    const t = table?.rows.get(row);
    if (t) return bankCell(t, table!.roles[col - table!.first], nameOf, memos);
    // A row that is there twice counts once.
    return table?.twice.has(row) ? null : undefined;
  };
}

/** Looks up a cell of the planning or the bank tab. */
export function ownCells(book: Book, f?: Figures, w?: Worths): (tab: string, row: number, col: number) => Own {
  const { google } = book;
  if (!google) return () => undefined;
  const { whenIn } = planPlaces(google.plan);
  const growth = new Map(Object.entries(google.plan?.growth ?? {}).map(([key, cell]) => [cell, book.holdings.find((h) => h.key === key)]));
  const plan = planCells(book, f, w);
  const bank = bankCells(book);
  return (tab, row, col) => {
    if (tab === google.tab) return bank(row, col);
    if (tab !== google.plan?.tab) return undefined;
    const grows = growth.get(cellName(row, col));
    if (grows) return grows.rate ?? null;
    const when = whenIn.get(row);
    return when && plan(col, when.length === 4 ? 'budget' : 'month', when);
  };
}
