/**
 * The holdings table: months going down with a row for each year, and what you own and owe across, in blocks. It shows
 * what everything is worth, or what was paid in, what it gained, or what it returned.
 */
import type { Book } from './book';
import { addMonths } from './dates';
import { valueDate, type Holding, type Sums, type Worths } from './holdings';
import type { Hidden, Why } from './planHide';
import type { TableRow } from './planTable';
import { rateOf, type Earned } from './returns';

export type Show = 'worth' | 'paid' | 'gain' | 'rate';

export interface HoldingColumn {
  key: string;
  name: string;
  /** What it says over the column. */
  heading: string;
  /** One of them, or something about all that are in its block: what they are worth, or one more figure about that. */
  is: 'one' | 'total' | 'added' | 'growth' | 'return';
  /** What it is about. */
  of: Holding[];
  sums: Sums;
  /** Whether it can have a return. For a loan that is what it costs. */
  earns?: 'gains' | 'costs';
  /** Why it is hidden, when it is in view all the same. */
  hidden?: Why;
  /** Hidden ones that this total counts, when they are worth something in the months that are shown. */
  also?: string[];
}

export interface HoldingBlock {
  key: string;
  name: string;
  /** Its first column is its total, so it can fold away behind it. */
  folds: boolean;
  open: boolean;
  columns: HoldingColumn[];
}

export const WEALTH = 'wealth';
/** The kinds that make up your wealth, and what they are called together. */
export const KINDS_COUNTED = { investment: 'Investments', loan: 'Loans and cards', account: 'Accounts' } as const;

const COLOURS: Record<string, string> = { [WEALTH]: 'grey', investment: 'c0', loan: 'c4', account: 'c3' };
const APART = ['c2', 'c5', 'c8', 'c6'];
/** The colour of a block, from the planning table's. What stands apart takes turns in the ones that the others don't have. */
export const holdingColour = (blocks: HoldingBlock[], b: HoldingBlock) => COLOURS[b.key] ?? (b.key.startsWith('rate') ? 'grey' : APART[blocks.filter((x) => x.key.startsWith('apart')).indexOf(b) % APART.length]);

/** What a loan costs is only known when the plan has its interest and what is paid off. */
const earnsOf = (h: Holding): HoldingColumn['earns'] => (h.is === 'investment' ? 'gains' : h.is === 'loan' && h.interest && h.paid?.length ? 'costs' : undefined);

export interface HoldingOptions {
  show: Show;
  /** The keys of blocks that are folded. */
  folded: ReadonlySet<string>;
  /** The months that are shown. */
  months: string[];
  hidden?: Hidden;
  /** Whether the hidden ones are in view as well. */
  all?: boolean;
}

/** The columns in view, block by block. */
export function holdingBlocks(book: Book, w: Worths, { show, folded, months, hidden = new Map(), all }: HoldingOptions): HoldingBlock[] {
  const { holdings } = book;
  const isShown = (h: Holding) => all || !hidden.has(h.key);
  const one = (h: Holding): HoldingColumn => {
    const [earns, why] = [earnsOf(h), hidden.get(h.key)];
    return { key: h.key, name: h.name, heading: h.name, is: 'one', of: [h], sums: w.of([h]), ...(earns ? { earns } : {}), ...(why ? { hidden: why } : {}) };
  };
  /** Only what has a figure of this kind: a card is worth something, but it has no return. */
  const hasFigure = (h: Holding) => show === 'worth' || earnsOf(h) === 'gains' || (show === 'rate' && earnsOf(h) === 'costs');
  const blocks: HoldingBlock[] = [];
  const add = (key: string, name: string, columns: HoldingColumn[], folds = false) => {
    if (columns.length) blocks.push({ key, name, folds, open: !folds || !folded.has(key), columns: folds && folded.has(key) ? columns.slice(0, 1) : columns });
  };

  const alsoIn = (some: Holding[]) => {
    const names = all ? [] : some.filter((h) => hidden.has(h.key) && months.some((m) => Math.abs(w.at(m, h.key) ?? 0) >= 0.005)).map((h) => h.name);
    return names.length ? { also: names } : {};
  };
  const counted = holdings.filter((h) => h.is in KINDS_COUNTED);
  if (counted.length) add(WEALTH, 'Totals', [{ key: WEALTH, name: 'Wealth', heading: 'Wealth', is: 'total', of: counted, sums: w.of(counted), ...alsoIn(counted) }]);
  for (const [is, name] of Object.entries(KINDS_COUNTED)) {
    const own = holdings.filter((h) => h.is === is && hasFigure(h));
    const shown = own.filter(isShown).map(one);
    if (!shown.length) continue;
    const sums = w.of(own);
    const about = (what: 'total' | 'added' | 'growth' | 'return', name: string, heading = name): HoldingColumn => ({ key: `${is} ${what}`, name, heading, is: what, of: own, sums, ...(is === 'investment' ? { earns: 'gains' } : {}) });
    const total = { ...about('total', `${name}, total`, show === 'worth' ? 'Total' : 'All of them'), ...(show === 'rate' && is === 'loan' ? { earns: 'costs' as const } : {}), ...alsoIn(own) };
    const more = is === 'investment' && show === 'worth' ? [about('added', 'Added to your investments', 'Added'), about('growth', 'Growth of your investments', 'Growth'), about('return', 'Return on your investments, 12 months', 'Return, 12 months')] : [];
    const folds = own.length > 1 || more.length > 0;
    add(is, show === 'rate' && is === 'loan' ? 'What loans cost' : name, folds ? [total, ...more, ...shown] : shown, folds);
  }
  if (show !== 'worth') return blocks;
  const apart = holdings.filter((h) => !(h.is in KINDS_COUNTED));
  // In the sheet's order, under the headings that they have there, with the exchange rates at the end.
  for (const is of ['apart', 'rate'] as const) {
    const some = apart.filter((h) => h.is === is);
    for (const under of new Set(some.map((h) => h.under ?? ''))) add(`${is} ${under}`, under || (is === 'rate' ? 'Exchange rates' : 'Not in your wealth'), some.filter((h) => (h.under ?? '') === under && isShown(h)).map(one));
  }
  return blocks;
}

/** From which month to which one a row is about. Values are for one day, so a time starts with the values before it. */
export function spanOf(w: Pick<Worths, 'months'>, row: Exclude<TableRow, { is: 'now' }>): [from: string, to: string] {
  if (row.is === 'month') return [addMonths(row.when, -1), row.when];
  return [`${Number(row.when) - 1}-12`, w.months.findLast((m) => m.startsWith(row.when)) ?? `${row.when}-12`];
}
/** The same for its return, which for a month is about the twelve months up to it. */
export const yearTo = (w: Pick<Worths, 'months'>, row: Exclude<TableRow, { is: 'now' }>): [from: string, to: string] => (row.is === 'month' ? [addMonths(row.when, -12), row.when] : spanOf(w, row));

export interface HoldingFigure {
  /** Undefined when the cell is empty. */
  n?: number;
  as: 'money' | 'percent' | 'rate';
  /** The day that a return started, when that is less than a year before. */
  since?: string;
  /** Set when there is no return because hardly anything was in it for most of the time. */
  isThin?: true;
}

const returnOf = (its: Earned | undefined): HoldingFigure => ({ n: rateOf(its), as: 'percent', ...(its && !its.isYearly ? { since: its.since } : {}), ...(its?.isThin ? { isThin: true } : {}) });

export function holdingAt(w: Worths, show: Show, row: TableRow, c: HoldingColumn): HoldingFigure {
  if (row.is === 'now') return { as: 'money' };
  const [from, to] = spanOf(w, row);
  if (c.is === 'added') return { n: c.sums.added(from, to), as: 'money' };
  if (c.is === 'growth') return { n: c.sums.growth(from, to), as: 'money' };
  if (c.is === 'return' || (show === 'rate' && c.key !== WEALTH)) return returnOf(c.earns && c.sums.earned(...yearTo(w, row)));
  if (show === 'worth' || c.key === WEALTH) return { n: c.sums.worth(to), as: c.of[0]?.is === 'rate' ? 'rate' : 'money' };
  if (c.sums.worth(to) === undefined) return { as: 'money' };
  return { n: show === 'paid' ? c.sums.added(null, to) : c.sums.growth(null, to), as: 'money' };
}

/** The rows at the bottom: how it all went up to the last values, and what is expected of it. */
export type Summary = 'paid' | 'gain' | 'twelve' | 'all' | 'expected';

export function summaryAt(w: Worths, what: Summary, c: HoldingColumn): HoldingFigure {
  const as = what === 'paid' || what === 'gain' ? 'money' : 'percent';
  if (what === 'expected') return { as, n: c.is === 'one' ? c.of[0].rate : c.key === 'investment total' ? expectedOf(w, c) : undefined };
  if (!c.earns || (c.is !== 'one' && c.is !== 'total') || (c.earns === 'costs' && as === 'money')) return { as };
  if (what === 'paid') return { as, n: c.sums.added(null, w.last) };
  if (what === 'gain') return { as, n: c.sums.growth(null, w.last) };
  return returnOf(c.sums.earned(what === 'twelve' ? addMonths(w.last, -12) : null, w.last));
}

/** What all of them together are expected to grow in a year, going by what each of them is worth now. */
function expectedOf(w: Worths, { of, sums }: HoldingColumn): number | undefined {
  const now = sums.worth(w.last);
  return now && of.some((h) => h.rate) ? of.reduce((n, h) => n + (w.at(w.last, h.key) ?? 0) * (h.rate ?? 0), 0) / now : undefined;
}

/** The day of the values in a row, or of the last ones of a year. */
export const dayOf = (book: Book, w: Pick<Worths, 'months'>, row: Exclude<TableRow, { is: 'now' }>) => valueDate(book, spanOf(w, row)[1]);
