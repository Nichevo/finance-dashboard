/**
 * The way back to a normal spreadsheet: a copy of everything as an .xlsx file,
 * with one simple formula for each monthly total. It is made again after every
 * change, so it is there even when the tool isn't.
 */
import { strFromU8, unzipSync } from 'fflate';
import { rowMonth, spent, type Book, type PlanColumn, type Txn } from './book';
import { dateLabel, monthRange, toSerial } from './dates';
import { makeXlsx, type Maker, type OutCell, type OutTab } from './makeXlsx';
import { COLUMNS, TABLE_NAMES } from './statements';
import { catKey } from './text';
import { addUp, figure, unplanned } from './totals';
import { monthSpan } from './work';
import { colLetters } from './xlsx';

const PROGRAM = 'Finance Tool';
const ROWS = 'Bank rows';
/** What the category column says for a row that still needs one. Rows that don't count have nothing there. */
const UNDECIDED = 'To decide';

/**
 * What a formula looks for: the heading of its column. A few signs mean something else there, such as "?" for any
 * letter, so a heading with one of those is written into the formula, where it can be marked as plain text.
 */
const lookFor = (name: string, heading: string) => (/[*?~]|^[<=>]/.test(name) ? `"=${name.replace(/[*?~]/g, '~$&').replace(/"/g, '""')}"` : heading);

const first = (month: string) => toSerial(`${month}-01`);
const head = (names: string[]): OutCell[] => names.map((v) => ({ v, look: 'head' }));

/** Every bank row, oldest first. */
function rowsTab(rows: Txn[], nameOf: (category: string) => string): OutTab {
  const byDate = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return {
    name: ROWS,
    widths: [12, 10, 11, 36, 36, 12, 9, 12, 24, 22],
    freeze: { rows: 1, columns: 0, start: Math.max(2, byDate.length - 28) },
    filter: true,
    rows: [
      head(['Date', 'Month', 'Account', 'Paid to', 'Note', 'Amount', 'Currency', 'Spent (NZ$)', 'Category', 'Bank’s id']),
      ...byDate.map((r, i): (OutCell | undefined)[] => [
        { v: toSerial(r.date), look: 'day' },
        // A row that was moved to another month keeps the month it was given.
        { v: first(rowMonth(r)), f: r.month ? undefined : `DATE(YEAR(A${i + 2}),MONTH(A${i + 2}),1)`, look: 'month' },
        { v: TABLE_NAMES[r.kind] },
        { v: r.who },
        { v: r.note },
        { v: r.amount, look: 'money' },
        { v: r.currency },
        { v: spent(r), look: 'money' },
        { v: r.category === undefined ? UNDECIDED : r.category && nameOf(r.category) },
        { v: r.raw[COLUMNS[r.kind].indexOf(r.kind === 'wise' ? 'TransferWise ID' : 'Unique Id')] },
      ]),
    ],
  };
}

type Figure = (c: PlanColumn, month: string, column: string, row: number) => OutCell;

/** A month in each row and a category in each column. The sums leave out the last ones, as the planning tab does. */
function monthsTab(name: string, months: string[], plan: PlanColumn[], others: PlanColumn[], figure: Figure): OutTab {
  const spending = plan.filter((c) => !c.income);
  const income = plan.filter((c) => c.income);
  const columns = [...spending, ...income, ...others];
  const letters = columns.map((_, i) => colLetters(i + 4));
  const sumOf = (from: number, n: number, row: number, figures: OutCell[]): OutCell => ({
    v: figures.slice(from, from + n).reduce((sum, c) => sum + Number(c.v), 0),
    f: n ? `SUM(${letters[from]}${row}:${letters[from + n - 1]}${row})` : undefined,
    look: 'total',
  });
  return {
    name,
    widths: [11, 13, 13, ...columns.map((c) => Math.max(11, c.name.length + 2))],
    freeze: { rows: 1, columns: 1, start: Math.max(2, months.length - 12) },
    rows: [
      head(['Month', 'All spending', 'All income', ...columns.map((c) => c.name)]),
      ...months.map((m, i): OutCell[] => {
        const row = i + 2;
        const figures = columns.map((c, n) => figure(c, m, letters[n], row));
        return [{ v: first(m), look: 'month' }, sumOf(0, spending.length, row, figures), sumOf(spending.length, income.length, row, figures), ...figures];
      }),
    ],
  };
}

function aboutTab(now: string): OutTab {
  const lines = [
    `A copy of everything in your Finance Tool, made on ${dateLabel(now.slice(0, 10))}.`,
    '',
    `${ROWS} has every row from your statements. A row without a category isn’t counted, and “${UNDECIDED}” still needs one.`,
    'Monthly totals adds the rows up, with one formula for each figure. A number in blue was typed into your planning tab.',
    'Forecast has your planning tab’s numbers for the months ahead.',
    '',
    'To carry on without the tool:',
    `1. Type or paste new rows at the bottom of ${ROWS}, and copy the Month formula down.`,
    '2. In Monthly totals, copy the last row down for each new month and change its date.',
    '',
    'If you change this file, the tool leaves it alone and makes its next copy under another name.',
  ];
  return { name: 'About this copy', widths: [110], rows: lines.map((v, i) => [{ v, look: i ? 'plain' : 'head' }]) };
}

/** The whole book as an .xlsx file. `from` says which version of the master file it was made from. */
export function spreadsheetOf(book: Book, from: string, now: string): Uint8Array {
  const span = monthSpan(book);
  const months = span ? monthRange(span.first, span.lastWithRows) : [];
  const others = unplanned(book, months).map((o): PlanColumn => ({ name: o.name, income: false }));
  // Categories count as the same whatever their capitals, and the formulas match on the heading.
  const names = new Map([...others, ...book.plan].map((c) => [catKey(c.name), c.name]));
  const totals = addUp(book.rows);
  const actual = monthsTab('Monthly totals', months, book.plan, others, (c, m, column, row) => {
    const v = figure(book, totals, c, m);
    if (book.typed[m]?.[catKey(c.name)] !== undefined) return { v, look: 'typed' };
    const extra = book.extra[m]?.[catKey(c.name)] ?? 0;
    const more = extra ? `${extra < 0 ? '-' : '+'}${Math.abs(extra)}` : '';
    return { v, f: `${c.income ? '-' : ''}SUMIFS('${ROWS}'!$H:$H,'${ROWS}'!$I:$I,${lookFor(c.name, `${column}$1`)},'${ROWS}'!$B:$B,$A${row})${more}`, look: 'total' };
  });
  const ahead = Object.keys(book.forecast).sort();
  const forecast = monthsTab('Forecast', ahead.length ? monthRange(ahead[0], ahead[ahead.length - 1]) : [], book.plan, [], (c, m) => ({ v: book.forecast[m]?.[catKey(c.name)] ?? 0, look: 'typed' }));
  const maker: Maker = { program: PROGRAM, from };
  return makeXlsx([actual, forecast, rowsTab(book.rows, (c) => names.get(catKey(c)) ?? c), aboutTab(now)], maker);
}

/** Which version of the master file this copy was made from. Null when something other than the tool saved it last. */
export function madeFrom(bytes: Uint8Array): string | null {
  try {
    const files = unzipSync(bytes, { filter: (f) => f.name === 'docProps/app.xml' || f.name === 'docProps/core.xml' });
    if (!strFromU8(files['docProps/app.xml']).includes(`<Application>${PROGRAM}</Application>`)) return null;
    return strFromU8(files['docProps/core.xml']).match(/<dc:identifier>([^<]*)<\/dc:identifier>/)?.[1] ?? null;
  } catch {
    return null;
  }
}
