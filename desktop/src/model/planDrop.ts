/** Dragging the headings of the planning table and of the breakdowns: where one goes when it is dropped over a column. */
import type { PlanColumn } from './book';
import { LOOSE, type DetailBlock } from './detailTable';
import { mainOf, moneyIn } from './planColumns';
import { INCOME, isGroup, KEPT, MEASURES, OTHER, TOTALS, TYPES, UNPLANNED, type Block } from './planTable';
import { familyOf, planWith, type Change } from './shape';

export interface Drop {
  /** Null when it stays where it is. */
  change: Change | null;
  /** Where it goes: in front of this column. */
  line: number;
  label: string;
}

/** Blocks that say something about the whole plan. Nothing goes in or out of them this way. */
const isFixed = (b: Block) => b.key === KEPT || b.key === TOTALS || b.key === MEASURES || b.key === TYPES;

/** Whether this heading can be dragged. Overall totals and notes can't. */
export function canDrag(plan: PlanColumn[], blocks: Block[], col: number, band: boolean): boolean {
  const c = blocks.flatMap((b) => b.columns)[col];
  const b = blocks[c.block];
  if (isFixed(b)) return false;
  return band || (c.depth === 0 && c.total) ? isGroup(b) : b.key === UNPLANNED || (!c.words && plan.some((x) => x.key === c.key));
}

/** Drops a group, by its band, in front of another one or behind it. */
function dropGroup(plan: PlanColumn[], blocks: Block[], key: string, col: number, right: boolean): Drop {
  let at = 0;
  const spans = blocks.map((b) => ({ b, from: at, to: (at += b.columns.length) }));
  const groups = spans.filter((s) => isGroup(s.b) && s.b.key !== key);
  // It goes behind every group whose middle it is past.
  const x = col + (right ? 1 : 0);
  const before = groups.filter((s) => x > (s.from + s.to) / 2);
  const last = before[before.length - 1];
  const own = spans.find((s) => s.b.key === key)!;
  const change: Change = { do: 'move', key, ...(last ? { after: last.b.key } : {}) };
  const stays = planWith(plan, change) === plan || (x > own.from && x <= own.to);
  const next = groups[before.length];
  return { change: stays ? null : change, line: stays ? own.from : (last?.to ?? next?.from ?? own.from), label: stays ? 'Stays here' : last ? `Behind ${last.b.name}` : `In front of ${next?.b.name ?? ''}` };
}

/** What dropping a heading over this column does. Null when it can't go there. */
export function dropAt(plan: PlanColumn[], blocks: Block[], from: { col: number; band: boolean }, col: number, right: boolean): Drop | null {
  const columns = blocks.flatMap((b) => b.columns);
  const [mine, over] = [columns[from.col], columns[col]];
  const home = blocks[mine.block];
  if (from.band || (mine.total && mine.depth === 0)) return dropGroup(plan, blocks, home.key, col, right);

  const block = blocks[over.block];
  const incomes = moneyIn(plan);
  const isNew = home.key === UNPLANNED;
  const income = !isNew && incomes.has(mine.key);
  if (isFixed(block) || block.key === UNPLANNED) return isNew && block === home ? { change: null, line: from.col, label: 'Stays here' } : null;
  const isIncome = isGroup(block) ? incomes.has(block.key) : block.key === INCOME;
  if (!isNew && isIncome !== income && !(isGroup(block) && !plan.find((c) => c.key === block.key)?.adds?.length)) return null;

  const family = isNew ? new Set([mine.key]) : familyOf(plan, mine.key);
  const byKey = new Map(plan.map((c) => [c.key, c]));
  let [under, after, line]: [string | undefined, string | undefined, number] = [undefined, undefined, col];
  const siblings = (group: string | undefined) => mainOf(plan).filter((c) => c.under === group && !family.has(c.key) && c.holds !== 'words' && (group || (c.holds !== 'total' && c.income === isIncome)));
  const behind = (key: string) => {
    const all = familyOf(plan, key);
    return columns.reduce((n, c, i) => (c.block === over.block && all.has(c.key) ? i + 1 : n), col);
  };
  if (family.has(over.key)) return { change: null, line: from.col, label: 'Stays here' };
  if (over.total && (over.depth === 0 || right)) {
    // Over a total it goes into that group: to the front, or to the end when the group is folded.
    under = over.key;
    after = over.open || (over.depth === 0 && block.open) ? undefined : siblings(under).at(-1)?.key;
    line = col + 1;
  } else {
    // Notes belong to the column in front of them.
    const beside = over.words && columns[col - 1]?.block === over.block ? columns[col - 1] : over;
    under = byKey.get(beside.key)?.under;
    const all = siblings(under).map((c) => c.key);
    if (right || over.words) [after, line] = [beside.key, behind(beside.key)];
    else after = all[all.indexOf(beside.key) - 1];
  }
  const group = under ? byKey.get(under)!.name : block.key === OTHER ? 'Other' : block.name;
  const place = { ...(under ? { under } : {}), ...(after ? { after } : {}) };
  const change: Change = isNew ? { do: 'add', key: mine.key, name: mine.name, is: 'category', income: isIncome, ...place } : { do: 'move', key: mine.key, ...place };
  if (planWith(plan, change) === plan) return { change: null, line: from.col, label: 'Stays here' };
  return { change, line, label: isNew ? `Add to ${group}` : byKey.get(mine.key)?.under === under ? `Move within ${group}` : `Move to ${group}` };
}

/** The same for a column that says more about another one. It always goes behind one of the plan's own. */
export function dropDetail(plan: PlanColumn[], blocks: DetailBlock[], from: number, col: number, right: boolean): Drop | null {
  const columns = blocks.flatMap((b) => b.columns);
  const [mine, over] = [columns[from], columns[col]];
  const block = blocks[over.block];
  const stays: Drop = { change: null, line: from, label: 'Stays here' };
  if (block.key === LOOSE) return mine.block === over.block ? stays : null;
  // The plan's own figure stays in front. When that is kept in view somewhere else, nothing is in front of the first one.
  const beside = right || !over.detail ? over : columns[col - 1]?.block === over.block ? columns[col - 1] : undefined;
  const change: Change = { do: 'move', key: mine.key, under: block.key, ...(beside?.detail ? { after: beside.key } : {}) };
  if (beside === mine || planWith(plan, change) === plan) return stays;
  return { change, line: beside ? columns.indexOf(beside) + 1 : col, label: `Move ${mine.block === over.block ? 'within' : 'to'} ${block.name}` };
}
