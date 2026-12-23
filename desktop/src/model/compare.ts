/**
 * Checks the tool against the Google sheet: works out every planning total that
 * adds up bank rows from the tool's own rows, and compares it with the figure
 * Google shows in the same cell.
 */
import { fromSerial, monthOf } from './dates';
import { rowMonth, type Book, type Txn } from './book';
import { bankTerms, findPlanTab, kindByColumn, readGoogleCopy, type GoogleCopy } from './googleCopy';
import { addUp, bankTotal } from './totals';
import { catKey, squash } from './text';
import { colLetters, colNumber, type Grid, type Workbook } from './xlsx';

export interface Difference {
  /** The planning cell, such as "EG201". */
  cell: string;
  name: string;
  month: string;
  google: number;
  tool: number;
  /** Google rows counted twice, when they are the whole difference. */
  doubledRows?: number[];
}

export interface MonthCheck {
  month: string;
  checked: number;
  differences: Difference[];
}

export interface Comparison {
  /** Newest month first. */
  months: MonthCheck[];
  /** Totals whose formula does something else as well, so they can't be checked this way. */
  skipped: number;
}

/** Adds and subtracts numbers and cells. Null when the formula does anything else. */
export function evaluate(formula: string, cell: (row: number, col: number) => number): number | null {
  const parts = formula.replace(/\s/g, '').match(/\$?[A-Z]{1,3}\$?\d+|\d+\.?\d*(?:E[+-]?\d+)?|[-+()]|./gi) ?? [];
  let i = 0;
  const one = (): number | null => {
    const p = parts[i++];
    if (p === undefined) return null;
    if (p === '-' || p === '+') {
      const v = one();
      return v === null ? null : p === '-' ? -v : v;
    }
    if (p === '(') {
      const v = sum();
      return parts[i++] === ')' ? v : null;
    }
    if (/^\d/.test(p)) return Number(p);
    const m = p.match(/^\$?([A-Z]{1,3})\$?(\d+)$/i);
    return m ? cell(Number(m[2]), colNumber(m[1].toUpperCase())) : null;
  };
  const sum = (): number | null => {
    let v = one();
    while (v !== null && (parts[i] === '+' || parts[i] === '-')) {
      const op = parts[i++];
      const next = one();
      v = next === null ? null : op === '-' ? v - next : v + next;
    }
    return v;
  };
  const v = sum();
  return i === parts.length ? v : null;
}

const cellMonth = (grid: Grid, row: number, col: number) => {
  const v = grid.number(row, col);
  return v !== null && v > 30000 ? monthOf(fromSerial(v)) : null;
};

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

export function compareWithGoogle(book: Book, wb: Workbook, copy: GoogleCopy = readGoogleCopy(wb)): Comparison {
  const plan = findPlanTab(wb, copy.tab);
  if (!plan) return { months: [], skipped: 0 };
  const kindOf = kindByColumn(copy.blocks);
  const totals = addUp(book.rows);
  const doubled = doubledRows(copy, book);
  const months = new Map<string, MonthCheck>();
  let skipped = 0;
  for (const c of plan.cells) {
    const terms = bankTerms(c.formula, copy.tab, kindOf);
    const month = terms.length ? cellMonth(plan.grid, terms[0].term.month.row, terms[0].term.month.col) : null;
    // Swap each bank part for the tool's own total, then do the sum.
    let text = '';
    let from = 0;
    let twice = '';
    for (const t of terms) {
      const m = cellMonth(plan.grid, t.term.month.row, t.term.month.col);
      const name = plan.grid.text(t.term.category.row, t.term.category.col);
      const extra = (doubled.get(`${catKey(name)}|${m}`) ?? []).filter((r) => r.kind === t.term.kind).reduce((n, r) => n + (r.kind === 'wise' ? (r.nzd ?? 0) : r.amount), 0);
      const between = c.formula.slice(from, t.at);
      text += `${between}(${m ? bankTotal(totals, name, m, t.term.kind).toFixed(9) : 0})`;
      twice += `${between}(${(m ? bankTotal(totals, name, m, t.term.kind) + extra : 0).toFixed(9)})`;
      from = t.at + t.length;
    }
    const rest = c.formula.slice(from);
    const cell = (r: number, col: number) => plan.grid.number(r, col) ?? 0;
    const tool = month ? evaluate(text + rest, cell) : null;
    if (!month || tool === null) {
      skipped++;
      continue;
    }
    let check = months.get(month);
    if (!check) months.set(month, (check = { month, checked: 0, differences: [] }));
    check.checked++;
    if (Math.abs(tool - c.value) < 0.005) continue;
    const name = squash(plan.grid.text(terms[0].term.category.row, terms[0].term.category.col));
    const same = evaluate(twice + rest, cell);
    const rows = same !== null && Math.abs(same - c.value) < 0.005 ? (doubled.get(`${catKey(name)}|${month}`) ?? []).map((r) => r.sheetRow!) : undefined;
    check.differences.push({ cell: `${colLetters(c.col)}${c.row}`, name, month, google: c.value, tool, ...(rows?.length ? { doubledRows: rows } : {}) });
  }
  return { months: [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)), skipped };
}
