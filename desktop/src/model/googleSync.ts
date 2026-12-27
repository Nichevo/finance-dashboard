/**
 * Keeps the tool and the Google sheet in step while the sheet is still the
 * master: loading a fresh copy of it, and "Copy for Google", which writes rows
 * that can be pasted straight under the ones that are there.
 */
import { weekStart } from './dates';
import { memoOf, rowMonth, type Book, type SheetBlock, type Txn } from './book';
import { withForecasts } from './figures';
import type { GoogleCopy } from './googleCopy';
import { keepHoldings } from './holdingEdit';
import { keepChanges, type Clash } from './planEdit';
import { googleNames, reshape, withOurNames } from './shape';
import { isPart, wholeId } from './split';
import type { Kind } from './statements';
import type { TabClash } from './tabEdit';
import { bringOver, looksHere } from './tabList';
import { catKey, cents } from './text';
import { nextNzd, rateKey, type WiseRates } from './wise';
import { colLetters } from './xlsx';

export interface Merged {
  book: Book;
  /** Rows the sheet had and the tool didn't. */
  added: number;
  /** Rows whose category or month was changed in the sheet since. The sheet's version is kept. */
  changed: { row: Txn; was: string }[];
  /** Rows the tool thought were in the sheet, but this copy doesn't have. */
  gone: number;
  /** Planning cells that were changed here and in the sheet. The sheet's version is kept. */
  clashes: Clash[];
  /** The same for the cells of other tabs. */
  tabClashes: TabClash[];
  /** The copy with the names that are used here, and the book with only what is in it, to compare the two. */
  copy: GoogleCopy;
  asGoogle: Book;
}

/** The forecasts of months that are over stay, to look back at. What is behind the figures comes from the copy in every month. */
function withOldForecasts(book: Book, { forecast, place }: GoogleCopy['planning']): Book['forecast'] {
  const details = new Set(book.plan.filter((c) => c.detail).map((c) => c.key));
  const out = { ...forecast };
  for (const [month, cells] of Object.entries(book.forecast)) {
    if (out[month] && month > (place?.over ?? '')) continue;
    out[month] = { ...Object.fromEntries(Object.entries(cells).filter(([key]) => !details.has(key))), ...out[month] };
  }
  return out;
}

/** Loads a copy of the sheet into the book. Where they differ, the sheet wins, because it is the master. */
export function mergeGoogle(book: Book, theirs: GoogleCopy, file: string, now: string): Merged {
  const { copy, shape } = withOurNames(theirs, book.shape);
  const mine = new Map(book.rows.map((r) => [r.id, r]));
  const changed: Merged['changed'] = [];
  let added = 0;
  const rows = copy.rows.map((g) => {
    const m = mine.get(g.id);
    if (!m) {
      added++;
      return g;
    }
    mine.delete(g.id);
    const same = m.category !== undefined && catKey(m.category) === catKey(g.category ?? '') && rowMonth(m) === rowMonth(g);
    if (!same && m.category !== undefined) changed.push({ row: g, was: m.category });
    // The statement file's own text is better than what the sheet made of it.
    const { month: _month, ...rest } = m;
    const kept: Txn = { ...rest, category: g.category, by: same ? m.by : 'google', sheetRow: g.sheetRow, nzd: g.nzd ?? m.nzd };
    if (g.month) kept.month = g.month;
    return kept;
  });
  // A payment that is split on one side only would count twice.
  const inSheet = new Map<string, number>();
  for (const g of copy.rows) inSheet.set(wholeId(g), (inSheet.get(wholeId(g)) ?? 0) + cents(g.amount));
  const pieces = new Map<string, Txn[]>();
  for (const m of mine.values()) if (isPart(m) || inSheet.has(wholeId(m))) pieces.set(wholeId(m), [...(pieces.get(wholeId(m)) ?? []), m]);
  for (const [id, parts] of pieces) {
    const theirs = copy.rows.find((g) => wholeId(g) === id);
    if (!theirs || inSheet.get(id) !== parts.reduce((n, p) => n + cents(p.amount), 0)) continue;
    for (const p of parts) mine.delete(p.id);
    const was = parts.flatMap((p) => p.category || []);
    if (was.length) changed.push({ row: theirs, was: [...new Set(was)].join(' + ') });
  }
  let gone = 0;
  let rates = copy.rates;
  const own = [...mine.values()].map((r) => {
    const { sheetRow, ...rest } = r;
    if (sheetRow) gone++;
    if (r.kind !== 'wise') return rest as Txn;
    const next = nextNzd(rates, r.raw, r.amount, r.currency);
    rates = next.rates;
    return { ...rest, nzd: next.nzd } as Txn;
  });
  const { planning } = copy;
  const google = { tab: copy.tab, blocks: copy.blocks, doubles: copy.doubles, rates: copy.rates, loaded: now, file, plan: planning.place ?? book.google?.plan };
  const read: Book = { ...book, rows, statements: [], memoRules: copy.memoRules.length ? copy.memoRules : book.memoRules, rates, google, tabs: copy.tabs, behind: copy.behind };
  if (planning.plan.length) {
    const { plan, extra, typed, entered, words } = planning;
    Object.assign(read, { plan, extra, typed, entered, words, changed: {}, forecast: withOldForecasts(book, planning) });
  }
  if (planning.holdings) {
    const { holdings, worth, expect, days } = planning.holdings;
    Object.assign(read, { holdings, worth, expect, days });
  }
  // Without a planning tab in the copy, the plan is still the one from before, with everything done to it.
  const planned = keepChanges(planning.plan.length ? reshape(read, shape) : read, book);
  const held = keepHoldings(planned.book, book);
  const { clashes: tabClashes, ...others } = bringOver(copy, book);
  return {
    book: withForecasts({ ...held.book, rows: [...rows, ...own], statements: book.statements, ...others, google: { ...google, looksAt: looksHere(copy.looksAt, others.tabs) } }),
    added, changed, gone, clashes: [...planned.clashes, ...held.clashes], tabClashes, copy, asGoogle: withForecasts(read),
  };
}

/** Rows that have a category and aren't in the Google sheet yet. */
export const readyForGoogle = (book: Book, kind: Kind) => book.rows.filter((r) => r.kind === kind && !r.sheetRow && r.category !== undefined);

/** Rows that can't go to Google yet because they have no category. */
export const waiting = (book: Book, kind?: Kind) => book.rows.filter((r) => r.category === undefined && (!kind || r.kind === kind));

export const DATES: Record<Kind, number[]> = { card: [0, 1], account: [0], wise: [1, 2] };
export const NUMBERS: Record<Kind, number[]> = { card: [2, 4, 6], account: [1, 3, 6], wise: [3, 7, 10, 19, 20] };

/** Text to paste. What Google would take for a formula gets an apostrophe in front, which Google hides. */
export const asText = (s: string) => s.replace(/[\t\r\n]+/g, ' ').replace(/^(?=[=+\-@"'])/, "'");

/** A cell of a statement file to paste. */
function clean(s: string, kind: Kind, i: number): string {
  const t = s.replace(/[\t\r\n]+/g, ' ');
  if (DATES[kind].includes(i)) {
    // Year first, so that no country setting can swap the day and the month.
    const m = t.match(/^(\d{2})-(\d{2})-(\d{4})(.*)$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}${m[4]}` : t;
  }
  return NUMBERS[kind].includes(i) ? t : asText(t);
}

const day = (iso: string) => iso.replace(/-/g, '/');
const plain = (n: number) => String(Math.round(n * 1e6) / 1e6);

/** How many rows can be pasted from this row down before they cover something else in the sheet. */
export const roomAt = (block: SheetBlock, start: number) => (block.below && block.below >= start ? block.below - start : Infinity);

export interface Paste {
  /** The cell to click before pasting, such as "B5595". */
  cell: string;
  rows: number;
  /** Tab-separated text for the clipboard. */
  text: string;
}

/**
 * The rows that aren't in the sheet yet, in the sheet's own column order. They
 * are plain values, so nothing depends on where they are pasted, except the
 * running balance: that column stays a formula, because it changes with every
 * row added below it.
 */
export function copyForGoogle(book: Book, kind: Kind, startRow?: number): Paste | null {
  const block = book.google?.blocks[kind];
  if (!block) return null;
  const rows = readyForGoogle(book, kind);
  const start = startRow ?? block.nextRow;
  const nameOf = googleNames(book.shape);
  const memos = new Map(book.memoRules.map((m) => [catKey(m.memo), nameOf(m.category)]));
  let rates: WiseRates = book.google!.rates;
  const lines = rows.map((r, n) => {
    if (kind === 'wise') rates = nextNzd(rates, r.raw, r.amount, r.currency).rates;
    return block.roles.map((role, c) => cellFor(role, c, r.category ? { ...r, category: nameOf(r.category) } : r, block, start + n, rates, memos)).join('\t');
  });
  return { cell: `${colLetters(block.first)}${start}`, rows: rows.length, text: lines.join('\n') };
}

function cellFor(role: SheetBlock['roles'][number], c: number, r: Txn, block: SheetBlock, row: number, rates: WiseRates, memos: Map<string, string>): string {
  if (role.startsWith('raw:')) return clean(r.raw[Number(role.slice(4))] ?? '', r.kind, Number(role.slice(4)));
  if (role.startsWith('rate:')) {
    const rate = rates.rate[role.slice(5)];
    return rate ? String(rate) : '';
  }
  const month = rowMonth(r);
  switch (role) {
    case 'category':
      return asText(r.category ?? '');
    case 'month':
      return `${day(month)}/01`;
    case 'year':
      return month.slice(0, 4);
    case 'week':
      return day(weekStart(r.date));
    case 'details':
      return memos.get(catKey(memoOf(r))) ?? '';
    case 'nzd':
      return r.category ? plain(r.nzd ?? 0) : '0';
    case 'rateKey':
      return rateKey(r.raw);
    case 'balance': {
      const amount = colLetters(block.first + block.roles.indexOf('raw:6'));
      return `=${colLetters(block.first + c)}${row + 1}${r.kind === 'card' ? '+' : '-'}${amount}${row}`;
    }
    default:
      return '';
  }
}

/** Remembers that the rows are in the sheet now, starting at this row. */
export function markPasted(book: Book, kind: Kind, startRow?: number): Book {
  const block = book.google?.blocks[kind];
  if (!block) return book;
  const start = startRow ?? block.nextRow;
  const ids = new Map(readyForGoogle(book, kind).map((r, i) => [r.id, start + i]));
  let rates = book.google!.rates;
  const rows = book.rows.map((r) => {
    const at = ids.get(r.id);
    if (!at) return r;
    if (kind === 'wise') rates = nextNzd(rates, r.raw, r.amount, r.currency).rates;
    return { ...r, sheetRow: at };
  });
  return { ...book, rows, google: { ...book.google!, rates, blocks: { ...book.google!.blocks, [kind]: { ...block, nextRow: start + ids.size } } } };
}

/** The month most of the rows that aren't in the sheet are in, or the newest month when they all are. */
export function workingMonth(book: Book): string {
  const n = new Map<string, number>();
  for (const r of book.rows) if (!r.sheetRow) n.set(rowMonth(r), (n.get(rowMonth(r)) ?? 0) + 1);
  const most = [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0];
  return most ?? book.rows.reduce((m, r) => (rowMonth(r) > m ? rowMonth(r) : m), '');
}
