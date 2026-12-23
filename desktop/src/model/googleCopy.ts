/**
 * Loads a copy of the Google sheet (.xlsx download): the three bank tables with
 * their categories, the memo table, and the planning tab's monthly totals,
 * forecasts, and other numbers that were typed in.
 *
 * Nothing about the sheet's layout is written down here. The bank tables are
 * found by the banks' own column names, and the helper columns beside them by
 * what their formulas do.
 */
import { fromSerial, monthOf } from './dates';
import { besidesBank, bankTerms } from './planFormula';
import { COLUMNS, KINDS, type Kind } from './statements';
import { catKey, squash } from './text';
import { emptyRates, nextNzd, type WiseRates } from './wise';
import { makeTxn, rowMonth, type ByMonth, type Double, type PlanColumn, type Role, type SheetBlock, type Txn } from './book';
import { colLetters, colNumber, type Grid, type Workbook } from './xlsx';

export interface GoogleCopy {
  tab: string;
  blocks: Partial<Record<Kind, SheetBlock>>;
  /** Every row in the sheet's order, with its row number. A transaction that is there twice is listed once. */
  rows: Txn[];
  doubles: Double[];
  memoRules: { memo: string; category: string }[];
  rates: WiseRates;
  plan: PlanColumn[];
  /** The planning tab's numbers that aren't from the bank rows, as the book keeps them. */
  forecast: ByMonth;
  extra: ByMonth;
  typed: ByMonth;
  /** Every planning total that adds up bank rows, as Google shows it. */
  totals: SheetTotal[];
  /** Cells that do more with bank rows than the tool can follow, so it leaves out what they add. */
  unread: string[];
}

export interface SheetTotal {
  /** Such as "EG201". */
  cell: string;
  name: string;
  month: string;
  /** Null when there are rows for it and the cell is empty. */
  value: number | null;
}

/** Columns whose cells are dates in the sheet and text in the statement files. */
const DATE_COLUMNS: Record<Kind, number[]> = { card: [0, 1], account: [0], wise: [1, 2] };
const AMOUNT_COLUMN: Record<Kind, number> = { card: 6, account: 6, wise: 3 };

const pad = (n: number) => String(n).padStart(2, '0');

/** A cell as the statement file would have written it. */
function fileText(grid: Grid, row: number, col: number, kind: Kind, i: number): string {
  const v = grid.value(row, col);
  if (v === undefined) return '';
  if (typeof v !== 'number') return String(v);
  if (DATE_COLUMNS[kind].includes(i)) {
    const iso = fromSerial(v);
    if (kind !== 'wise') return iso.replace(/-/g, '/');
    const dmy = `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
    if (i === 1) return dmy;
    const s = Math.round((v - Math.floor(v)) * 86400);
    return `${dmy} ${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  }
  if (i === AMOUNT_COLUMN[kind]) return v.toFixed(2);
  return String(v);
}

/** Where the header row has these names side by side. */
function findRun(grid: Grid, names: string[]): { row: number; col: number } | null {
  for (let row = 1; row <= Math.min(grid.lastRow, 5); row++) {
    for (let col = 1; col <= grid.lastCol - names.length + 1; col++) {
      if (names.every((n, i) => squash(grid.text(row, col + i)).toLowerCase() === n.toLowerCase())) return { row, col };
    }
  }
  return null;
}

/** What a helper column does, from its header and one of its formulas. */
function roleOf(header: string, f: string): Role {
  const h = squash(header);
  const s = f.replace(/\s/g, '').toUpperCase();
  if (/^[A-Z]{3}$/.test(h) && s.includes('SUMPRODUCT')) return `rate:${h}`;
  if (/^category$/i.test(h)) return 'category';
  if (/^DATE\(YEAR\(\$?[A-Z]+\d+\),MONTH\(\$?[A-Z]+\d+\),1\)$/.test(s)) return 'month';
  if (/^YEAR\(/.test(s)) return 'year';
  if (s.includes('WEEKDAY(')) return 'week';
  if (/^\$?[A-Z]+\d+[+-]\$?[A-Z]+\d+$/.test(s)) return 'balance';
  if (s.includes('SUMIF(') && s.includes('"NZD"')) return 'nzd';
  if (s.includes('"T"') && !s.includes('SUM')) return 'rateKey';
  if (s.includes('INDEX(') && s.includes('MATCH(')) return 'details';
  return 'other';
}

interface FoundBlock {
  kind: Kind;
  headerRow: number;
  /** First column of the statement file's own columns. */
  file: number;
  /** First and last column of the whole table, helper columns included. */
  first: number;
  last: number;
  lastRow: number;
}

function findBlocks(grid: Grid): FoundBlock[] {
  const at = KINDS.flatMap((kind) => {
    const run = findRun(grid, COLUMNS[kind]);
    return run ? [{ kind, headerRow: run.row, file: run.col, width: COLUMNS[kind].length }] : [];
  });
  return at.map(({ kind, headerRow, file, width }) => {
    const head = (c: number) => grid.text(headerRow, c) !== '';
    // Helper columns run on without a gap in the header row. Wise has them on the left.
    let first = file;
    let last = file + width - 1;
    if (kind === 'wise') while (first > 1 && head(first - 1) && !at.some((b) => first - 1 >= b.file && first - 1 < b.file + b.width)) first--;
    else while (head(last + 1) && !at.some((b) => last + 1 === b.file)) last++;
    let lastRow = headerRow;
    for (let r = headerRow + 1; r <= grid.lastRow; r++) {
      const date = grid.value(r, file + DATE_COLUMNS[kind][0]);
      if (typeof date === 'number' && grid.number(r, file + AMOUNT_COLUMN[kind]) !== null) lastRow = r;
    }
    return { kind, headerRow, file, first, last, lastRow };
  });
}

/** The bank tab: tabs whose name sounds right are tried first, to save reading the big ones. */
function findBankTab(wb: Workbook): { tab: string; grid: Grid; blocks: FoundBlock[] } | null {
  const likely = (n: string) => (/bank|statement|transaction/i.test(n) ? 0 : 1);
  for (const tab of [...wb.names].sort((a, b) => likely(a) - likely(b))) {
    const grid = wb.sheet(tab);
    const blocks = grid ? findBlocks(grid) : [];
    if (grid && blocks.length) return { tab, grid, blocks };
  }
  return null;
}

export function readGoogleCopy(wb: Workbook): GoogleCopy {
  const found = findBankTab(wb);
  if (!found) throw new Error('No bank tables were found in this file. The tool looks for a tab with the banks’ own column names in its header row.');
  const { tab, grid, blocks } = found;
  const out: GoogleCopy = { tab, blocks: {}, rows: [], doubles: [], memoRules: [], rates: emptyRates(), plan: [], forecast: {}, extra: {}, typed: {}, totals: [], unread: [] };
  for (const b of blocks) readBlock(grid, b, out);
  readPlan(wb, tab, out);
  return out;
}

/** The first row from here down with anything in these columns, or 0. */
function nextFilled(grid: Grid, from: number, first: number, last: number): number {
  for (let r = from; r <= grid.lastRow; r++) {
    for (let c = first; c <= last; c++) if (grid.text(r, c) !== '' || grid.formula(r, c)) return r;
  }
  return 0;
}

function readBlock(grid: Grid, b: FoundBlock, out: GoogleCopy) {
  const { kind, file, first, last, lastRow, headerRow } = b;
  const width = COLUMNS[kind].length;
  const roles: Role[] = [];
  for (let c = first; c <= last; c++) {
    if (c >= file && c < file + width) {
      roles.push(`raw:${c - file}`);
      continue;
    }
    // The newest row with a formula tells what the column does.
    let f = '';
    for (let r = lastRow; r > headerRow && !f; r--) f = grid.formula(r, c);
    roles.push(roleOf(grid.text(headerRow, c), f));
    if (roles[roles.length - 1] === 'details') readMemoTable(grid, f, out);
  }
  out.blocks[kind] = { first, roles, nextRow: lastRow + 1 };
  const below = nextFilled(grid, lastRow + 1, first, last);
  if (below) out.blocks[kind].below = below;
  const colOf = (role: Role) => (roles.includes(role) ? first + roles.indexOf(role) : 0);
  const category = colOf('category');
  const month = colOf('month');

  if (kind === 'wise') {
    // The first row has the starting rates typed in.
    roles.forEach((role, i) => {
      const rate = role.startsWith('rate:') ? grid.number(headerRow + 1, first + i) : null;
      if (rate !== null) out.rates.rate[role.slice(5)] = rate;
    });
  }
  const seen = new Map<string, number>();
  for (let r = headerRow + 1; r <= lastRow; r++) {
    if (typeof grid.value(r, file + DATE_COLUMNS[kind][0]) !== 'number') continue;
    const raw = Array.from({ length: width }, (_, i) => fileText(grid, r, file + i, kind, i));
    const t = makeTxn(kind, raw, { category: category ? squash(grid.text(r, category)) : '', by: 'google', sheetRow: r });
    const m = month ? grid.number(r, month) : null;
    if (m !== null && monthOf(fromSerial(m)) !== monthOf(t.date)) t.month = monthOf(fromSerial(m));
    if (kind === 'wise') {
      // Doubled rows count here too, because they do in the sheet's average.
      const next = nextNzd(out.rates, raw, t.amount, t.currency);
      out.rates = next.rates;
      t.nzd = next.nzd;
    }
    const firstRow = seen.get(t.id);
    if (firstRow) out.doubles.push({ kind, id: t.id, row: r, firstRow });
    else {
      seen.set(t.id, r);
      out.rows.push(t);
    }
  }
}

/** The two-column table that a "details" formula looks memos up in: INDEX(table, MATCH(memo, ...)). */
function readMemoTable(grid: Grid, f: string, out: GoogleCopy) {
  const m = f.replace(/\$/g, '').match(/INDEX\(([A-Z]+)(\d+):([A-Z]+)(\d+)/i);
  if (!m) return;
  const from = colNumber(m[1]);
  const to = colNumber(m[3]);
  for (let r = Number(m[2]); r <= Number(m[4]); r++) {
    const memo = squash(grid.text(r, from));
    const category = squash(grid.text(r, to));
    if (memo && category) out.memoRules.push({ memo, category });
  }
}

interface PlanCell {
  row: number;
  col: number;
  formula: string;
  value: number;
}

/** The planning tab: the one with the most formulas that add up bank rows. */
function findPlanTab(wb: Workbook, tab: string): { grid: Grid; cells: PlanCell[] } | null {
  const likely = (n: string) => (/plan|budget|month/i.test(n) ? 0 : 1);
  const needle = `${tab}!`.toLowerCase();
  const quoted = `'${tab}'!`.toLowerCase();
  let best: { name: string; grid: Grid; cells: PlanCell[] } | null = null;
  for (const name of [...wb.names].filter((n) => n !== tab).sort((a, b) => likely(a) - likely(b))) {
    if (best && likely(name)) break;
    const grid = wb.sheet(name);
    if (!grid) continue;
    const cells: PlanCell[] = [];
    for (const [row, col, c] of grid.cells()) {
      const f = c.f?.toLowerCase();
      if (f && f.includes('sumproduct') && (f.includes(needle) || f.includes(quoted))) cells.push({ row, col, formula: c.f!.replace(/\s/g, ''), value: typeof c.v === 'number' ? c.v : 0 });
    }
    if (cells.length > (best?.cells.length ?? 0)) best = { name, grid, cells };
  }
  return best;
}

/** A column of the planning tab that adds up the bank rows of the category it is named after. */
interface FoundColumn {
  name: string;
  nameRow: number;
  monthCol: number;
  income: boolean;
  /** Its first and last row with such a formula. */
  first: number;
  last: number;
  /** By row, what each formula adds to the bank rows. Null when the tool can't follow it. */
  extra: Map<number, number | null>;
  values: Map<number, number>;
}

function readPlan(wb: Workbook, tab: string, out: GoogleCopy) {
  const plan = findPlanTab(wb, tab);
  if (!plan) return;
  const { grid } = plan;
  const kindOf = (col: number) => KINDS.find((k) => out.blocks[k] && col >= out.blocks[k].first && col < out.blocks[k].first + out.blocks[k].roles.length);
  const columns = new Map<number, FoundColumn>();
  for (const c of plan.cells) {
    const terms = bankTerms(c.formula, tab, kindOf);
    const own = terms.find((t) => t.term.category.col === c.col && t.term.month.row === c.row);
    if (!own) continue;
    let had = columns.get(c.col);
    if (!had) columns.set(c.col, (had = { name: '', nameRow: 0, monthCol: 0, income: false, first: c.row, last: 0, extra: new Map(), values: new Map() }));
    had.extra.set(c.row, besidesBank(c.formula, terms, (r, col) => grid.number(r, col) ?? 0));
    had.values.set(c.row, c.value);
    had.first = Math.min(had.first, c.row);
    if (c.row < had.last) continue;
    // The newest formula tells what the column is.
    const account = terms.find((t) => t.term.kind === 'account');
    had.last = c.row;
    had.nameRow = own.term.category.row;
    had.name = squash(grid.text(had.nameRow, c.col));
    had.monthCol = own.term.month.col;
    // A plus in front of the bank account's part means the column is money in.
    had.income = account ? !/-$/.test(c.formula.slice(0, account.at).replace(/\($/, '')) : false;
  }
  const list = [...columns].sort((a, b) => a[0] - b[0]).filter(([, c]) => c.name);
  if (!list.length) return;
  out.plan = list.map(([, c]) => ({ name: c.name, income: c.income }));

  const used = new Set(out.rows.map((r) => `${catKey(r.category ?? '')}|${rowMonth(r)}`));
  const closed = Math.max(...list.map(([, c]) => c.last));
  const { nameRow, monthCol } = list[0][1];
  for (let row = nameRow + 1; row <= grid.lastRow; row++) {
    const serial = grid.number(row, monthCol);
    const isMonth = serial !== null && serial > 30000;
    // The months run on without a gap.
    if (!isMonth && row > closed) break;
    if (!isMonth) continue;
    const month = monthOf(fromSerial(serial));
    const put = (to: ByMonth, name: string, v: number) => ((to[month] ??= {})[catKey(name)] = v);
    for (const [col, c] of list) {
      const cell = `${colLetters(col)}${row}`;
      const typed = grid.number(row, col);
      const extra = c.extra.get(row);
      const hasRows = used.has(`${catKey(c.name)}|${month}`);
      if (row > closed) {
        // Below the last month with bank formulas come the months ahead. Their figures are forecasts.
        if (typed !== null) put(out.forecast, c.name, typed);
      } else if (extra === null) out.unread.push(cell);
      else if (extra !== undefined) {
        out.totals.push({ cell, name: c.name, month, value: c.values.get(row)! });
        if (Math.abs(extra) >= 0.005) put(out.extra, c.name, extra);
      } else if (typed !== null) {
        if (typed || hasRows) put(out.typed, c.name, typed);
      } else if (hasRows) {
        // An empty cell above the column's first formula is a choice. Below it, a formula is missing.
        if (row < c.first) put(out.typed, c.name, 0);
        else out.totals.push({ cell, name: c.name, month, value: null });
      }
    }
  }
}
