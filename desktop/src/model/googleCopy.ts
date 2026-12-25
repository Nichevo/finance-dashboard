/**
 * Loads a copy of the Google sheet (.xlsx download): the three bank tables with
 * their categories, the memo table, and the planning tab (`planTab.ts`).
 *
 * Nothing about the sheet's layout is written down here. The bank tables are
 * found by the banks' own column names, and the helper columns beside them by
 * what their formulas do.
 */
import { fromSerial, monthOf } from './dates';
import { readPlanTab, type PlanTab } from './planTab';
import { COLUMNS, KINDS, type Kind } from './statements';
import { catKey, squash } from './text';
import { emptyRates, nextNzd, type WiseRates } from './wise';
import { makeTxn, rowMonth, type Double, type Role, type SheetBlock, type Txn } from './book';
import { bankTables, isPlanned, planPlaces } from './ownCells';
import { tabsNamed } from './tabList';
import { readBehind, readTab, type Tab } from './tabs';
import { colNumber, type Grid, type Workbook } from './xlsx';

export interface GoogleCopy {
  tab: string;
  blocks: Partial<Record<Kind, SheetBlock>>;
  /** Every row in the sheet's order, with its row number. A transaction that is there twice is listed once. */
  rows: Txn[];
  doubles: Double[];
  memoRules: { memo: string; category: string }[];
  rates: WiseRates;
  planning: PlanTab;
  /** The other tabs, and what this one and the planning tab have besides what the tool has figures for. */
  tabs: Tab[];
  behind: Tab[];
  /** Which of the other tabs those two look at. */
  looksAt: Record<string, string[]>;
}

/** What is read before the other tabs. */
type Banks = Omit<GoogleCopy, 'planning' | 'tabs' | 'behind' | 'looksAt'>;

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

/** The names of the other tabs that the formulas of a tab have. */
function namedIn(grid: Grid, others: string[]): string[] {
  const names = new Set<string>();
  for (const [, , cell] of grid.cells()) if (cell.f) for (const name of tabsNamed(cell.f)) names.add(name.toLowerCase());
  return others.filter((n) => names.has(n.toLowerCase()));
}

/** `today` is an ISO date, or a time on that day. */
export function readGoogleCopy(wb: Workbook, today: string): GoogleCopy {
  const found = findBankTab(wb);
  if (!found) throw new Error('No bank tables were found in this file. The tool looks for a tab with the banks’ own column names in its header row.');
  const { tab, grid, blocks } = found;
  const out: Banks = { tab, blocks: {}, rows: [], doubles: [], memoRules: [], rates: emptyRates() };
  for (const b of blocks) readBlock(grid, b, out);
  const kindOf = (col: number) => KINDS.find((k) => out.blocks[k] && col >= out.blocks[k].first && col < out.blocks[k].first + out.blocks[k].roles.length);
  const used = new Set(out.rows.map((r) => `${catKey(r.category ?? '')}|${rowMonth(r)}`));
  const planning = readPlanTab(wb, tab, kindOf, (key, month) => used.has(`${key}|${month}`), today);
  const { place } = planning;
  const places = planPlaces(place);
  const isBank = bankTables(out.blocks, out.rows);
  const others = wb.names.filter((n) => n !== tab && n !== place?.tab);
  return {
    ...out,
    planning,
    looksAt: Object.fromEntries([...(place ? [place.tab] : []), tab].map((n) => [n, namedIn(wb.sheet(n)!, others)])),
    tabs: others.flatMap((n) => {
      const other = wb.sheet(n);
      return other ? [{ ...readTab(n, other, tab), ...(wb.hidden.has(n) ? { isHidden: true as const } : {}) }] : [];
    }),
    behind: [...(place ? [readBehind(place.tab, wb.sheet(place.tab)!, (r, c) => isPlanned(places, r, c), tab)] : []), readBehind(tab, grid, isBank, tab)],
  };
}

/** The first row from here down with anything in these columns, or 0. */
function nextFilled(grid: Grid, from: number, first: number, last: number): number {
  for (let r = from; r <= grid.lastRow; r++) {
    for (let c = first; c <= last; c++) if (grid.text(r, c) !== '' || grid.formula(r, c)) return r;
  }
  return 0;
}

function readBlock(grid: Grid, b: FoundBlock, out: Banks) {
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
function readMemoTable(grid: Grid, f: string, out: Pick<GoogleCopy, 'memoRules'>) {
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
