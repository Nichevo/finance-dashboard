/**
 * Shaping the plan: new categories and groups, other names, and moving them around.
 *
 * While Google is the master, the sheet can go on as it is. The tool remembers how its own plan differs from the
 * sheet's, and does the same to every fresh copy of the sheet, until the sheet has it too. Names are translated:
 * what was renamed here goes to Google, and comes from it, under the name that it has there.
 */
import { followNames } from './appColumns';
import type { Book, ByMonth, Detail, PlanColumn } from './book';
import { addMonths } from './dates';
import { looksAtKey, withOtherKey, worth, type Entry } from './entry';
import { figuresOf, withForecasts } from './figures';
import type { GoogleCopy } from './googleCopy';
import { withPlanKey } from './holdings';
import { columnKey, headsOf, mainOf, moneyIn, overallTotals, typesOf } from './planColumns';
import { catKey, squash } from './text';

/** What can be done to the plan. */
export type Change =
  /**
   * Without `under` it is in no group, and without `after` it comes first. A new group counts in the totals like `like`.
   * A new expense type is under the total that it splits up, behind the types that are there.
   */
  | { do: 'add'; key: string; name: string; is: 'category' | 'group' | 'words' | 'type'; income: boolean; under?: string; after?: string; like?: string }
  | { do: 'rename'; key: string; name: string }
  | { do: 'move'; key: string; under?: string; after?: string }
  /** Whether a total counts it by itself. */
  | { do: 'count'; key: string; in: string; counts: boolean }
  | { do: 'remove'; key: string }
  /** A new column that only says more about the one that it is under. */
  | { do: 'addDetail'; key: string; name: string; under: string; after?: string; holds: 'typed' | 'words'; detail: Detail }
  /** How the figures of such a column are written, and what a year of it comes to. */
  | { do: 'setDetail'; key: string; detail: Detail };

interface Parts {
  adds: string[];
  takes: string[];
}

/** How the plan differs from the one in the sheet. */
export interface Shape {
  /** Columns that the sheet doesn't have. */
  added: PlanColumn[];
  /** Columns of the sheet that aren't here any more, as they are there. */
  removed: PlanColumn[];
  /** What has another name in the sheet. Categories are known by their name, so their key is another one as well. */
  names: { key: string; name: string; was: { key: string; name: string } }[];
  /** Columns in another group than in the sheet. '' is no group. */
  under: Record<string, { is: string; was: string }>;
  /** Totals that add up something else than in the sheet. */
  totals: Record<string, { is: Parts; was: Parts }>;
  /** What you chose for a column that says more about another one, where the tool makes something else of the sheet. */
  details?: Record<string, Detail>;
  /** Every column, from left to right. */
  order: string[];
}

type Plan = PlanColumn[];

const byKey = (plan: Plan) => new Map(plan.map((c) => [c.key, c]));
const partsOf = (c: PlanColumn): [string, number][] => [...(c.adds ?? []).map((k): [string, number] => [k, 1]), ...(c.takes ?? []).map((k): [string, number] => [k, -1])];

/** How often a total counts this column, by itself and as a part of other totals. Less than 0 when it takes it off. */
export function countOf(plan: Plan, total: PlanColumn, key: string, columns = byKey(plan)): number {
  return partsOf(total).reduce((n, [k, sign]) => {
    const c = columns.get(k);
    return n + sign * (k === key ? 1 : c?.holds === 'total' ? countOf(plan, c, key, columns) : 0);
  }, 0);
}

const direct = (total: PlanColumn, key: string) => (total.adds?.includes(key) ? 1 : 0) - (total.takes?.includes(key) ? 1 : 0);

/** The total with this column counted by itself so many times: 1, 0 or -1. */
function counting(total: PlanColumn, key: string, n: number): PlanColumn {
  if (direct(total, key) === n) return total;
  const { takes: _, ...rest } = total;
  const adds = (total.adds ?? []).filter((k) => k !== key);
  const takes = (total.takes ?? []).filter((k) => k !== key);
  if (n > 0) adds.push(key);
  if (n < 0) takes.push(key);
  return { ...rest, adds, ...(takes.length ? { takes } : {}) };
}

/** It and everything that folds away under it, and the notes beside it. They go where it goes. */
export function familyOf(plan: Plan, key: string): Set<string> {
  const notes = notesOf(plan, key);
  const family = new Set(notes ? [key, notes.key] : [key]);
  // A part always stands somewhere behind its total, but not always right behind it.
  for (let n = 0; n < family.size; ) {
    n = family.size;
    for (const c of mainOf(plan)) if (c.under && family.has(c.under)) family.add(c.key);
  }
  return family;
}

/** The place in the list right behind `after`, or else at the end of the group. */
function placeFor(plan: Plan, under: string | undefined, after: string | undefined): number {
  const behind = (key: string) => {
    const family = familyOf(plan, key);
    return plan.reduce((at, c, i) => (family.has(c.key) ? i + 1 : at), 0);
  };
  if (after === undefined) return under ? plan.findIndex((c) => c.key === under) + 1 : 0;
  if (plan.some((c) => c.key === after && c.under === under)) return behind(after);
  return under ? behind(under) : plan.length;
}

/** How an overall total counts most columns of this kind that are in no group, and most groups. */
function usualCount(plan: Plan, total: PlanColumn, income: boolean): number {
  const [heads, incomes] = [headsOf(plan), moneyIn(plan)];
  const alike = mainOf(plan).filter((c) => !c.under && c.holds !== 'words' && (c.holds !== 'total' || heads.has(c.key)) && incomes.has(c.key) === income);
  const votes = new Map<number, number>();
  for (const c of alike) {
    const n = Math.sign(countOf(plan, total, c.key));
    votes.set(n, (votes.get(n) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** A new expense type, with nothing in it yet. No other total counts it. */
function addType(plan: Plan, { key, name, under }: Change & { do: 'add' }): Plan {
  const at = plan.reduce((n, c, i) => (c.key === under || c.under === under ? i + 1 : n), 0);
  if (!overallTotals(plan).some((t) => t.key === under && !t.under)) return plan;
  return [...plan.slice(0, at), { key, name, income: false, holds: 'total', adds: [], under }, ...plan.slice(at)];
}

function add(plan: Plan, s: Change & { do: 'add' }): Plan {
  if (plan.some((c) => c.key === s.key)) return plan;
  if (s.is === 'type') return addType(plan, s);
  const under = s.under && headsOf(plan).has(s.under) ? s.under : undefined;
  const column: PlanColumn = {
    key: s.key, name: s.name, income: s.income, ...(s.is === 'group' ? { holds: 'total', adds: [] } : s.is === 'words' ? { holds: 'words' } : {}), ...(under ? { under } : {}),
  };
  const at = placeFor(plan, under, s.after);
  const totals = new Set(overallTotals(plan).map((c) => c.key));
  const next = plan.map((c) => {
    if (s.is === 'words') return c;
    if (under) return c.key === under ? counting(c, s.key, 1) : c;
    return totals.has(c.key) ? counting(c, s.key, s.like ? Math.sign(countOf(plan, c, s.like)) : usualCount(plan, c, s.income)) : c;
  });
  return [...next.slice(0, at), column, ...next.slice(at)];
}

function move(plan: Plan, key: string, under: string | undefined, after: string | undefined): Plan {
  const c = plan.find((x) => x.key === key);
  const family = familyOf(plan, key);
  if (!c || (under && (!headsOf(plan).has(under) || family.has(under)))) return plan;
  const rest = plan.filter((x) => !family.has(x.key));
  const at = placeFor(rest, under, after);
  const mine = plan.filter((x) => family.has(x.key)).map((x) => {
    if (x.under !== c.under) return x;
    const { under: _, ...loose } = x;
    return under ? { ...loose, under } : loose;
  });
  const next = [...rest.slice(0, at), ...mine, ...rest.slice(at)];
  if (c.under === under) return next.every((x, i) => x.key === plan[i].key) ? plan : next;
  if (c.holds === 'words') return next;

  const from = plan.find((x) => x.key === c.under);
  const totals = new Set(overallTotals(plan).map((x) => x.key));
  return next.map((x) => {
    if (x.key === from?.key) return counting(x, key, 0);
    if (x.key === under) return counting(x, key, 1);
    if (!totals.has(x.key)) return x;
    // What an overall total counted through the old group, it now counts through the new one.
    const was = from?.adds?.includes(key) ? countOf(plan, x, from.key) : 0;
    const is = under ? countOf(plan, x, under) : 0;
    const own = direct(x, key);
    const now = under ? adjusted(was, is, own) : Math.sign(was + own);
    const [before, behind] = [was + own, is + now];
    return [...family].reduce((t, k) => (k === key ? t : counting(t, k, adjusted(before, behind, direct(x, k)))), counting(x, key, now));
  });
}

/**
 * How often a total counts a column by itself, after its group was counted `was` times and now is `is` times. One that
 * was left out on purpose stays out, and nothing is counted twice.
 */
function adjusted(was: number, is: number, own: number): number {
  if (!own || (!was && is)) return 0;
  return was && was + own === 0 ? 0 - is : own;
}

/** The total with the parts of this one in place of it. */
const unfolded = (total: PlanColumn, part: PlanColumn) => partsOf(part).reduce((t, [k, sign]) => counting(t, k, Math.sign(direct(t, k) + sign * direct(total, part.key))), counting(total, part.key, 0));

function remove(plan: Plan, key: string): Plan {
  const c = plan.find((x) => x.key === key);
  if (c && typesOf(plan).includes(c)) return plan.filter((x) => x !== c).map((x) => (direct(x, key) ? unfolded(x, c) : x));
  // A group has to be empty first, and there is always something left over.
  if (!c || (c.holds === 'total' && (c.adds?.length || !headsOf(plan).has(key)))) return plan;
  const family = familyOf(plan, key);
  return plan.filter((x) => !family.has(x.key)).map((x) => (x.holds === 'total' ? counting(x, key, 0) : x));
}

function count(plan: Plan, key: string, total: string, counts: boolean): Plan {
  const [c, t] = [plan.find((x) => x.key === key), overallTotals(plan).find((x) => x.key === total)];
  if (!c || !t) return plan;
  const through = countOf(plan, t, key) - direct(t, key);
  const next = counting(t, key, Math.max(-1, Math.min(1, (counts ? signFor(plan, t, key) : 0) - through)));
  return next === t ? plan : plan.map((x) => (x === t ? next : x));
}

/** Whether a total adds this column or takes it off: as the one that it splits up does, or else as it does with most. */
function signFor(plan: Plan, total: PlanColumn, key: string): number {
  const whole = plan.find((c) => c.key === total.under);
  const same = whole ? Math.sign(countOf(plan, whole, key)) : 0;
  return same || (moneyIn(plan).has(total.key) || (total.adds?.length ?? 0) >= (total.takes?.length ?? 0) ? 1 : -1);
}

function rename(plan: Plan, was: string, key: string, name: string): Plan {
  const c = plan.find((x) => x.key === was);
  return !c || (c.name === name && was === key) ? plan : withName(plan, was, key, name);
}

/** These columns with another key and name for one of them, also where others refer to it. */
function withName(plan: Plan, was: string, key: string, name: string): Plan {
  const other = (k: string) => (k === was ? key : k);
  return plan.map((x) => ({
    ...x, ...(x.key === was ? { key, name } : {}),
    ...(x.under ? { under: other(x.under) } : {}), ...(x.adds ? { adds: x.adds.map(other) } : {}), ...(x.takes ? { takes: x.takes.map(other) } : {}),
  }));
}

const sameDetail = (a: Detail | undefined, b: Detail | undefined) => a?.year === b?.year && a?.sign === b?.sign && a?.digits === b?.digits;

/** The columns that say more about others, `main` being the rest of the plan. Each stands somewhere behind the others of its own. */
function withDetails(details: Plan, main: Plan, s: Change): Plan {
  const c = details.find((x) => x.key === s.key);
  const put = (mine: PlanColumn, after: string | undefined): Plan => {
    const rest = details.filter((x) => x.key !== mine.key);
    const beside = rest.findIndex((x) => x.key === after && x.under === mine.under) + 1;
    const first = rest.findIndex((x) => x.under === mine.under);
    const at = beside || (first < 0 ? rest.length : first);
    return [...rest.slice(0, at), mine, ...rest.slice(at)];
  };
  const canHave = (key: string | undefined) => main.some((x) => x.key === key && x.holds !== 'words');
  if (s.do === 'addDetail') {
    const { key, name, under, holds, detail } = s;
    return c || !canHave(under) ? details : put({ key, name, income: false, holds, under, detail }, s.after);
  }
  if (!c) return details;
  if (s.do === 'setDetail') return sameDetail(c.detail, s.detail) ? details : details.map((x) => (x === c ? { ...c, detail: s.detail } : x));
  if (s.do === 'remove') return details.filter((x) => x !== c);
  if (s.do !== 'move' || !canHave(s.under)) return details;
  const next = put({ ...c, under: s.under }, s.after);
  return c.under === s.under && next.every((x, i) => x.key === details[i].key) ? details : next;
}

/** The same lists with another key for one column. */
function rekeyed<T>(list: ByMonth<T>, was: string, key: string | null): ByMonth<T> {
  const out: ByMonth<T> = {};
  for (const [when, cells] of Object.entries(list)) {
    if (cells[was] === undefined) out[when] = cells;
    else {
      const { [was]: mine, ...rest } = cells;
      if (key !== null) rest[key] = mine;
      if (Object.keys(rest).length) out[when] = rest;
    }
  }
  return out;
}

/** A list with something else for some of its cells. */
function mapped<T>(list: ByMonth<T>, how: (v: T, when: string, key: string) => T): ByMonth<T> {
  const out: ByMonth<T> = {};
  for (const [when, cells] of Object.entries(list)) {
    const some = Object.entries(cells).flatMap(([key, v]): [string, T][] => {
      const next = how(v, when, key);
      return next === v ? [] : [[key, next]];
    });
    out[when] = some.length ? { ...cells, ...Object.fromEntries(some) } : cells;
  }
  return out;
}

type Formulas = Pick<Book, 'entered' | 'extra' | 'changed'>;

/** Everything that can look at other columns, with something else in place of some of it. */
function withFormulas<B extends Formulas>(b: B, how: (e: Entry, when: string, key: string) => Entry): B {
  return {
    ...b, entered: mapped(b.entered, how), extra: mapped(b.extra, how),
    changed: mapped(b.changed, (c, when, key) => (c.was === null || how(c.was, when, key) === c.was ? c : { ...c, was: how(c.was, when, key) })),
  };
}

const LISTS = ['forecast', 'extra', 'typed', 'entered', 'words', 'changed'] as const;

/**
 * Everything that the book has for a column, under its new key. Null forgets it, and then what looks at it keeps the
 * figures that it had in the book from before.
 */
function rekeyLists(book: Book, was: string, key: string | null, before = book): Book {
  let b: Book = { ...book, ...Object.fromEntries(LISTS.map((l) => [l, rekeyed(book[l] as ByMonth<unknown>, was, key)])) };
  let f: ReturnType<typeof figuresOf> | undefined;
  const asItIs = (e: Entry, when: string, own: string) => {
    f ??= figuresOf(before);
    const n = worth(e, (back, of) => f!.at(addMonths(when, -back), of ?? own));
    return Number.isFinite(n) ? n : 0;
  };
  b = withFormulas(b, (e, when, own) => (key !== null ? withOtherKey(e, was, key) : looksAtKey(e, was) ? asItIs(e, when, own) : e));
  if (b.show?.[was] !== undefined) b.show = rekeyed({ show: b.show }, was, key).show;
  if (b.measures) b.measures = b.measures.flatMap((m) => (m.of !== was ? m : key === null ? [] : { ...m, of: key }));
  if (b.tries) {
    const inTry = (e: Entry | null, when: string, own: string) => (e === null ? e : key !== null ? withOtherKey(e, was, key) : looksAtKey(e, was) ? asItIs(e, when, own) : e);
    b.tries = b.tries.map((t) => ({ ...t, cells: mapped(rekeyed(t.cells, was, key), inTry) }));
  }
  // What was paid into a holding from a category that is gone stays paid.
  if (key !== null) b.holdings = withPlanKey(b.holdings, was, key);
  return b;
}

/** Whether bank rows add up to it. Those are known by their category's name. */
const isCategory = (plan: Plan, key: string) => !plan.find((c) => c.key === key)?.holds;

/** A row, or a rule for a memo, with the new name of its category. */
const renamer = (was: string, name: string) => <T extends { category?: string }>(x: T): T => (x.category && catKey(x.category) === was ? { ...x, category: name } : x);

function mainWith(plan: Plan, s: Change): Plan {
  switch (s.do) {
    case 'add':
      return add(plan, s);
    case 'move':
      return move(plan, s.key, s.under, s.after);
    case 'count':
      return count(plan, s.key, s.in, s.counts);
    case 'remove':
      return remove(plan, s.key);
    default:
      return plan;
  }
}

/** The plan with this change, or the very same one when that is no change. */
export function planWith(plan: Plan, s: Change): Plan {
  if (s.do === 'rename') return rename(plan, s.key, isCategory(plan, s.key) ? catKey(s.name) : s.key, s.name);
  const [main, details] = [mainOf(plan), plan.filter((c) => c.detail)];
  if (s.do === 'addDetail' || details.some((c) => c.key === s.key)) {
    const next = withDetails(details, main, s);
    return next === details ? plan : [...main, ...next];
  }
  const next = mainWith(main, s);
  if (next === main) return plan;
  // What says more about a column that goes, goes with it.
  return [...next, ...details.filter((d) => !d.under || next.some((c) => c.key === d.under) || !main.some((c) => c.key === d.under))];
}

/** What is in a group stays when the group goes, in the place where it was. */
function emptied(plan: Plan, key: string): Change[] {
  const c = plan.find((x) => x.key === key);
  if (!c || !headsOf(plan).has(key)) return [];
  let after = key;
  return mainOf(plan).filter((x) => x.under === key && x.holds !== 'words').map((x): Change => {
    const s: Change = { do: 'move', key: x.key, ...(c.under ? { under: c.under } : {}), after };
    after = x.key;
    return s;
  });
}

/** Changes the plan, and remembers how it differs from the sheet's now. */
export function shape(book: Book, changes: Change[]): Book {
  let b = book;
  for (const s of changes.flatMap((c) => (c.do === 'remove' ? [...emptied(book.plan, c.key), c] : [c]))) {
    const plan = planWith(b.plan, s);
    const isNew = s.do === 'rename' && isCategory(b.plan, s.key) && catKey(s.name) !== s.key;
    if (plan === b.plan && !isNew) continue;
    let next: Book = { ...b, plan };
    for (const c of b.plan) if (s.do === 'remove' && !plan.some((x) => x.key === c.key)) next = rekeyLists(next, c.key, null, b);
    const its = s.do === 'rename' ? (b.plan.find((c) => c.key === s.key)?.name ?? b.rows.find((r) => r.category && catKey(r.category) === s.key)?.category ?? s.name) : '';
    if (s.do === 'rename') {
      const key = isCategory(b.plan, s.key) ? catKey(s.name) : s.key;
      if (isNew) next = renamed(next, s.key, key, s.name);
      next.shape = afterRename(b.shape ?? NONE, s.key, key, s.name, its);
    } else next.shape = differences(b.shape ?? NONE, b.plan, plan);
    next = { ...next, typed: ownTotals(b, next, s.do === 'rename' ? s.key : undefined) };
    b = s.do === 'rename' ? followNames(b, next, { from: its, to: s.name, inRows: isCategory(b.plan, s.key) }) : next;
  }
  return b === book ? book : withForecasts(b);
}

/** The book with another name for a category: in its rows, its rules and all of its lists. */
function renamed(book: Book, was: string, key: string, name: string): Book {
  const b: Book = { ...rekeyLists(book, was, key), rows: book.rows.map(renamer(was, name)), memoRules: book.memoRules.map(renamer(was, name)) };
  const at = b.google?.plan;
  if (at?.columns[was]) b.google = { ...b.google!, plan: { ...at, columns: otherKey(at.columns, was, key) } };
  return b;
}

const NONE: Shape = { added: [], removed: [], names: [], under: {}, totals: {}, order: [] };
const otherKey = <T>(o: Record<string, T>, was: string, key: string) => Object.fromEntries(Object.entries(o).map(([k, v]): [string, T] => [k === was ? key : k, v]));
const partsIn = (c: PlanColumn): Parts => ({ adds: c.adds ?? [], takes: c.takes ?? [] });
const sameParts = (a: Parts, b: Parts) => [...a.adds].sort().join('|') === [...b.adds].sort().join('|') && [...a.takes].sort().join('|') === [...b.takes].sort().join('|');

/** A column the way the sheet has it: in the group that it is in there, and adding up what it does there. */
export function asInSheet(c: PlanColumn, { under, totals }: Shape): PlanColumn {
  const [u, t] = [under[c.key], totals[c.key]];
  return { ...c, ...(u ? { under: u.was || undefined } : {}), ...(t ? { adds: t.was.adds, takes: t.was.takes.length ? t.was.takes : undefined } : {}) };
}

/** The differences there were, and those that a change from one plan to another adds. */
function differences(had: Shape, before: Plan, after: Plan): Shape {
  const [was, is] = [byKey(before), byKey(after)];
  const mine = new Set(had.added.map((c) => c.key));
  const under = Object.fromEntries(Object.entries(had.under).filter(([k]) => is.has(k)));
  const totals = Object.fromEntries(Object.entries(had.totals).filter(([k]) => is.has(k)));
  const details = Object.fromEntries(Object.entries(had.details ?? {}).filter(([k]) => is.has(k)));
  for (const c of after) {
    const old = was.get(c.key);
    if (!old || mine.has(c.key)) continue;
    if (old.under !== c.under) under[c.key] = { is: c.under ?? '', was: under[c.key]?.was ?? old.under ?? '' };
    if (c.detail && !sameDetail(c.detail, old.detail)) details[c.key] = c.detail;
    if (c.holds === 'total' && !sameParts(partsIn(old), partsIn(c))) totals[c.key] = { is: partsIn(c), was: totals[c.key]?.was ?? partsIn(old) };
  }
  return {
    names: had.names,
    added: after.filter((c) => mine.has(c.key) || !was.has(c.key)),
    removed: [...had.removed, ...before.filter((c) => !is.has(c.key) && !mine.has(c.key)).map((c) => asInSheet(c, had))],
    under: Object.fromEntries(Object.entries(under).filter(([, u]) => u.is !== u.was)),
    totals: Object.fromEntries(Object.entries(totals).filter(([, t]) => !sameParts(t.is, t.was))),
    ...(Object.keys(details).length ? { details } : {}),
    order: after.map((c) => c.key),
  };
}

function afterRename(had: Shape, was: string, key: string, name: string, its: string): Shape {
  const other = (k: string) => (k === was ? key : k);
  const parts = (p: Parts): Parts => ({ adds: p.adds.map(other), takes: p.takes.map(other) });
  const mine = had.added.some((c) => c.key === was);
  const earlier = had.names.find((n) => n.key === was);
  const there = earlier?.was ?? { key: was, name: its };
  return {
    added: withName(had.added, was, key, name),
    removed: withName(had.removed, was, key, name),
    names: [...had.names.filter((n) => n !== earlier), ...(mine || there.name === name ? [] : [{ key, name, was: there }])],
    under: otherKey(Object.fromEntries(Object.entries(had.under).map(([k, u]) => [k, { is: other(u.is), was: other(u.was) }])), was, key),
    totals: Object.fromEntries(Object.entries(had.totals).map(([k, t]) => [k, { is: parts(t.is), was: parts(t.was) }])),
    ...(had.details ? { details: had.details } : {}),
    order: had.order.map(other),
  };
}

/** Whether nothing is different any more. */
const isNone = (s: Shape, plan: Plan) =>
  !s.added.length && !s.removed.length && !s.names.length && !Object.keys(s.under).length && !Object.keys(s.totals).length && !s.details && s.order.every((k, i) => k === plan[i]?.key);

/**
 * Does the same to a book that was just read from the sheet. Where the sheet was changed in the same place since, it
 * stays as it is there.
 */
export function reshape(fresh: Book, s: Shape | undefined): Book {
  const { shape: _, ...plain } = fresh;
  if (!s) return plain;
  const theirs = byKey(fresh.plan);
  const mine = s.added.filter((c) => !theirs.has(c.key));
  const gone = new Set(s.removed.map((c) => c.key));
  const there = [...fresh.plan.filter((c) => !gone.has(c.key)), ...mine];
  const has = new Set(there.map((c) => c.key));

  const groups = new Map(there.map((c) => {
    const u = s.under[c.key];
    // A group that is gone from the sheet was renamed there, and then this was no change to where the column is.
    const keep = u && theirs.has(c.key) && ((c.under ?? '') === u.was || !theirs.has(u.was)) && (!u.is || has.has(u.is));
    const under = keep ? u.is : (c.under ?? '');
    return [c.key, has.has(under) ? under : ''];
  }));
  const wereHeads = headsOf(fresh.plan);
  // What stands under anything else than a group is an expense type.
  for (const c of mine) if (c.holds === 'total' && (!c.under || wereHeads.has(c.under))) wereHeads.add(c.key);
  const plan = there.map((c): PlanColumn => {
    const { under: _u, adds, takes, ...rest } = c;
    const under = groups.get(c.key);
    const own = s.totals[c.key];
    const at = (k: string) => {
      const n = direct(c, k);
      return own && theirs.has(c.key) && n === direct({ ...c, ...own.was }, k) ? direct({ ...c, ...own.is }, k) : n;
    };
    // The head of a group only counts what is in it.
    const keys = [...new Set([...(adds ?? []), ...(takes ?? []), ...(own ? [...own.is.adds, ...own.is.takes] : [])])].filter((k) => has.has(k) && (!wereHeads.has(c.key) || groups.get(k) === c.key));
    const [plus, minus] = [keys.filter((k) => at(k) > 0), keys.filter((k) => at(k) < 0)];
    return {
      ...rest, ...(c.holds === 'total' ? { adds: plus, ...(minus.length ? { takes: minus } : {}) } : {}), ...(under ? { under } : {}),
      ...(c.detail ? { detail: s.details?.[c.key] ?? c.detail } : {}),
    };
  });

  // New columns of the sheet go behind the one that they are next to there.
  const order = s.order.filter((k) => has.has(k));
  plan.forEach((c, i) => {
    if (order.includes(c.key)) return;
    const beside = i ? order.indexOf(plan[i - 1].key) : -1;
    order.splice(Math.max(beside, order.indexOf(c.under ?? '')) + 1, 0, c.key);
  });
  // The ones that say more about others are a list of their own behind the rest.
  const sorted = plan.sort((a, b) => Number(!!a.detail) - Number(!!b.detail) || order.indexOf(a.key) - order.indexOf(b.key));
  let b: Book = { ...plain, plan: sorted };
  for (const k of gone) b = rekeyLists(b, k, null, fresh);
  const left = differences({ ...NONE, names: s.names }, fresh.plan, sorted);
  return { ...b, typed: ownTotals(fresh, b), ...(isNone(left, fresh.plan) ? {} : { shape: left }) };
}

/**
 * For some months long ago, the sheet has totals of its own that aren't what their parts come to. They change by as
 * much as their parts do.
 */
function ownTotals(was: Book, now: Book, renamedKey?: string): Book['typed'] {
  // Another name changes no figure.
  if (renamedKey !== undefined) return now.typed;
  const [before, after] = [byKey(was.plan), byKey(now.plan)];
  const own = (cells: Record<string, number>) => Object.keys(cells).filter((k) => after.get(k)?.holds === 'total' && before.has(k));
  if (!Object.values(now.typed).some((cells) => own(cells).length)) return now.typed;
  const [there, here] = [figuresOf(was), figuresOf(now)];
  return Object.fromEntries(Object.entries(now.typed).map(([m, cells]) => {
    const done = new Map<string, number>();
    const at = (key: string): number => {
      const c = after.get(key);
      if (c?.holds !== 'total') return here.at(m, key) ?? 0;
      if (!done.has(key)) {
        const typed = was.typed[m]?.[key];
        const more = typed === undefined ? 0 : typed - partsOf(before.get(key)!).reduce((n, [k, sign]) => n + sign * (there.at(m, k) ?? 0), 0);
        done.set(key, partsOf(c).reduce((n, [k, sign]) => n + sign * at(k), more));
      }
      return done.get(key)!;
    };
    return [m, { ...cells, ...Object.fromEntries(own(cells).map((k) => [k, Math.round(at(k) * 100) / 100])) }];
  }));
}

/** The copy with the names that are used here. Gives back only the names that the sheet still has otherwise. */
export function withOurNames(copy: GoogleCopy, s: Shape | undefined): { copy: GoogleCopy; shape: Shape | undefined } {
  let c = copy;
  const names = (s?.names ?? []).filter(({ key, name, was }) => {
    const { planning } = c;
    const column = planning.plan.find((x) => x.key === was.key);
    const inRows = !column?.holds && c.rows.some((r) => r.category && catKey(r.category) === was.key);
    // When the sheet has columns for both names, they are two things there.
    const both = key !== was.key && planning.plan.some((x) => x.key === key);
    if (column ? both || column.name === name : !inRows) return false;
    const lists = Object.fromEntries((['forecast', 'extra', 'typed', 'entered', 'words'] as const).map((l) => [l, rekeyed(planning[l] as ByMonth<unknown>, was.key, key)])) as Pick<typeof planning, 'forecast' | 'extra' | 'typed' | 'entered' | 'words'>;
    const asOurs = (e: Entry) => withOtherKey(e, was.key, key);
    c = {
      ...c, ...(column?.holds ? {} : { rows: c.rows.map(renamer(was.key, name)), memoRules: c.memoRules.map(renamer(was.key, name)) }),
      planning: {
        ...planning, ...lists, entered: mapped(lists.entered, asOurs), extra: mapped(lists.extra, asOurs), plan: rename(planning.plan, was.key, key, name),
        ...(planning.place ? { place: { ...planning.place, columns: otherKey(planning.place.columns, was.key, key) } } : {}),
        ...(planning.holdings ? { holdings: { ...planning.holdings, holdings: withPlanKey(planning.holdings.holdings, was.key, key) } } : {}),
        figures: planning.figures.map((f) => (f.key === was.key ? { ...f, key, name } : f)),
      },
    };
    return true;
  });
  return { copy: c, shape: s && { ...s, names } };
}

/** What Google calls a category. */
export function googleNames(s: Shape | undefined): (category: string) => string {
  const names = new Map(s?.names.map((n) => [n.key, n.was.name]));
  return (category) => names.get(catKey(category)) ?? category;
}

// ---- what the screen asks ----

/** What a column is known by after it is given this name. */
export const keyAfter = (plan: Plan, key: string, name: string) => (isCategory(plan, key) ? catKey(name) : key);

/** The column with notes that stands beside it. */
export function notesOf(plan: Plan, key: string): PlanColumn | undefined {
  const i = plan.findIndex((c) => c.key === key && !c.detail);
  const next = plan[i + 1];
  return i >= 0 && next?.holds === 'words' && !next.detail && next.under === plan[i].under ? next : undefined;
}

export interface Place {
  /** The group's key, or '' for columns without a group. */
  key: string;
  name: string;
  income: boolean;
}

export const NO_GROUP = 'No group';

/** Where a column can go: any group, or none. Income only goes with other income. */
export function placesFor(plan: Plan, income?: boolean): Place[] {
  const [heads, incomes, columns] = [headsOf(plan), moneyIn(plan), byKey(plan)];
  const nameOf = (c: PlanColumn): string => (c.under && columns.has(c.under) ? `${nameOf(columns.get(c.under)!)} › ${c.name}` : c.name);
  const isIncome = (c: PlanColumn) => (c.adds?.length ? incomes.has(c.key) : c.income);
  const all: Place[] = [{ key: '', name: 'Income', income: true }, ...plan.filter((c) => heads.has(c.key)).map((c) => ({ key: c.key, name: nameOf(c), income: isIncome(c) })), { key: '', name: NO_GROUP, income: false }];
  return all.filter((p) => income === undefined || p.income === income);
}

/** The overall totals that a column of this kind can count in, and whether it does. */
export function countedIn(plan: Plan, key: string | null, income: boolean, under?: string): { key: string; name: string; counts: boolean }[] {
  const incomes = moneyIn(plan);
  return overallTotals(plan)
    .filter((t) => !t.takes?.length || !partsOf(t).some(([k, sign]) => sign > 0 && incomes.has(k)))
    .filter((t) => incomes.has(t.key) === income)
    .map((t) => ({ key: t.key, name: t.name, counts: (key && plan.some((c) => c.key === key) ? countOf(plan, t, key) : under ? countOf(plan, t, under) : usualCount(plan, t, income)) !== 0 }));
}

/** Why something can't be called this. Null when it can. */
export function nameProblem(book: Book, name: string, key?: string): string | null {
  const n = catKey(name);
  if (!n) return 'Give it a name.';
  const other = mainOf(book.plan).find((c) => catKey(c.name) === n && c.key !== key);
  if (other) return `There already is ${other.holds === 'total' ? 'a group or total' : 'a category'} called ${other.name}.`;
  // Without a column it can still be in use, and two categories can't become one.
  return key && isCategory(book.plan, key) && n !== key && book.rows.some((r) => r.category && catKey(r.category) === n) ? `${squash(name)} is another category already.` : null;
}

/** Why a column that says more about another one can't be called this. Null when it can. */
export function detailProblem(plan: Plan, name: string, under: string, key?: string): string | null {
  if (!catKey(name)) return 'Give it a name.';
  if (/[[\]]/.test(name)) return 'A name can’t have [ or ] in it, because those stand around names in formulas.';
  const other = plan.find((c) => c.detail && c.under === under && c.key !== key && catKey(c.name) === catKey(name));
  return other ? `There already is a column called ${other.name} there.` : null;
}

/** A key that no column has yet. */
export function keyFor(plan: Plan, name: string, is: (Change & { do: 'add' })['is'] | 'detail'): string {
  const base = columnKey(name, is === 'group' || is === 'type' ? 'total' : is === 'words' ? 'words' : is === 'detail' ? 'typed' : undefined);
  let key = base;
  for (let n = 2; is !== 'category' && plan.some((c) => c.key === key); n++) key = `${base} ${n}`;
  return key;
}
