/**
 * Who has the last word: this tool, or Google. While the tool does, a copy of the Google sheet only says what is
 * different there. Nothing here changes by it, but for what is remembered of Google: which rows and changes it has by now.
 */
import type { Book, PlanColumn } from './book';
import type { Entry } from './entry';
import { sameEntry } from './entry';
import { lastOver } from './figures';
import type { Merged } from './googleSync';
import { worthAt } from './holdingEdit';
import { isHolding } from './holdingValues';
import { fullName } from './planColumns';
import { entryAt } from './planEdit';
import { cellName } from './sheetFormula';
import { sameTyped, type Tab, type TabCell } from './tabs';
import { sameWorth } from './worthEntry';

/**
 * `tool` is the usual one: the tool leads, and Google is kept as a backup. With `google` a fresh copy wins, as it used
 * to. With `alone` Google isn't used any more, and nothing asks for it.
 */
export type Leads = 'tool' | 'google' | 'alone';
export const leadsOf = (book: Pick<Book, 'leads'>): Leads => book.leads ?? 'tool';

export function withLeads(book: Book, to: Leads): Book {
  if (leadsOf(book) === to) return book;
  const { leads: _, ...rest } = book;
  return to === 'tool' ? rest : { ...rest, leads: to };
}

/** Whether a copy of the sheet is only looked at. The very first one is where everything comes from. */
export const isOnlyCompared = (book: Pick<Book, 'leads' | 'google'>) => !!book.google && leadsOf(book) !== 'google';

/** Something that is otherwise in Google. */
export interface CellApart {
  when: string;
  key: string;
  name: string;
  mine: Entry | null;
  google: Entry | null;
}

export interface TabApart {
  tab: string;
  /** Missing when only one of the two has the tab. */
  cell?: string;
  only?: 'here' | 'google';
  mine?: TabCell | null;
  google?: TabCell | null;
}

/** What using Google's version would change here. */
export interface Apart {
  added: Merged['added'];
  changed: Merged['changed'];
  cells: CellApart[];
  tabs: TabApart[];
  /** Whether rows or columns of the planning or the bank tab moved, so that what is pasted there could end up in the wrong place. */
  moved: boolean;
}

export const countApart = ({ added, changed, cells, tabs }: Apart) => added + changed.length + cells.length + tabs.length;

type Tabs = Pick<Book, 'tabs'>;

/** Each cell of a tab that isn't as in the other one. */
function cellsApart(mine: Tab, google: Tab): TabApart[] {
  const out: TabApart[] = [];
  for (let r = 0; r < Math.max(mine.cells.length, google.cells.length); r++) {
    const [a, b] = [mine.cells[r] ?? [], google.cells[r] ?? []];
    for (let c = 0; c < Math.max(a.length, b.length); c++) {
      if (!sameTyped(a[c] ?? null, b[c] ?? null)) out.push({ tab: mine.name, cell: cellName(r + 1, c + 1), mine: a[c] ?? null, google: b[c] ?? null });
    }
  }
  return out;
}

/** The same for all tabs, but these. `merged` are the ones that using Google's version would give. */
export function tabsApart({ tabs: mine }: Tabs, { tabs: merged }: Tabs, but: string[] = []): TabApart[] {
  const theirs = new Map(merged.map((t) => [t.name, t]));
  const has = new Set(mine.map((t) => t.name));
  return [
    ...mine.flatMap((t): TabApart[] => {
      if (but.includes(t.name)) return [];
      const other = theirs.get(t.name);
      return other ? cellsApart(t, other) : [{ tab: t.name, only: 'here' }];
    }),
    ...merged.filter((t) => !has.has(t.name)).map((t): TabApart => ({ tab: t.name, only: 'google' })),
  ];
}

const LISTS = ['entered', 'typed', 'words', 'worth', 'expect'] as const;

function planApart(mine: Book, merged: Book): CellApart[] {
  const columns = new Map([...merged.plan, ...mine.plan].map((c) => [c.key, c]));
  const names = new Map([...merged.holdings, ...mine.holdings].map((h) => [h.key, h.name]));
  // What was expected of a month that is over in one of them has done its work.
  const over = [lastOver(mine), lastOver(merged)].sort()[1];
  const isPast = (when: string, c: PlanColumn) => when.length > 4 && when <= over && !c.detail;
  const out = new Map<string, CellApart>();
  for (const list of LISTS) {
    const both = [mine[list], merged[list]] as Record<string, Record<string, Entry>>[];
    for (const when of new Set(both.flatMap((b) => Object.keys(b)))) {
      for (const key of new Set(both.flatMap((b) => Object.keys(b[when] ?? {})))) {
        const c = columns.get(key);
        const isWorth = list === 'worth' || list === 'expect';
        if (isWorth ? !names.has(key) : !c || (list === 'entered' && isPast(when, c))) continue;
        const [a, b] = isWorth ? [worthAt(mine, when, key), worthAt(merged, when, key)] : both.map((x) => x[when]?.[key] ?? null);
        if (isWorth ? sameWorth(a, b) : list === 'words' ? a === b : sameEntry(a, b, c!.detail ? 1e-7 : undefined)) continue;
        out.set(`${when} ${key}`, { when, key, name: isWorth ? names.get(key)! : fullName((mine.plan.includes(c!) ? mine : merged).plan, c!), mine: a, google: b });
      }
    }
  }
  return [...out.values()].sort((a, b) => b.when.localeCompare(a.when) || a.name.localeCompare(b.name));
}

/** Whether what both of them have stands in the same place still. */
function isMoved(mine: Book, merged: Book): boolean {
  const [a, b] = [mine.google!, merged.google!];
  const differs = <T>(x: Record<string, T> = {}, y: Record<string, T> = {}) => Object.keys(x).some((k) => y[k] !== undefined && y[k] !== x[k]);
  const blocks = Object.entries(a.blocks).some(([kind, block]) => {
    const now = b.blocks[kind as keyof typeof b.blocks];
    return !!block && (!now || now.first !== block.first || now.roles.join() !== block.roles.join());
  });
  return a.tab !== b.tab || blocks || (!!a.plan && (!b.plan || a.plan.tab !== b.plan.tab || differs(a.plan.rows, b.plan.rows) || differs(a.plan.columns, b.plan.columns)));
}

/** `but` are tabs that are looked at in another way. */
export const apartIn = (mine: Book, { book, added, changed }: Pick<Merged, 'book' | 'added' | 'changed'>, but: string[] = []): Apart => ({
  added,
  changed,
  cells: planApart(mine, book),
  tabs: tabsApart(mine, book, but),
  moved: isMoved(mine, book),
});

/** The cells of the plan that Google still lacks, or has otherwise by now. */
function changedStill(mine: Book, merged: Book): Book['changed'] {
  const columns = new Map(mine.plan.map((c) => [c.key, c]));
  const [over, wasOver] = [lastOver(merged), lastOver(mine)];
  const out: Book['changed'] = {};
  for (const [when, cells] of Object.entries(mine.changed)) {
    for (const [key, change] of Object.entries(cells)) {
      const c = columns.get(key);
      const put = (as: typeof change) => ((out[when] ??= {})[key] = as);
      const now = merged.changed[when]?.[key];
      if (now) put(now);
      else if (isHolding(key)) {
        const google = worthAt(merged, when, key);
        if (!sameWorth(worthAt(mine, when, key), google)) put({ was: google });
      } else if (!c) put(change);
      else {
        const google = entryAt(merged, c, when, over);
        if (!sameEntry(entryAt(mine, c, when, wasOver), google, c.detail ? 1e-7 : undefined)) put({ was: google });
      }
    }
  }
  return out;
}

/** The same for other tabs. Their cells stay what they are. */
export function tabsStill({ tabs: mine }: Tabs, { tabs: merged }: Tabs): Tab[] {
  const theirs = new Map(merged.map((t) => [t.name, t]));
  return mine.map((t) => {
    const other = theirs.get(t.name);
    if (!other) return t;
    const { changed: had, steps: _s, made: _m, was: _w, ...bare } = t;
    if (!cellsApart(t, other).length) {
      const { changed, steps, made, was } = other;
      return { ...bare, ...(changed ? { changed } : {}), ...(steps ? { steps } : {}), ...(made ? { made } : {}), ...(was !== undefined ? { was } : {}) };
    }
    // With rows or columns that Google doesn't have yet, its cells can't be told apart one by one.
    if (!had || t.steps || other.steps || other.cells.length > t.cells.length) return t;
    const { changed: _c, ...rest } = t;
    const apart = new Map(cellsApart(t, other).map((d) => [d.cell!, d.google]));
    const changed: NonNullable<Tab['changed']> = {};
    for (const cell of Object.keys(had)) {
      const google = apart.get(cell);
      if (other.changed && cell in other.changed) changed[cell] = other.changed[cell];
      else if (google !== undefined) changed[cell] = google?.f !== undefined ? { f: google.f } : google?.v !== undefined ? { v: google.v } : null;
    }
    return Object.keys(changed).length ? { ...rest, changed } : rest;
  });
}

/**
 * The book after a look at a copy of the sheet. No figure is another one: only what Google has by now is up to date, so
 * that what is left to paste there is right.
 */
export function afterLooking(mine: Book, merged: Book): Book {
  const [had, now] = [mine.google!, merged.google!];
  // The formulas here go by the places that they were made for.
  if (isMoved(mine, merged)) return { ...mine, google: { ...had, loaded: now.loaded, file: now.file } };
  const at = new Map(merged.rows.map((r) => [r.id, r.sheetRow]));
  const rows = mine.rows.map((r) => {
    const row = at.get(r.id);
    if (row === r.sheetRow) return r;
    const { sheetRow: _, ...rest } = r;
    return row ? { ...rest, sheetRow: row } : rest;
  });
  const { plan, ...others } = now;
  // Up to which month the sheet's own sums count is a part of the figures.
  const google = { ...others, ...(had.plan && plan ? { plan: { ...plan, over: had.plan.over } } : {}) };
  return { ...mine, rows, google, changed: changedStill(mine, merged), tabs: tabsStill(mine, merged), gone: merged.gone };
}
