/** Checks the tool against the Google sheet: every planning figure that both of them work out. */
import { rowMonth, spent, type Book, type Txn } from './book';
import { figuresOf } from './figures';
import type { GoogleCopy } from './googleCopy';
import { worthsOf } from './holdings';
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
  const months = new Map<string, MonthCheck>();
  /** By column, the first row with something that the tool has otherwise, or couldn't read. */
  const firstOff = new Map<string, number>();
  const placeOf = (cell: string): [string, number] => [cell.replace(/\d+/, ''), Number(cell.replace(/\D+/, ''))];
  const isOff = (cell: string) => {
    const [column, row] = placeOf(cell);
    if (row < (firstOff.get(column) ?? Infinity)) firstOff.set(column, row);
  };
  copy.planning.unread.forEach(isOff);
  /** Whether a forecast looks back at something that is off: higher up in its own column, or in the ones that a holding is paid from. */
  const looksAtOff = (f: SheetFigure) => {
    const [column, row] = placeOf(f.cell);
    const paid = (holdings.get(f.key)?.paid ?? []).map((k) => colLetters(copy.planning.place?.columns[k] ?? 0));
    return row > (firstOff.get(column) ?? Infinity) || paid.some((c) => row >= (firstOff.get(c) ?? Infinity));
  };
  const why = (f: SheetFigure, tool: number): Partial<Difference> => {
    if (f.odd) return { odd: f.odd };
    if (f.of === 'total') return { follows: true };
    if (f.of === 'forecast') return looksAtOff(f) ? { follows: true } : {};
    if (f.value === null) return {};
    const { income } = columns.get(f.key)!;
    const twice = doubled.get(`${f.key}|${f.month}`) ?? [];
    const more = twice.reduce((n, r) => n + spent(r), 0) * (income ? -1 : 1);
    if (twice.length && same(f.value - more, tool)) return { doubledRows: twice.map((r) => r.sheetRow!) };
    const paid = bankTotal(totals, f.name, f.month, 'card');
    return income && paid && same(f.value - 2 * paid, tool) ? { paidByCard: true } : {};
  };
  for (const f of copy.planning.figures) {
    const tool = (holdings.has(f.key) ? worths : figures).at(f.month, f.key) ?? 0;
    let check = months.get(f.month);
    if (!check) months.set(f.month, (check = { month: f.month, checked: 0, differences: [] }));
    check.checked++;
    if (same(tool, f.value ?? 0)) continue;
    check.differences.push({ cell: f.cell, name: f.name, month: f.month, google: f.value, tool, ...why(f, tool) });
    isOff(f.cell);
  }
  return { months: [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)), unread: copy.planning.unread };
}
