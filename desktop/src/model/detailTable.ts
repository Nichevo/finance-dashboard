/**
 * The table with what is behind the plan's figures, such as the units and the prices of a bill: months going down, and a
 * block for each column of the plan that has more to say. Its own figure comes first.
 */
import type { Book, Detail, PlanColumn } from './book';
import { addMonths } from './dates';
import { looksAround, type Entry } from './entry';
import type { Figures } from './figures';
import { mainOf, moneyIn } from './planColumns';
import type { CellEntry } from './planEdit';
import type { Hidden } from './planHide';
import { COLOURS, type Block, type TableColumn, type TableRow } from './planTable';

/** Without a `detail` it is the figure that the block is about. */
export type DetailColumn = TableColumn & { detail?: Detail };

export interface DetailBlock extends Block {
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
}

/** The blocks in the order that the plan has their columns in. */
export function detailBlocks({ plan }: Book, { folded, hidden, all }: Options): DetailBlock[] {
  const [details, incomes] = [detailsOf(plan), moneyIn(plan)];
  const main = new Map(mainOf(plan).map((c) => [c.key, c]));
  const blocks: DetailBlock[] = [];
  const add = (key: string, name: string, its: PlanColumn[], head?: PlanColumn) => {
    const some = its.filter((c) => all || !hidden.has(c.key));
    if (!some.length) return;
    const open = !head || !folded.has(key);
    const column = (c: PlanColumn, more: Partial<DetailColumn>): DetailColumn => ({
      key: c.key, name: c.name, heading: c.name, block: blocks.length, depth: 0, total: false, words: c.holds === 'words', income: incomes.has(c.key), uncounted: false, ...more,
    });
    const ones = some.map((c) => column(c, { detail: c.detail, ...(hidden.has(c.key) ? { hidden: hidden.get(c.key) } : {}) }));
    blocks.push({ key, name, folds: !!head, open, columns: [...(head ? [column(head, { heading: 'In Planning', total: true })] : []), ...(open ? ones : [])] });
  };
  for (const c of main.values()) add(c.key, c.name, details.filter((d) => d.under === c.key), c);
  add(LOOSE, 'Other', details.filter((d) => !main.has(d.under ?? '')));
  return blocks;
}

/** The colour of a block, as in the planning table. */
export const detailColour = (blocks: DetailBlock[], i: number) => (blocks[i].key === LOOSE ? 'grey' : blocks[i].columns[0].income ? 'income' : `c${blocks.slice(0, i).filter((b) => !b.columns[0].income).length % COLOURS}`);

/** What some months have together: everything added up, the average of those with a figure, or the last of them. */
export function detailOver(f: Figures, months: string[], c: Pick<DetailColumn, 'key' | 'detail'>): number | undefined {
  const some = months.flatMap((m) => f.at(m, c.key) ?? []);
  if (!some.length) return undefined;
  const sum = some.reduce((a, b) => a + b, 0);
  return c.detail?.year === 'average' ? sum / some.length : c.detail?.year === 'last' ? some[some.length - 1] : sum;
}

export function detailAt(f: Figures, row: TableRow, c: Pick<DetailColumn, 'key' | 'detail'>): number | undefined {
  if (row.is === 'month') return f.at(row.when, c.key);
  return row.is === 'year' ? detailOver(f, f.months.filter((m) => m.startsWith(row.when)), c) : undefined;
}

/** What is entered for a detail in a month, or else what was entered for it last before that. */
function lastEntry(book: Book, key: string, month: string): Entry | undefined {
  const own = book.entered[month]?.[key];
  if (own !== undefined) return own;
  const before = Object.keys(book.entered).filter((m) => m < month && m.length > 4 && book.entered[m][key] !== undefined).sort().at(-1);
  return before && book.entered[before][key];
}

/** Whether a detail is worked out from other columns in this month, or was so when it had something in it last. */
export function isWorkedOut(book: Book, key: string, month: string): boolean {
  const e = lastEntry(book, key, month);
  return e !== undefined && looksAround(e);
}

/**
 * What else goes on when these are typed in: a column beside them that was worked out from others in the month before is
 * worked out the same way, when there is nothing in it yet.
 */
export function goingOn(book: Book, cells: CellEntry[]): CellEntry[] {
  const byKey = new Map(detailsOf(book.plan).map((c) => [c.key, c]));
  const beside = new Map<string, Set<string | undefined>>();
  for (const { when, key, entry } of cells) if (entry !== null && byKey.has(key)) beside.set(when, (beside.get(when) ?? new Set()).add(byKey.get(key)!.under));
  const own = new Map(cells.map((c) => [`${c.when} ${c.key}`, c.entry]));
  const at = (when: string, key: string) => own.get(`${when} ${key}`) ?? book.entered[when]?.[key] ?? null;
  const more: CellEntry[] = [];
  for (const when of [...beside.keys()].sort()) {
    for (const c of byKey.values()) {
      if (c.holds === 'words' || !beside.get(when)!.has(c.under) || own.has(`${when} ${c.key}`) || at(when, c.key) !== null) continue;
      const before = at(addMonths(when, -1), c.key);
      if (before === null || !looksAround(before)) continue;
      more.push({ when, key: c.key, entry: before });
      own.set(`${when} ${c.key}`, before);
    }
  }
  return more;
}
