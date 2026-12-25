/**
 * The holdings in the spreadsheet copy: what everything is worth in every month, what was paid in, and the returns.
 * Each month goes on from the one above it with a simple formula, so that it works without the tool as well. Only the
 * returns are plain numbers.
 */
import { spent, type Book } from './book';
import { AHEAD, bankSum, COLOURS, first, NOTE, PAST, ROWS } from './copyParts';
import { addMonths, toSerial } from './dates';
import type { Figures } from './figures';
import { hiddenHoldings, worthAt } from './holdingEdit';
import { signOf, VALUE_DAY, valueDate, worthsOf, type Holding, type Worths } from './holdings';
import { holdingBlocks, holdingColour, KINDS_COUNTED, summaryAt, WEALTH, type HoldingBlock, type HoldingColumn } from './holdingsTable';
import type { OutCell, OutTab } from './makeXlsx';
import { rateOf } from './returns';
import { catKey } from './text';
import { worthFormula } from './worthEntry';
import { colLetters } from './xlsx';

export const HOLDINGS = 'Holdings';
export const RETURNS = 'Returns';
/** The first row below the names and the expected growth. */
const TOP = 4;
/** The first column behind the months and their days. */
const LEFT = 3;

/** Where the planning tab has a figure, and where it has the name of a category. Undefined when it doesn't. */
export interface PlanningCells {
  at(key: string, month: string): string | undefined;
  nameOf(key: string): string | undefined;
}

interface Column {
  key: string;
  heading: string;
  /** The name over it, when it is the first of its block. */
  band?: string;
  fills: [string, string, string];
  isTotal?: boolean;
  /** How many levels down it folds away, and whether it is folded away now. */
  fold?: number;
  hidden?: boolean;
  growth?: number;
  /** What it has for the month with this number, which is in this row. */
  cell(i: number, row: number): OutCell | undefined;
}

const isNear = (a: number, b: number) => Math.abs(a - b) < 0.005;
const signed = (n: number) => `${n < 0 ? '-' : '+'}${Number(Math.abs(n).toPrecision(12))}`;
/** Wide enough for each word of a heading, and for the name over it when there is nothing beside it. */
const widthOf = (heading: string, alone = '') => Math.max(9, alone.length + 1, ...heading.split(/\s/).map((word) => word.length + 2));
/** Without the plus that it starts with. */
const formula = (parts: string) => parts.replace(/^\+/, '') || undefined;

/** Where these tabs have something for a month. Undefined when they don't. */
type CellOf = (key: string, month: string) => string | undefined;

/** Every month going down, with what each of them was worth or will be. What was paid into the investments is behind that. */
function monthsTab(book: Book, figures: Figures, planning: PlanningCells, w: Worths, blocks: HoldingBlock[]): { tab: OutTab; cellOf: CellOf } {
  const { months } = w;
  const plan = new Map(book.plan.map((c) => [c.key, c]));
  const letters = new Map<string, string>();
  const cellIn = (key: string, row: number | string) => `${letters.get(key)}${row}`;

  /** The exchange rate for the month with this number: its own, or the last one before it. */
  const rateCell = (name: string, i: number) => {
    const key = book.holdings.find((h) => h.is === 'rate' && catKey(h.name) === name)?.key;
    const at = key ? months.findLastIndex((m, n) => n <= i && typeof book.worth[m]?.[key] === 'number') : -1;
    return at < 0 ? undefined : cellIn(key!, TOP + at);
  };
  /** What the plan pays into it for a month, as a formula and what that comes to. */
  const planned = (h: Holding, month: string, keys = h.paid ?? []): { f: string; n: number } => {
    const m = h.later ? addMonths(month, -1) : month;
    const parts = keys.flatMap((key) => {
      const [cell, sign] = [planning.at(key, m), signOf(plan.get(key))];
      return cell ? [{ f: `${sign < 0 ? '-' : '+'}${cell}`, n: sign * (figures.at(m, key) ?? 0) }] : [];
    });
    if (h.plus) parts.push({ f: signed(h.plus), n: h.plus });
    return { f: parts.map((p) => p.f).join(''), n: parts.reduce((n, p) => n + p.n, 0) };
  };

  const worthCell = (h: Holding, i: number, row: number): OutCell | undefined => {
    const v = w.at(months[i], h.key);
    if (v === undefined) return undefined;
    const entry = worthAt(book, months[i], h.key);
    if (entry !== null) {
      const look = h.is === 'rate' ? 'rate' : months[i] > w.last ? 'typed' : 'total';
      return { v, f: typeof entry === 'string' ? worthFormula(entry, (name) => rateCell(name, i)).slice(1) : undefined, look };
    }
    const above = cellIn(h.key, row - 1);
    const grows = h.rate !== undefined || h.is === 'investment';
    const { f, n } = planned(h, months[i]);
    const before = w.at(months[i - 1], h.key) ?? 0;
    // Where the tool knows better than this, its own figure is there instead.
    const isRight = isNear(v, before + (before * (h.rate ?? 0)) / 12 + n);
    return { v, f: isRight ? `${above}${grows ? `+${above}*${cellIn(h.key, `$${TOP - 1}`)}/12` : ''}${f}` : undefined, look: 'total' };
  };

  /** What was paid into an investment up to each month. */
  const paidInto = (h: Holding): Column['cell'] => {
    const sums = w.of([h]);
    const start = w.startOf(h.key);
    const begin = months.findIndex((m, i) => w.at(m, h.key) !== undefined && (!start || valueDate(book, months[i]) >= start.date));
    const valued = months.findLastIndex((m) => book.worth[m]?.[h.key] !== undefined);
    const banks = (h.paid ?? []).filter((k) => !plan.get(k)?.holds);
    const rows = book.rows.filter((r) => banks.includes(catKey(r.category ?? '')));
    /** The bank rows since the values of the month before, on their own days, and what else the plan has for the month. */
    const really = (i: number, row: number) => {
      const [from, to] = [i > begin ? valueDate(book, months[i - 1]) : '', valueDate(book, months[i])];
      const when = `${from && `'${ROWS}'!$A:$A,">"&$B${row - 1},`}'${ROWS}'!$A:$A,"<="&$B${row}`;
      const known = banks.filter((k) => planning.nameOf(k));
      const other = planned({ ...h, plus: i > begin ? h.plus : undefined, later: undefined }, months[i], (h.paid ?? []).filter((k) => !banks.includes(k)));
      return {
        f: known.map((k) => `+${bankSum(plan.get(k)?.name ?? k, planning.nameOf(k)!, when)}`).join('') + other.f,
        n: rows.reduce((n, r) => (r.date > from && r.date <= to && known.includes(catKey(r.category!)) ? n + spent(r) : n), other.n),
      };
    };
    return (i, row) => {
      if (begin < 0 || i < begin) return undefined;
      const v = sums.added(null, months[i]);
      const [above, before] = i > begin ? [cellIn(`paid ${h.key}`, row - 1), sums.added(null, months[i - 1])] : ['', 0];
      const { f, n } = start && i === begin ? { f: `+${cellIn(h.key, row)}`, n: start.amount } : i <= valued && months[i] <= figures.over ? really(i, row) : planned(h, months[i]);
      const rest = v - before - n;
      return { v, f: formula(above + f + (isNear(rest, 0) ? '' : signed(rest))), look: 'total' };
    };
  };

  const columns: Column[] = [];
  const add = (name: string, colour: string, all: Omit<Column, 'fills' | 'band'>[]) => columns.push(...all.map((c, i) => ({ ...c, fills: COLOURS[colour], ...(i ? {} : { band: name }) })));
  const total = (key: string, heading: string, valueAt: (month: string) => number | undefined, f: (row: number) => string): Omit<Column, 'fills' | 'band'> => ({
    key, heading,
    isTotal: true,
    cell: (i, row) => {
      const v = valueAt(months[i]);
      return v === undefined ? undefined : { v, f: f(row), look: 'sum' };
    },
  });
  const sumOf = (some: string[]) => (row: number) => (some.length > 1 ? `SUM(${cellIn(some[0], row)}:${cellIn(some[some.length - 1], row)})` : cellIn(some[0], row));
  const onesOf = (b: HoldingBlock) => b.columns.filter((c) => c.is === 'one');
  const foldOf = (b: HoldingBlock, c: HoldingColumn) => ({ fold: (b.folds ? 1 : 0) + (c.hidden ? 1 : 0), hidden: !!c.hidden });
  const counted = blocks.filter((b) => b.key in KINDS_COUNTED);
  for (const b of [...blocks.filter((x) => x.key === WEALTH), ...counted]) {
    const [head] = b.columns;
    const parts = b.key === WEALTH ? counted.map((x) => x.columns[0].key) : onesOf(b).map((c) => c.key);
    add(b.name, holdingColour(blocks, b), [
      ...(head.is === 'total' ? [total(head.key, head.heading, (m) => head.sums.worth(m), b.key === WEALTH ? (row) => parts.map((k) => cellIn(k, row)).join('+') : sumOf(parts))] : []),
      ...onesOf(b).map((c) => ({ key: c.key, heading: c.heading, growth: c.of[0].rate, ...foldOf(b, c), cell: (i: number, row: number) => worthCell(c.of[0], i, row) })),
    ]);
  }
  const investments = blocks.find((b) => b.key === 'investment');
  if (investments) {
    const [{ key, sums }] = investments.columns;
    const ones = onesOf(investments);
    const isThere = (m: string) => sums.worth(m) !== undefined;
    add('Paid in so far', 'c7', [
      total('paid', 'Total', (m) => (isThere(m) ? sums.added(null, m) : undefined), sumOf(ones.map((c) => `paid ${c.key}`))),
      total('gain', 'Gain', (m) => (isThere(m) ? sums.growth(null, m) : undefined), (row) => `${cellIn(key, row)}-${cellIn('paid', row)}`),
      ...ones.map((c) => ({ key: `paid ${c.key}`, heading: c.heading, ...foldOf(investments, c), cell: paidInto(c.of[0]) })),
    ]);
  }
  for (const b of blocks.filter((x) => x.key !== WEALTH && !counted.includes(x))) {
    add(b.name, holdingColour(blocks, b), b.columns.map((c) => ({ key: c.key, heading: c.heading, growth: c.of[0].rate, ...foldOf(b, c), cell: (i: number, row: number) => worthCell(c.of[0], i, row) })));
  }
  columns.forEach((c, i) => letters.set(c.key, colLetters(i + LEFT)));

  const over = months.filter((m) => m <= w.last).length;
  const tab: OutTab = {
    name: HOLDINGS,
    widths: [17, 13, ...columns.map((c, i) => widthOf(c.heading, columns[i + 1] && !columns[i + 1].band ? '' : c.band))],
    folds: [0, 0, ...columns.map((c) => c.fold ?? 0)],
    hidden: [false, false, ...columns.map((c) => !!c.hidden)],
    freeze: { rows: TOP - 1, columns: 1, start: Math.max(TOP, TOP + over - 14) },
    rows: [
      [{}, {}, ...columns.map((c): OutCell => ({ v: c.band, look: 'band', fill: c.fills[0] }))],
      [{ v: 'Month', look: 'head' }, { v: 'Values of', look: 'head' }, ...columns.map((c): OutCell => ({ v: c.heading, look: 'head', fill: c.fills[c.isTotal ? 1 : 2] }))],
      [{ v: 'Expected a year', look: 'head' }, {}, ...columns.map((c): OutCell => ({ v: c.growth, look: 'growth', fill: c.fills[c.isTotal ? 1 : 2] }))],
      ...months.map((m, i) => {
        const row = TOP + i;
        const day: OutCell = { v: toSerial(valueDate(book, m)), f: book.days[m] ? undefined : `A${row}+${VALUE_DAY - 1}`, look: 'day' };
        const cells = columns.map((c) => {
          const cell = c.cell(i, row);
          return c.isTotal ? { ...cell, fill: c.fills[1] } : cell;
        });
        return [{ v: first(m), look: 'month' as const, fill: m > w.last ? AHEAD : PAST }, day, ...cells];
      }),
    ],
  };
  const rows = new Map(months.map((m, i) => [m, TOP + i]));
  return { tab, cellOf: (key, month) => (letters.has(key) && rows.has(month) ? `${HOLDINGS}!${cellIn(key, rows.get(month)!)}` : undefined) };
}

/** How each investment did so far and in every year, and what the loans cost. */
function returnsTab(w: Worths, blocks: HoldingBlock[], cellOf: CellOf): OutTab {
  const columns = blocks.flatMap((b) => b.columns.map((c, i) => ({ ...c, b, fills: COLOURS[holdingColour(blocks, b)], ...(i ? {} : { band: b.name }) }))).map((c, i) => ({ ...c, letter: colLetters(i + 2) }));
  type Cell = (c: (typeof columns)[number]) => OutCell | undefined;
  const line = (label: string, fill: string, cell: Cell): (OutCell | undefined)[] => [{ v: label, look: 'head', fill }, ...columns.map((c) => (c.is === 'one' ? cell(c) : { ...cell(c), fill: c.fills[1] }))];
  const amounts = (row: number, v: Cell, ofOne: Cell): Cell => (c) => {
    const ones = columns.filter((x) => x.b === c.b && x.is === 'one');
    return c.is === 'one' ? ofOne(c) : { ...v(c), f: `SUM(${ones[0].letter}${row}:${ones[ones.length - 1].letter}${row})`, look: 'sum' };
  };
  const only = (kind: 'gains', cell: Cell): Cell => (c) => (c.earns === kind ? cell(c) : undefined);
  const percent = (of: (c: HoldingColumn) => number | undefined): Cell => (c) => ({ v: of(c), look: c.is === 'one' ? 'percent' : 'share' });
  const years = [...new Set(w.months.filter((m) => m <= w.last).map((m) => m.slice(0, 4)))];
  return {
    name: RETURNS,
    widths: [26, ...columns.map((c) => widthOf(c.heading, c.b.columns.length > 1 ? '' : c.band))],
    folds: [0, ...columns.map((c) => (c.b.folds && c.is === 'one' ? 1 : 0) + (c.hidden ? 1 : 0))],
    hidden: [false, ...columns.map((c) => !!c.hidden)],
    freeze: { rows: 2, columns: 1 },
    rows: [
      [{}, ...columns.map((c): OutCell => ({ v: c.band, look: 'band', fill: c.fills[0] }))],
      [{}, ...columns.map((c): OutCell => ({ v: c.heading, look: 'head', fill: c.fills[c.is === 'one' ? 2 : 1] }))],
      line('Worth now', NOTE, amounts(3, (c) => ({ v: c.sums.worth(w.last) ?? 0 }), (c) => ({ v: c.sums.worth(w.last) ?? 0, f: cellOf(c.key, w.last), look: 'total' }))),
      line('Paid in so far', NOTE, only('gains', amounts(4, (c) => ({ v: c.sums.added(null, w.last) }), (c) => ({ v: c.sums.added(null, w.last), f: cellOf(`paid ${c.key}`, w.last), look: 'total' })))),
      line('Gain so far', NOTE, only('gains', (c) => ({ v: c.sums.growth(null, w.last), f: `${c.letter}3-${c.letter}4`, look: c.is === 'one' ? 'total' : 'sum' }))),
      line('Return a year, so far', NOTE, percent((c) => summaryAt(w, 'all', c).n)),
      line('Return, last 12 months', NOTE, percent((c) => summaryAt(w, 'twelve', c).n)),
      ...years.map((y) => {
        const to = `${y}-12` < w.last ? `${y}-12` : w.last;
        return line(to === `${y}-12` ? y : `${y} so far`, PAST, percent((c) => rateOf(c.sums.earned(`${Number(y) - 1}-12`, to))));
      }),
      [],
      ...[
        'A return is the yearly interest at which a savings account would have come to the same, with every payment on its own day. For a loan it is what the loan costs.',
        'Something that was there for less than a year has what it grew in that time. There is no figure where hardly anything was in it for most of the time.',
        'These are plain numbers, because the tool works them out. For a year after these, this comes close: (worth at the end - worth at the start - paid in) / (worth at the start + half of what was paid in).',
      ].map((v) => [{ v }]),
    ],
  };
}

/** The tabs with the holdings. There are none when nothing is known about them. */
export function holdingTabs(book: Book, figures: Figures, planning: PlanningCells): { tabs: OutTab[]; cellOf: CellOf } {
  const w = worthsOf(book, figures);
  const options = { folded: new Set<string>(), months: w.months, hidden: hiddenHoldings(book, w), all: true };
  const blocks = holdingBlocks(book, w, { shows: ['worth'], ...options });
  if (!blocks.length || !w.months.length) return { tabs: [], cellOf: () => undefined };
  const { tab, cellOf } = monthsTab(book, figures, planning, w, blocks);
  const returns = holdingBlocks(book, w, { shows: ['rate'], ...options }).filter((b) => b.key !== WEALTH);
  return { tabs: [tab, ...(returns.length ? [returnsTab(w, returns, cellOf)] : [])], cellOf };
}
