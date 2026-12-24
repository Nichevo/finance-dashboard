/** A month's work: taking in new statement files, and settling the rows the tool isn't sure of. */
import { addStatement, bankColumns, rowMonth, spent, type Book, type Txn } from './book';
import { KINDS, type Kind, type Statement } from './statements';
import { figuresOf, soFar, withForecasts } from './figures';
import { fillIn, matcherFor } from './suggest';
import { addUp, rowCount, unplanned, type Totals } from './totals';
import { catKey } from './text';

/** What a batch of statement files holds for one table. */
export interface TableNews {
  kind: Kind;
  /** Rows that aren't in the tool yet, and rows that are. */
  fresh: number;
  known: number;
  /** The first and last date of the new rows, or of the files when they hold nothing new. */
  from: string;
  to: string;
  files: string[];
}

export interface News {
  statements: Statement[];
  tables: TableNews[];
  fresh: number;
  /** Lines that couldn't be read. */
  problems: { file: string; text: string }[];
}

/** Oldest first, so that rows are added in the order they happened. */
const inOrder = (statements: Statement[]) => [...statements].sort((a, b) => ((a.to ?? '') < (b.to ?? '') ? -1 : (a.to ?? '') > (b.to ?? '') ? 1 : a.file < b.file ? -1 : 1));

/** The name of the file on disk: a Wise download is a zip with a file for every currency in it. */
export const diskName = (file: string) => file.split(' / ')[0];

/** What these files would add, without adding it. */
export function newsIn(book: Book, statements: Statement[]): News {
  const out: News = { statements: inOrder(statements), tables: [], fresh: 0, problems: [] };
  const byKind = new Map<Kind, { fresh: Txn[]; known: number; files: Set<string>; dates: string[] }>();
  let b = book;
  for (const s of out.statements) {
    const added = addStatement(b, s, '');
    b = added.book;
    const t = byKind.get(s.kind) ?? { fresh: [], known: 0, files: new Set<string>(), dates: [] };
    t.fresh.push(...added.rows);
    t.known += added.known;
    t.files.add(diskName(s.file));
    t.dates.push(s.from ?? '', s.to ?? '');
    byKind.set(s.kind, t);
    out.fresh += added.rows.length;
    out.problems.push(...s.problems.map((text) => ({ file: s.file, text })));
  }
  for (const kind of KINDS) {
    const t = byKind.get(kind);
    if (!t) continue;
    const dates = (t.fresh.length ? t.fresh.map((r) => r.date) : t.dates).filter(Boolean).sort();
    out.tables.push({ kind, fresh: t.fresh.length, known: t.known, from: dates[0] ?? '', to: dates[dates.length - 1] ?? '', files: [...t.files] });
  }
  return out;
}

/** Adds the files' new rows, and fills in the categories the tool is sure of. Forecasts can look back at what is in them. */
export function takeIn(book: Book, statements: Statement[], now: string): Book {
  const next = inOrder(statements).reduce((b, s) => addStatement(b, s, now).book, book);
  return withForecasts(next.rows.length === book.rows.length ? next : { ...next, rows: fillIn(next.rows, matcherFor(next)) });
}

export interface Chosen {
  book: Book;
  /** Other rows the choice settled as well, such as the same payee again. */
  also: Txn[];
}

/** Your choice for one row. Rows still waiting that it makes the tool sure of are filled in too. */
export function choose(book: Book, id: string, category: string): Chosen {
  const mine = book.rows.map((r) => (r.id === id ? { ...r, category, by: 'you' as const } : r));
  const next = { ...book, rows: mine };
  const rows = fillIn(mine, matcherFor(next));
  return { book: withForecasts({ ...next, rows }), also: rows.filter((r, i) => r !== mine[i]) };
}

/** One category in one month. Spending counts as positive, and so does money in for an income category. */
export interface MonthLine {
  name: string;
  income: boolean;
  actual: number;
  /** Null when the sheet has no forecast for this month. */
  forecast: number | null;
  rows: number;
}

/** The month's categories in the planning tab's order. Ones without a figure or a forecast are left out. */
export function monthLines(book: Book, totals: Totals, month: string): MonthLine[] {
  const ahead = book.forecast[month];
  const figures = figuresOf(book, totals);
  return bankColumns(book)
    .map((c) => ({ name: c.name, income: c.income, actual: soFar(book, figures, totals, c, month), forecast: ahead?.[c.key] ?? null, rows: rowCount(totals, c, month) }))
    .filter((l) => l.rows > 0 || !!l.actual || !!l.forecast);
}

export interface MonthSummary {
  lines: MonthLine[];
  /** Categories in use this month that the planning tab doesn't have. */
  others: { name: string; spent: number; rows: number }[];
  spending: { actual: number; forecast: number | null };
  income: { actual: number; forecast: number | null };
}

export function monthSummary(book: Book, month: string, totals: Totals = addUp(book.rows)): MonthSummary {
  const lines = monthLines(book, totals, month);
  const sum = (income: boolean) => {
    const some = lines.filter((l) => l.income === income);
    return {
      actual: some.reduce((n, l) => n + l.actual, 0),
      forecast: some.some((l) => l.forecast !== null) ? some.reduce((n, l) => n + (l.forecast ?? 0), 0) : null,
    };
  };
  return { lines, others: unplanned(book, [month]), spending: sum(false), income: sum(true) };
}

/** A category's rows in a month, biggest first. */
export const rowsOf = (book: Book, category: string, month: string) =>
  book.rows.filter((r) => r.category && catKey(r.category) === catKey(category) && rowMonth(r) === month).sort((a, b) => Math.abs(spent(b)) - Math.abs(spent(a)));

/** The first and last month with a figure. */
export function monthSpan(book: Book): { first: string; last: string; lastWithRows: string } | null {
  let first = '';
  let lastWithRows = '';
  for (const r of book.rows) {
    const m = rowMonth(r);
    if (!first || m < first) first = m;
    if (m > lastWithRows) lastWithRows = m;
  }
  if (!first) return null;
  const last = Object.keys(book.forecast).reduce((a, b) => (b > a ? b : a), lastWithRows);
  return { first: Object.keys(book.typed).reduce((a, b) => (b < a ? b : a), first), last, lastWithRows };
}
