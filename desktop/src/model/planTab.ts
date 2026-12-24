/**
 * Reads the planning tab of a copy of the Google sheet: which columns it has, how its totals add them up, the
 * figures for the months that are over, what is entered for the months ahead, and the budgets for a year.
 *
 * Nothing about the sheet's layout is written down here. A column belongs to a category when its formulas add up the
 * bank rows of the category it is named after. A total is a column whose formulas only add up cells of their own row.
 */
import type { ByMonth, PlanColumn, PlanPlace } from './book';
import { fromSerial, monthOf } from './dates';
import { readDetails } from './detailsTab';
import { besidesParts, entryFrom, looksBack, type Entry } from './entry';
import { besidesPlan, readHoldings, type HoldingsTab } from './holdingsTab';
import { constant, isConstant, plus, readLinear, thing, type Linear } from './linear';
import { columnKey, withOverallTotals } from './planColumns';
import { bankTerms, withoutBank } from './planFormula';
import type { Kind } from './statements';
import { catKey, squash } from './text';
import { colLetters, colNumber, type Grid, type Workbook } from './xlsx';

export interface PlanTab {
  plan: PlanColumn[];
  forecast: ByMonth;
  extra: ByMonth<Entry>;
  typed: ByMonth;
  entered: ByMonth<Entry>;
  words: ByMonth<string>;
  /** What everything is worth. Missing when the tab has nothing of the kind. */
  holdings?: HoldingsTab;
  /** Every figure that the tool works out as well, as Google shows it. */
  figures: SheetFigure[];
  /** Cells that do more with bank rows than the tool can follow, so it leaves out what they add. */
  unread: string[];
  place?: PlanPlace;
}

export interface SheetFigure {
  /** Such as "EG201". */
  cell: string;
  key: string;
  name: string;
  month: string;
  /** Null when there are rows for it and the cell is empty. */
  value: number | null;
  /** What it is, when it isn't the bank rows of a month that is over. */
  of?: 'total' | 'forecast';
  /** Set when its formula isn't the one that the other months of its column have: the nearest cell that has that one. */
  odd?: string;
}

interface PlanCell {
  row: number;
  col: number;
  formula: string;
  value: number;
}

/** The planning tab: the one with the most formulas that add up bank rows. */
function findPlanTab(wb: Workbook, tab: string): { name: string; grid: Grid; cells: PlanCell[] } | null {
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

/** A column that adds up the bank rows of the category it is named after. */
interface BankColumn {
  name: string;
  nameRow: number;
  monthCol: number;
  income: boolean;
  /** Its first and last row with such a formula. */
  first: number;
  last: number;
  /** By row, what each formula does besides adding up bank rows. */
  extra: Map<number, string>;
  values: Map<number, number>;
}

function bankColumnsOf(tab: string, grid: Grid, cells: PlanCell[], kindOf: (col: number) => Kind | undefined): Map<number, BankColumn> {
  const columns = new Map<number, BankColumn>();
  for (const c of cells) {
    const terms = bankTerms(c.formula, tab, kindOf);
    const own = terms.find((t) => t.term.category.col === c.col && t.term.month.row === c.row);
    if (!own) continue;
    let had = columns.get(c.col);
    if (!had) columns.set(c.col, (had = { name: '', nameRow: 0, monthCol: 0, income: false, first: c.row, last: 0, extra: new Map(), values: new Map() }));
    had.extra.set(c.row, withoutBank(c.formula, terms));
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
  for (const [col, c] of columns) if (!c.name) columns.delete(col);
  return columns;
}

/** What a formula adds up, if that is only cells of its own row: { AB: 1, AD: -1 }. */
export function rowSum(formula: string, row: number): Record<string, number> | null {
  const one = (text: string): Linear | null => {
    const m = text.match(/^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i);
    if (!m || Number(m[2]) !== row || (m[4] && Number(m[4]) !== row)) return null;
    let all = constant(0);
    for (let c = colNumber(m[1].toUpperCase()); c <= colNumber((m[3] ?? m[1]).toUpperCase()); c++) all = plus(all, thing(colLetters(c)));
    return all;
  };
  const a = readLinear(formula, (text) => {
    const m = text.match(/^SUM\(([^()]*)\)/i) ?? text.match(/^(\$?[A-Z]{1,3}\$?\d+)(?![\w(:])/i);
    if (!m) return null;
    let all: Linear | null = constant(0);
    for (const part of m[1].split(',')) {
      const next: Linear | null = one(part.trim());
      all = all && next && plus(all, next);
    }
    return all && { length: m[0].length, is: all };
  });
  return a && !a.plus && !isConstant(a) && Object.values(a.of).every((n) => Math.abs(n) === 1) ? a.of : null;
}

/** A column whose formulas add up others. */
interface TotalColumn {
  /** Column numbers of its parts, with 1 for what it adds and -1 for what it takes off. */
  parts: Map<number, 1 | -1>;
  /** The rows that have this formula, and the first of them. */
  rows: Set<number>;
  first: number;
}

/** The total that a column is, going by the formula that most of its newest months have. */
function totalOf(grid: Grid, col: number, months: number[], newest: number): TotalColumn | null {
  const forms = new Map<string, { parts: Record<string, number>; rows: number[] }>();
  for (const row of months) {
    const parts = rowSum(grid.formula(row, col), row);
    if (!parts) continue;
    const form = Object.keys(parts).sort().map((k) => `${parts[k]}${k}`).join();
    const had = forms.get(form);
    if (had) had.rows.push(row);
    else forms.set(form, { parts, rows: [row] });
  }
  const near = (rows: number[]) => rows.filter((r) => Math.abs(r - newest) <= 24).length;
  const best = [...forms.values()].sort((a, b) => near(b.rows) - near(a.rows))[0];
  if (!best || !near(best.rows)) return null;
  return { parts: new Map(Object.entries(best.parts).map(([c, n]) => [colNumber(c), n as 1 | -1])), rows: new Set(best.rows), first: best.rows[0] };
}

/** `today` tells which values can be what something was worth. Later ones are what is expected. */
export function readPlanTab(wb: Workbook, tab: string, kindOf: (col: number) => Kind | undefined, hasRows: (key: string, month: string) => boolean, today: string): PlanTab {
  const out: PlanTab = { plan: [], forecast: {}, extra: {}, typed: {}, entered: {}, words: {}, figures: [], unread: [] };
  const found = findPlanTab(wb, tab);
  if (!found) return out;
  const { grid } = found;
  const bank = bankColumnsOf(tab, grid, found.cells, kindOf);
  if (!bank.size) return out;
  const over = Math.max(...[...bank.values()].map((c) => c.last));
  const { nameRow, monthCol } = [...bank.values()].reduce((a, b) => (b.last === over ? b : a));

  // The months run on without a gap, and a year's budget is further down.
  const months = new Map<number, string>();
  const years: number[] = [];
  let run = true;
  for (let row = nameRow + 1; row <= grid.lastRow; row++) {
    const n = grid.number(row, monthCol);
    const isMonth = n !== null && n > 30000;
    if (!isMonth && row > over) run = false;
    if (run && isMonth) months.set(row, monthOf(fromSerial(n)));
    else if (!run && n !== null && n % 1 === 0 && n > 1990 && n < 2200) years.push(row);
  }
  const rows = [...months.keys()];
  const nameOf = (c: number) => squash(grid.text(nameRow, c));

  // ---- which columns count ----
  const totals = new Map<number, TotalColumn>();
  for (let c = monthCol + 1; c <= grid.lastCol; c++) {
    const t = bank.has(c) || !nameOf(c) ? null : totalOf(grid, c, rows, over);
    if (t) totals.set(c, t);
  }
  const recent = rows.filter((r) => r <= over && r > over - 12);
  /** Figures typed in by hand, going by the months that were over last. */
  const isTyped = (c: number) => !!nameOf(c) && recent.every((r) => !/[a-z]/i.test(grid.formula(r, c)));
  /** Whether everything a total comes down to is something the tool knows, with bank rows in there somewhere. */
  const known = new Map<number, boolean>();
  const reachesBank = new Map<number, boolean>();
  const check = (c: number): boolean => {
    const had = known.get(c);
    if (had !== undefined) return had;
    known.set(c, false);
    const t = totals.get(c);
    const parts = t ? [...t.parts.keys()] : [];
    const ok = bank.has(c) || (t ? parts.every(check) : isTyped(c));
    known.set(c, ok);
    reachesBank.set(c, bank.has(c) || parts.some((p) => reachesBank.get(p)));
    return ok;
  };
  for (const c of [...totals.keys()]) if (!check(c) || !reachesBank.get(c)) totals.delete(c);
  const typed = new Set([...totals.values()].flatMap((t) => [...t.parts.keys()]).filter((c) => !bank.has(c) && !totals.has(c)));
  const figures = new Set([...bank.keys(), ...totals.keys(), ...typed]);
  for (const c of besidesPlan(grid, rows, over, figures)) {
    if (!isTyped(c)) continue;
    typed.add(c);
    figures.add(c);
  }
  /** Notes stand right next to the figures they are about. */
  const words = new Set<number>();
  for (const c of figures) {
    if (!figures.has(c + 1) && /comment|note/i.test(nameOf(c + 1)) && rows.some((r) => typeof grid.value(r, c + 1) === 'string' && grid.text(r, c + 1).trim())) words.add(c + 1);
  }

  // ---- where they stand ----
  /** A total in front of its parts heads them. The others, such as what is left over, go over several groups. */
  const under = new Map<number, number>();
  const heads = new Set<number>();
  for (const [c, t] of [...totals].sort((a, b) => a[0] - b[0])) {
    if (![...t.parts].every(([p, n]) => p > c && n > 0 && !under.has(p))) continue;
    heads.add(c);
    for (const p of t.parts.keys()) under.set(p, c);
  }
  const level = (c: number) => grid.folds.get(c) ?? 0;
  const all = [...figures, ...words].sort((a, b) => a - b);
  for (const c of all) {
    if (under.has(c) || heads.has(c)) continue;
    // What isn't in a total can still fold away under one. Overall totals only do so below the first of them.
    for (let p = c - 1, l = level(c); p > monthCol && l > (totals.has(c) ? 1 : 0); p--) {
      if (level(p) >= l) continue;
      l = level(p);
      if (totals.has(c) ? totals.has(p) && !heads.has(p) : heads.has(p)) {
        under.set(c, p);
        break;
      }
    }
    if (words.has(c) && !under.has(c) && under.has(c - 1)) under.set(c, under.get(c - 1)!);
  }

  // ---- what they are called ----
  const keys = new Map<number, string>();
  const taken = new Set<string>();
  const name = (c: number) => {
    const base = columnKey(nameOf(c), totals.has(c) ? 'total' : words.has(c) ? 'words' : 'typed');
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base} ${n}`;
    taken.add(key);
    keys.set(c, key);
  };
  for (const [c, b] of bank) keys.set(c, catKey(b.name));
  for (const c of all) if (!bank.has(c)) name(c);
  /** Money in: a typed column that is added to a total together with income from the bank, or that no total has and stands among income. */
  const isIncome = (c: number) =>
    bank.get(c)?.income ??
    (typed.has(c) && ![...totals.values()].some((t) => t.parts.has(c))
      ? !!bank.get(all.findLast((x) => x < c && bank.has(x)) ?? 0)?.income
      : [...totals.values()].some((t) => t.parts.get(c) === 1 && [...t.parts].some(([p, n]) => n > 0 && bank.get(p)?.income)));
  const columns = all.map((c): PlanColumn => {
    const column: PlanColumn = { key: keys.get(c)!, name: nameOf(c), income: isIncome(c) };
    const t = totals.get(c);
    if (t) {
      const parts = (n: number) => [...t.parts].filter((p) => p[1] === n).map((p) => keys.get(p[0])!);
      Object.assign(column, { holds: 'total', adds: parts(1), ...(parts(-1).length ? { takes: parts(-1) } : {}) });
    } else if (words.has(c)) column.holds = 'words';
    else if (typed.has(c)) column.holds = 'typed';
    if (under.has(c)) column.under = keys.get(under.get(c)!);
    return column;
  });

  // ---- the columns that belong with them ----
  const holdings = readHoldings({ grid, nameRow, monthCol, months, over, keys }, today);
  /** What formulas can look at, by column number. */
  const named = new Map([...Object.entries(holdings.columns), ...Object.entries(holdings.ahead)].map(([key, c]) => [c, key]));
  const elsewhere = new Set([...named.keys(), ...(holdings.dates ? [holdings.dates] : [])]);
  const details = readDetails({ grid, nameRow, monthCol, months, over, keys, categories: new Set(all.filter((c) => !totals.has(c) && !words.has(c))), taken: elsewhere });
  for (const [c, d] of details) keys.set(c, d.key);
  for (const [c, key] of keys) if (!words.has(c) && details.get(c)?.holds !== 'words') named.set(c, key);
  const keyAt = (c: number) => named.get(c);
  out.plan = [...withOverallTotals(columns), ...details.values()];

  // ---- what is in them ----
  const put = <T>(to: ByMonth<T>, when: string, c: number, v: T) => ((to[when] ??= {})[keys.get(c)!] = v);
  const numberAt = (r: number, c: number) => grid.number(r, c) ?? 0;
  const entryAt = (row: number, c: number) => (grid.formula(row, c) ? entryFrom(grid.formula(row, c), row, c, numberAt, keyAt, rows[0]) : grid.number(row, c));
  for (const [row, month] of months) {
    const ahead = row > over;
    for (const [c, { key, name, holds }] of details) {
      const value = grid.number(row, c);
      if (holds === 'words') {
        const text = squash(grid.text(row, c));
        if (text) put(out.words, month, c, text);
        continue;
      }
      const entry = entryAt(row, c) ?? (ahead ? null : value);
      if (entry !== null) put(out.entered, month, c, entry);
      if (value === null) continue;
      put(out.forecast, month, c, value);
      if (entry !== null && looksBack(entry)) out.figures.push({ cell: `${colLetters(c)}${row}`, key, name, month, value, of: 'forecast' });
    }
    for (const c of all) {
      const key = keys.get(c)!;
      const cell = `${colLetters(c)}${row}`;
      const value = grid.number(row, c);
      const figure = (more: Partial<SheetFigure> = {}, v = value) => out.figures.push({ cell, key, name: nameOf(c), month, value: v, ...more });
      const t = totals.get(c);
      if (words.has(c)) {
        const text = squash(grid.text(row, c));
        if (text) put(out.words, month, c, text);
      } else if (t) {
        if (value === null) continue;
        // Older months can have a formula of their own. After the first month with this one, another is a slip.
        const isOdd = !t.rows.has(row) && !!grid.formula(row, c) && row > t.first;
        const odd = isOdd ? `${colLetters(c)}${[...t.rows].reduce((a, b) => (Math.abs(b - row) < Math.abs(a - row) ? b : a))}` : undefined;
        const sum = [...t.parts].reduce((n, [p, sign]) => n + sign * numberAt(row, p), 0);
        if (ahead || odd || t.rows.has(row)) figure({ of: 'total', ...(odd ? { odd } : {}) });
        else if (Math.abs(sum - value) >= 0.005) put(out.typed, month, c, value);
      } else if (ahead) {
        const entry = entryAt(row, c);
        if (entry !== null) put(out.entered, month, c, entry);
        if (value === null) continue;
        put(out.forecast, month, c, value);
        figure({ of: 'forecast' });
      } else if (typed.has(c)) {
        if (value) put(out.typed, month, c, value);
      } else {
        const b = bank.get(c)!;
        const rest = b.extra.get(row);
        const extra = rest === undefined ? undefined : besidesParts(rest, row, numberAt, (x) => (keys.has(x) ? keyAt(x) : undefined));
        if (extra === null) out.unread.push(cell);
        else if (extra !== undefined) {
          figure({}, b.values.get(row)!);
          if (typeof extra === 'string' || Math.abs(extra) >= 0.005) put(out.extra, month, c, extra);
        } else if (value !== null) {
          if (value || hasRows(key, month)) put(out.typed, month, c, value);
        } else if (hasRows(key, month)) {
          // An empty cell above the column's first formula is a choice. Below it, a formula is missing.
          if (row < b.first) put(out.typed, month, c, 0);
          else figure();
        }
      }
    }
  }
  const budgets = new Map<number, string>();
  for (const row of years) {
    const year = grid.text(row, monthCol);
    const filled = all.filter((c) => grid.number(row, c) !== null);
    // Rows that only compare other rows with each other aren't budgets.
    const isOwn = (c: number) => !otherRow(grid.formula(row, c), row);
    if (filled.filter(isOwn).length < 3 || [...budgets.values()].includes(year)) continue;
    budgets.set(row, year);
    for (const c of filled) {
      const f = grid.formula(row, c);
      const value = numberAt(row, c);
      const t = totals.get(c);
      if (t && f && Math.abs([...t.parts].reduce((n, [p, sign]) => n + sign * numberAt(row, p), 0) - value) < 0.005) continue;
      put(out.entered, year, c, (f && isOwn(c) && entryFrom(f, row, c, numberAt)) || value);
    }
  }
  if (holdings.holdings.length) {
    out.holdings = holdings;
    out.figures.push(...holdings.figures);
  }
  let below = Infinity;
  for (const [row, , cell] of grid.cells()) if (row > rows[rows.length - 1] && (cell.f || (cell.v ?? '') !== '')) below = Math.min(below, row);
  out.place = {
    tab: found.name,
    over: months.get(over)!,
    columns: { ...Object.fromEntries([...all, ...details.keys()].map((c) => [keys.get(c)!, c])), ...holdings.columns },
    ...(Object.keys(holdings.ahead).length ? { ahead: holdings.ahead } : {}),
    rows: Object.fromEntries([...months, ...budgets].map(([row, m]) => [m, row])),
    below: below < Infinity ? below : 0,
    ...(out.holdings ? { growth: holdings.growth, ...(holdings.dates ? { dates: holdings.dates } : {}) } : {}),
  };
  return out;
}

const otherRow = (formula: string, row: number) => [...formula.matchAll(/\$?[A-Z]{1,3}\$?(\d+)/gi)].some((m) => Number(m[1]) !== row);
