/**
 * The holdings table: months going down with a row for each year, and what you own and owe across, in blocks. It shows
 * what everything is worth, what was paid in, what it gained and what it returned: one of these, or more side by side.
 */
import type { Book } from './book';
import { asHolding, type Borrowed } from './borrowed';
import { addMonths } from './dates';
import { valueDate, type Holding, type Sums, type Worths } from './holdings';
import type { Hidden, Why } from './planHide';
import { KEPT, type TableRow } from './planTable';
import { rateOf, type Earned } from './returns';

export type Show = 'worth' | 'paid' | 'gain' | 'rate';
/** All of them, in the order in which they stand side by side. */
export const SHOWS: readonly Show[] = ['worth', 'paid', 'gain', 'rate'];

export interface HoldingColumn {
  /** Its own, while columns that say something about the same holding or total have the same key. */
  id: string;
  key: string;
  name: string;
  /** Which figure it has. */
  show: Show;
  /** Set for the first one with its key, which has what is only said once, such as the rows at the bottom. */
  leads: boolean;
  /** What it says over the column. */
  heading: string;
  /** One of them, something about all that are in its block (what they are worth, or one more figure about that), or a column of another table. */
  is: 'one' | 'total' | 'added' | 'growth' | 'return' | 'other';
  /** What it is about. */
  of: Holding[];
  sums: Sums;
  /** Whether it can have a return. For a loan that is what it costs. */
  earns?: 'gains' | 'costs';
  /** Why it is hidden, when it is in view all the same. */
  hidden?: Why;
  /** Hidden ones that this total counts, when they are worth something in the months that are shown. */
  also?: string[];
  /** Set when it is kept in view: the colour of the block that it comes from. */
  colour?: string;
  /** Set on a total that is kept in view: the block that still folds away behind it. */
  folds?: { key: string; open: boolean };
  /** Set when it is a column of another table, which is kept in view here as well. */
  from?: Borrowed;
}

export const columnId = (key: string, show: Show) => `${show} ${key}`;
/** What the column with this id is about. */
export const keyIn = (id: string) => id.slice(id.indexOf(' ') + 1);

export interface HoldingBlock {
  key: string;
  name: string;
  /** It starts with its total, so it can fold away behind that. */
  folds: boolean;
  open: boolean;
  /** Which one it is of those that stand apart, counted from 0, for its colour. */
  nth?: number;
  columns: HoldingColumn[];
}

export const WEALTH = 'wealth';
/** The kinds that make up your wealth, and what they are called together. */
export const KINDS_COUNTED = { investment: 'Investments', loan: 'Loans and cards', account: 'Accounts' } as const;

const COLOURS: Record<string, string> = { [WEALTH]: 'grey', investment: 'c0', loan: 'c4', account: 'c3' };
const APART = ['c2', 'c5', 'c8', 'c6'];
/** The colour of a block, from the planning table's. What stands apart takes turns in the ones that the others don't have. */
export const holdingColour = (b: Pick<HoldingBlock, 'key' | 'nth'>) => COLOURS[b.key] ?? (b.nth === undefined ? 'grey' : APART[b.nth % APART.length]);

/** What a loan costs is only known when the plan has its interest and what is paid off. */
const earnsOf = (h: Holding): HoldingColumn['earns'] => (h.is === 'investment' ? 'gains' : h.is === 'loan' && h.interest && h.paid?.length ? 'costs' : undefined);

export interface HoldingOptions {
  shows: readonly Show[];
  /** The keys of blocks that are folded. */
  folded: ReadonlySet<string>;
  /** The months that are shown. */
  months: string[];
  hidden?: Hidden;
  /** Whether the hidden ones are in view as well. */
  all?: boolean;
  /** What comes first, by key, in a block of its own and in this order. */
  kept?: string[];
  /** The ones of those that come from another table. */
  borrowed?: Borrowed[];
}

/** The columns in view, block by block. */
export function holdingBlocks(book: Book, w: Worths, { shows: some, folded, months, hidden = new Map(), all, kept = [], borrowed = [] }: HoldingOptions): HoldingBlock[] {
  const { holdings } = book;
  const shows = SHOWS.filter((s) => some.includes(s));
  const isShown = (h: Holding) => all || !hidden.has(h.key);
  /** Only what has a figure of this kind: a card is worth something, but it has no return. */
  const hasFigure = (h: Holding, show: Show) => show === 'worth' || earnsOf(h) === 'gains' || (show === 'rate' && earnsOf(h) === 'costs');
  const column = (c: Omit<HoldingColumn, 'id' | 'leads'>, leads = true): HoldingColumn => ({ ...c, id: columnId(c.key, c.show), leads });
  const columnsOf = (h: Holding, own: readonly Show[]): HoldingColumn[] => {
    const [earns, why, sums] = [earnsOf(h), hidden.get(h.key), w.of([h])];
    return own.map((show, i) => column({ key: h.key, name: h.name, heading: h.name, show, is: 'one', of: [h], sums, ...(earns ? { earns } : {}), ...(why ? { hidden: why } : {}) }, !i));
  };
  const blocks: HoldingBlock[] = [];
  const taken: HoldingColumn[] = borrowed.map(asHolding);
  let apartSoFar = 0;
  const add = (key: string, name: string, columns: HoldingColumn[], folds = false) => {
    if (!columns.length) return;
    const open = !folds || !folded.has(key);
    const nth = key.startsWith('apart') ? apartSoFar++ : undefined;
    const colour = holdingColour({ key, nth });
    const rest = columns.filter((c) => !kept.includes(c.key));
    for (const c of columns) {
      // Away from its block, a name has to say what it is about.
      const heading = c.is === 'one' && key.startsWith('apart') ? `${c.name} (${name})` : c.is === 'total' && folds ? name : c.name;
      if (kept.includes(c.key)) taken.push({ ...c, heading, colour, ...(folds && c.is === 'total' && c.leads && rest.length ? { folds: { key, open } } : {}) });
    }
    const shown = open ? rest : rest.filter((c) => c.is === 'total');
    if (shown.length) blocks.push({ key, name, folds, open, ...(nth === undefined ? {} : { nth }), columns: shown });
  };

  const alsoIn = (some: Holding[]) => {
    const names = all ? [] : some.filter((h) => hidden.has(h.key) && months.some((m) => Math.abs(w.at(m, h.key) ?? 0) >= 0.005)).map((h) => h.name);
    return names.length ? { also: names } : {};
  };
  const counted = holdings.filter((h) => h.is in KINDS_COUNTED);
  // Your wealth is always what it is worth.
  if (counted.length) add(WEALTH, 'Totals', [column({ key: WEALTH, name: 'Wealth', heading: 'Wealth', show: 'worth', is: 'total', of: counted, sums: w.of(counted), ...alsoIn(counted) })]);
  const hasWorth = shows.includes('worth');
  for (const [is, name] of Object.entries(KINDS_COUNTED)) {
    const ownOf = (show: Show) => holdings.filter((h) => h.is === is && hasFigure(h, show));
    const shown = holdings.filter((h) => h.is === is && isShown(h)).flatMap((h) => columnsOf(h, shows.filter((s) => hasFigure(h, s))));
    if (!shown.length) continue;
    const isInvested = is === 'investment';
    const about = (what: 'total' | 'added' | 'growth' | 'return', show: Show, name: string, heading: string, leads = true): HoldingColumn => {
      const of = ownOf(show);
      const earns = isInvested ? 'gains' : is === 'loan' && show === 'rate' ? 'costs' : undefined;
      return column({ key: `${is} ${what}`, name, heading, show, is: what, of, sums: w.of(of), ...(earns ? { earns } : {}), ...(what === 'total' && leads ? alsoIn(of) : {}) }, leads);
    };
    const totals = shows.filter((s) => ownOf(s).length > 1 || (isInvested && s === 'worth')).map((s, i) => about('total', s, `${name}, total`, hasWorth ? 'Total' : 'All of them', !i));
    const more = isInvested && hasWorth ? [
      about('added', 'worth', 'Added to your investments', 'Added'),
      about('growth', 'worth', 'Growth of your investments', 'Growth'),
      // Beside the returns, the total has this one.
      ...(shows.includes('rate') ? [] : [about('return', 'worth', 'Return on your investments, 12 months', 'Return, 12 months')]),
    ] : [];
    add(is, is === 'loan' && !hasWorth ? 'What loans cost' : name, [...totals, ...more, ...shown], totals.length > 0);
  }
  const apart = !hasWorth ? [] : holdings.filter((h) => !(h.is in KINDS_COUNTED));
  // In the sheet's order, under the headings that they have there, with the exchange rates at the end.
  for (const is of ['apart', 'rate'] as const) {
    const some = apart.filter((h) => h.is === is);
    for (const under of new Set(some.map((h) => h.under ?? ''))) add(`${is} ${under}`, under || (is === 'rate' ? 'Exchange rates' : 'Not in your wealth'), some.filter((h) => (h.under ?? '') === under && isShown(h)).flatMap((h) => columnsOf(h, ['worth'])));
  }
  if (!taken.length) return blocks;
  return [{ key: KEPT, name: 'Fixed', folds: false, open: true, columns: kept.flatMap((key) => taken.filter((c) => c.key === key)) }, ...blocks];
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

export function holdingAt(w: Worths, row: TableRow, c: HoldingColumn): HoldingFigure {
  if (row.is === 'now') return { as: 'money' };
  // Only dollars are added up, so anything else counts as a rate here.
  if (c.from) return { n: c.from.at(row), as: c.from.as === 'money' || c.from.as === 'percent' ? c.from.as : 'rate' };
  const [from, to] = spanOf(w, row);
  if (c.is === 'added') return { n: c.sums.added(from, to), as: 'money' };
  if (c.is === 'growth') return { n: c.sums.growth(from, to), as: 'money' };
  if (c.is === 'return' || c.show === 'rate') return returnOf(c.earns && c.sums.earned(...yearTo(w, row)));
  if (c.show === 'worth') return { n: c.sums.worth(to), as: c.of[0]?.is === 'rate' ? 'rate' : 'money' };
  if (c.sums.worth(to) === undefined) return { as: 'money' };
  return { n: c.show === 'paid' ? c.sums.added(null, to) : c.sums.growth(null, to), as: 'money' };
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
