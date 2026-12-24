/** Checks the tool against the Google sheet: every planning figure that both of them work out. */
import { rowMonth, spent, type Book, type Detail, type Txn } from './book';
import { lookedAt } from './entry';
import { figuresOf } from './figures';
import type { GoogleCopy } from './googleCopy';
import { worthsOf } from './holdings';
import { fullName } from './planColumns';
import type { SheetFigure } from './planTab';
import { addUp, bankTotal } from './totals';
import { catKey } from './text';
import { colLetters } from './xlsx';

export interface Difference {
  /** The planning cell, such as "EG201". */
  cell: string;
  name: string;
  month: string;
  /** Null when the cell is empty. */
  google: number | null;
  tool: number;
  /** How its column has its figures, when that isn't as money. */
  detail?: Detail;
  /** Google rows counted twice, when they are the whole difference. */
  doubledRows?: number[];
  /** Set when the whole difference is money paid by card, which the sheet counts as money in. */
  paidByCard?: boolean;
  /** Set when its formula isn't the one that the other months of its column have: a cell with that one, to copy. */
  odd?: string;
  /** Set when it only differs because something does that it adds up, or looks back at. */
  follows?: boolean;
}

export interface MonthCheck {
  month: string;
  checked: number;
  differences: Difference[];
}

export interface Comparison {
  /** Newest month first. */
  months: MonthCheck[];
  /** Cells with a formula the tool can't follow, so they weren't compared. */
  unread: string[];
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
/** The same for what can be a price or a rate, where a small difference matters. */
const sameDetail = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

/** The rows Google counts a second time, by category and month. */
function doubledRows(copy: GoogleCopy, book: Book): Map<string, Txn[]> {
  const byId = new Map(book.rows.map((r) => [r.id, r]));
  const out = new Map<string, Txn[]>();
  for (const d of copy.doubles) {
    const r = byId.get(d.id);
    if (!r?.category) continue;
    const k = `${catKey(r.category)}|${rowMonth(r)}`;
    out.set(k, [...(out.get(k) ?? []), { ...r, sheetRow: d.row }]);
  }
  return out;
}

/** `book` has only what the copy has in it, so that what isn't in Google yet makes no difference. */
export function compareWithGoogle(book: Book, copy: GoogleCopy): Comparison {
  const totals = addUp(book.rows);
  const figures = figuresOf(book, totals);
  const doubled = doubledRows(copy, book);
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  const worths = worthsOf(book, figures);
  const holdings = new Map(book.holdings.map((h) => [h.key, h]));
  const { columns: places = {}, ahead = {} } = copy.planning.place ?? {};
  const months = new Map<string, MonthCheck>();
  /** By column, the first row with something that the tool has otherwise, or couldn't read. */
  const firstOff = new Map<string, number>();
  const placeOf = (cell: string): [string, number] => [cell.replace(/\d+/, ''), Number(cell.replace(/\D+/, ''))];
  const isOff = (cell: string) => {
    const [column, row] = placeOf(cell);
    if (row < (firstOff.get(column) ?? Infinity)) firstOff.set(column, row);
  };
  copy.planning.unread.forEach(isOff);
  /** Whether something that a figure looks at is off, up to so many months ago. */
  const isAnyOff = (key: string, row: number) => [places[key], ahead[key]].some((c) => c !== undefined && row >= (firstOff.get(colLetters(c)) ?? Infinity));
  /**
   * Whether a figure looks at something that is off: higher up in its own column, in others that its formula looks at,
   * or in the ones that a holding is paid from.
   */
  const looksAtOff = (f: SheetFigure) => {
    const [column, row] = placeOf(f.cell);
    if (lookedAt((f.of ? book.entered : book.extra)[f.month]?.[f.key] ?? 0).some((x) => x.of !== null && isAnyOff(x.of, row - x.to))) return true;
    return !!f.of && (row > (firstOff.get(column) ?? Infinity) || (holdings.get(f.key)?.paid ?? []).some((k) => isAnyOff(k, row)));
  };
  const why = (f: SheetFigure, tool: number): Partial<Difference> => {
    if (f.odd) return { odd: f.odd };
    if (f.of === 'total' || looksAtOff(f)) return { follows: true };
    if (f.of === 'forecast') return {};
    if (f.value === null) return {};
    const { income } = columns.get(f.key)!;
    const twice = doubled.get(`${f.key}|${f.month}`) ?? [];
    const more = twice.reduce((n, r) => n + spent(r), 0) * (income ? -1 : 1);
    if (twice.length && same(f.value - more, tool)) return { doubledRows: twice.map((r) => r.sheetRow!) };
    const paid = bankTotal(totals, f.name, f.month, 'card');
    return income && paid && same(f.value - 2 * paid, tool) ? { paidByCard: true } : {};
  };
  const off: (() => void)[] = [];
  for (const f of copy.planning.figures) {
    const tool = (holdings.has(f.key) ? worths : figures).at(f.month, f.key) ?? 0;
    const check = months.get(f.month) ?? { month: f.month, checked: 0, differences: [] };
    months.set(f.month, check);
    check.checked++;
    const c = columns.get(f.key);
    if ((c?.detail ? sameDetail : same)(tool, f.value ?? 0)) continue;
    isOff(f.cell);
    const what = c?.detail ? { name: fullName(book.plan, c), detail: c.detail } : { name: f.name };
    off.push(() => check.differences.push({ cell: f.cell, ...what, month: f.month, google: f.value, tool, ...why(f, tool) }));
  }
  // What a figure looks at can stand further to the right, so why it is off comes after everything has been compared.
  for (const add of off) add();
  return { months: [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)), unread: copy.planning.unread };
}
