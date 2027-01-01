/**
 * The table with what is behind the plan's figures, such as the units and the prices of a bill: months going down, and a
 * block for each column of the plan that has more to say. Its own figure comes first.
 */
import type { Book, Detail, PlanColumn } from './book';
import { asColumn, type Borrowed } from './borrowed';
import { addMonths } from './dates';
import { lookedAt, looksAround, looksBack, type Entry } from './entry';
import type { Figures } from './figures';
import { fullName, mainOf, moneyIn } from './planColumns';
import type { CellEntry } from './planEdit';
import type { Hidden } from './planHide';
import { COLOURS, KEPT, type Block, type TableColumn, type TableRow } from './planTable';

/** Without a `detail` it is the figure that the block is about, or a column of another table. */
export type DetailColumn = TableColumn & { detail?: Detail };

export interface DetailBlock extends Block {
  colour: string;
  columns: DetailColumn[];
}

/** For the ones that say more about nothing in the plan. */
export const LOOSE = 'loose';

export const detailsOf = (plan: PlanColumn[]) => plan.filter((c) => c.detail);

interface Options {
  /** Blocks that are folded to the figure they are about. */
  folded: ReadonlySet<string>;
  hidden: Hidden;
  /** Whether the hidden columns are in view as well. */
  all?: boolean;
  /** Columns that come first, in a block of their own, in this order. */
  kept?: string[];
  /** The ones of those that come from another table. */
  borrowed?: Borrowed[];
}

/** The blocks in the order that the plan has their columns in. */
export function detailBlocks(book: Book, { folded, hidden, all, kept = [], borrowed = [] }: Options): DetailBlock[] {
  const { plan } = book;
  const [details, incomes] = [detailsOf(plan), moneyIn(plan)];
  const main = new Map(mainOf(plan).map((c) => [c.key, c]));
  const blocks: DetailBlock[] = kept.length ? [{ key: KEPT, name: 'Fixed', folds: false, open: true, colour: 'grey', columns: [] }] : [];
  const taken = new Map<string, DetailColumn>(borrowed.map((b) => [b.key, asColumn(b)]));
  let groups = 0;
  const add = (key: string, name: string, its: PlanColumn[], head?: PlanColumn) => {
    const some = its.filter((c) => all || !hidden.has(c.key));
    if (!some.length) return;
    const open = !head || !folded.has(key);
    const column = (c: PlanColumn, more: Partial<DetailColumn>): DetailColumn => ({
      key: c.key, name: c.name, heading: c.name, block: blocks.length, depth: 0, total: false, words: c.holds === 'words', income: incomes.has(c.key), uncounted: false, ...more,
    });
    const ones = some.map((c) => column(c, { detail: c.detail, ...(hidden.has(c.key) ? { hidden: hidden.get(c.key) } : {}) }));
    const colour = !head ? 'grey' : incomes.has(key) ? 'income' : `c${groups++ % COLOURS}`;
    const isKept = (c: { key: string }) => kept.includes(c.key);
    const rest = ones.filter((c) => !isKept(c));
    // Away from its block, a heading has to say what it is about.
    for (const c of ones.filter(isKept)) taken.set(c.key, { ...c, block: 0, colour, heading: fullName(plan, plan.find((x) => x.key === c.key)!) });
    if (head && isKept(head)) taken.set(key, column(head, { block: 0, colour, total: true, ...(rest.length ? { open } : {}) }));
    const columns = [...(head && !isKept(head) ? [column(head, { heading: 'In Planning', total: true })] : []), ...(open ? rest : [])];
    if (columns.length) blocks.push({ key, name, folds: !!head, open, colour, columns });
  };
  for (const c of main.values()) add(c.key, c.name, details.filter((d) => d.under === c.key), c);
  add(LOOSE, 'Other', details.filter((d) => !main.has(d.under ?? '')));
  if (!kept.length) return blocks;
  blocks[0].columns = kept.flatMap((key) => taken.get(key) ?? []);
  return blocks[0].columns.length ? blocks : detailBlocks(book, { folded, hidden, all });
}

/** The colour of a block, as in the planning table. */
export const detailColour = (blocks: DetailBlock[], i: number) => blocks[i].colour;

/** What some months have together: everything added up, the average of those with a figure, or the last of them. */
export function detailOver(f: Figures, months: string[], c: Pick<DetailColumn, 'key' | 'detail' | 'from'>): number | undefined {
  if (c.from) return c.from.over(months);
  const some = months.flatMap((m) => f.at(m, c.key) ?? []);
  if (!some.length) return undefined;
  const sum = some.reduce((a, b) => a + b, 0);
  return c.detail?.year === 'average' ? sum / some.length : c.detail?.year === 'last' ? some[some.length - 1] : sum;
}

export function detailAt(f: Figures, row: TableRow, c: Pick<DetailColumn, 'key' | 'detail' | 'from'>): number | undefined {
  if (c.from) return c.from.at(row);
  if (row.is === 'month') return f.at(row.when, c.key);
  return row.is === 'year' ? detailOver(f, f.months.filter((m) => m.startsWith(row.when)), c) : undefined;
}

/** A forecast that only goes by its own column, such as "last year". */
const isRule = (e: Entry) => looksBack(e) && !looksAround(e);

/** Whether a detail is worked out from other columns in this month. Where it only has a forecast or nothing, it goes by the month that had more last. */
export function isWorkedOut({ entered }: Book, key: string, month: string): boolean {
  const last = Object.keys(entered).filter((m) => m <= month && m.length > 4 && entered[m][key] !== undefined && !isRule(entered[m][key])).sort().at(-1);
  return last !== undefined && looksAround(entered[last][key]);
}

/**
 * What else goes on when these are typed in: a column beside them that was worked out from others in the month before is
 * worked out the same way, when there is nothing in it yet. A forecast gives way too, once it can be worked out from these.
 */
export function goingOn(book: Book, cells: CellEntry[]): CellEntry[] {
  const byKey = new Map(detailsOf(book.plan).map((c) => [c.key, c]));
  const beside = new Map<string, Set<string | undefined>>();
  for (const { when, key, entry } of cells) if (entry !== null && byKey.has(key)) beside.set(when, (beside.get(when) ?? new Set()).add(byKey.get(key)!.under));
  const own = new Map(cells.map((c) => [`${c.when} ${c.key}`, c.entry]));
  const at = (when: string, key: string) => own.get(`${when} ${key}`) ?? book.entered[when]?.[key] ?? null;
  const more: CellEntry[] = [];
  const goOn = (when: string, c: PlanColumn) => {
    if (c.holds === 'words' || !beside.get(when)!.has(c.under) || own.has(`${when} ${c.key}`)) return;
    const [is, before] = [at(when, c.key), at(addMonths(when, -1), c.key)];
    if (before === null || !looksAround(before)) return;
    const isNew = (key: string | null, back: number) => key !== null && !back && (own.get(`${when} ${key}`) ?? null) !== null;
    if (is !== null && !(isRule(is) && lookedAt(before).some((x) => isNew(x.of, x.to)))) return;
    more.push({ when, key: c.key, entry: before });
    own.set(`${when} ${c.key}`, before);
  };
  for (const when of [...beside.keys()].sort()) {
    // One can be worked out from another that goes on as well, wherever that stands.
    for (let n = -1; n < more.length; ) {
      n = more.length;
      for (const c of byKey.values()) goOn(when, c);
    }
  }
  return more;
}
