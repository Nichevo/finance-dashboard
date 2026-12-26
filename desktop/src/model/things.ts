/**
 * The list of what you bought for your home: what is due to be replaced, what that costs, and a new thing in the list.
 * The list is a tab like the others, and stays the way that it is in the sheet. What the columns are called, and how long
 * things of a kind last, comes from the settings of the finance app, and so do the sums, so that both say the same.
 */
import type { AppConfig } from '../../../src/config/appConfig';
import { parseRange } from '../../../src/data/a1';
import { ASSET_DEFS, costNow, groupLives, groupOf, groupRules, groupSummaries, lifeOf, replacements, replacementsByYear, roomRules, skippedGroups } from '../../../src/model/assetGroups';
import { assetColumns, assetRows, readAssets, type Asset, type AssetRow } from '../../../src/model/extras';
import { defaultsOf } from '../../../src/model/scenario';
import { configOf, settingsIn } from './appSettings';
import { hasOldPrice, maybeGone } from './atHome';
import { widthOfList } from './besideList';
import type { Book } from './book';
import type { AppPart } from './forApp';
import { partsFor, type Calc } from './sheetCalc';
import { partsOf } from './sheetFormula';
import { textIn } from './tabCalc';
import { enterCells, readTyped, type TabEntry } from './tabEdit';
import { insertRows, removeRows } from './tabRows';
import { cellIn, sizeOf, unknownIn, type Tab } from './tabs';
import { shiftFormula } from './xlsx';

/** The columns that the tool knows. They are counted from 1, and missing when the list doesn't have them. */
export type ThingField = 'room' | 'item' | 'brand' | 'bought' | 'ended' | 'age' | 'life' | 'status' | 'price' | 'replace' | 'paid' | 'group';

/** Rows are counted from 1, as in the sheet. */
export interface Things {
  tab: string;
  config: AppConfig;
  /** The row with the headings, and the last one with a thing in it. */
  head: number;
  last: number;
  columns: Partial<Record<ThingField, number>>;
  /** Everything in the list, also what is gone. */
  all: AssetRow[];
  /** What there is now, the most worn first. */
  inUse: Asset[];
  /** What you mean to buy: a list with the same headings, further down in the tab. */
  planned: AssetRow[];
}

const fromOne = <T extends { row: number }>(x: T): T => ({ ...x, row: x.row + 1 });
/** The time of a day in a cell, as the app counts it. */
const timeOf = (serial: number) => (Math.floor(serial) - 25569) * 864e5;

/** Null when the tab has no such list. */
export function thingsIn(tab: Tab, calc: Calc, part: AppPart, now: Date): Things | null {
  const config = configOf(part.sheet.configGrid);
  const grid = textIn(tab, calc);
  const at = assetColumns(grid, config);
  /** The day itself where the cell has one. What it shows can have the month first. */
  const dayAt = (row: number, field: string, shown: number) => {
    const v = (at?.col[field] ?? -1) < 0 ? null : calc.value(tab.name, row, at!.col[field] + 1);
    return typeof v === 'number' ? timeOf(v) : shown;
  };
  const rows = assetRows(grid, config).map(fromOne).map((r) => ({ ...r, bought: dayAt(r.row, 'bought', r.bought), ended: dayAt(r.row, 'ended', r.ended) }));
  const all = rows.filter((r) => !r.planned);
  if (!at || !all.length) return null;
  return {
    tab: tab.name,
    config,
    head: at.head + 1,
    last: all[all.length - 1].row,
    columns: Object.fromEntries(Object.entries(at.col).flatMap(([field, i]) => (i < 0 ? [] : [[field, i + 1]]))),
    all,
    inUse: readAssets(grid, config, now).map(fromOne),
    planned: rows.filter((r) => r.planned),
  };
}

// ---- what is due ----

export interface Due {
  thing: Asset;
  /** Years from now, below zero when it is past its life. */
  years: number;
  /** NaN when there is no price. */
  cost: number;
}

/** So much a year goes to things of a kind, or in a room. */
export interface Share {
  name: string;
  count: number;
  aside: number;
}

export interface Replacing {
  /** The ones that are over first, the dearest on top, and then the others by when they are due. */
  due: Due[];
  /** How many of them are over, and what those cost together. */
  over: number;
  overCost: number;
  /** What it costs in each year from this one, prices rising. */
  years: { year: number; cost: number; names: string[] }[];
  kinds: Share[];
  rooms: Share[];
  /** What it takes to set aside in a year, for everything to be paid for once it wears out. */
  aside: number;
  /** How much dearer things get in a year. */
  rise: number;
}

/** The same as in the app before anything is changed there. */
const USUAL = defaultsOf(ASSET_DEFS);
/** How much dearer things get in a year. */
export const PRICE_RISE = USUAL.priceRise;

export function replacing({ inUse, config }: Things, now: Date): Replacing {
  const skipped = skippedGroups(config);
  const things = inUse.filter((a) => !skipped.has(a.group.toLowerCase()));
  const all = replacements(things, USUAL, now);
  const due = all.filter((r) => !r.repeat).map((r): Due => ({ thing: r.item, years: r.item.life - r.item.age, cost: r.overdue ? costNow(r.item) : r.cost }));
  const [over, ahead] = [due.filter((d) => d.years <= 0), due.filter((d) => d.years > 0)];
  const known = (n: number) => (Number.isFinite(n) ? n : 0);
  const shares = (by: Asset[]) => groupSummaries(by, USUAL, now).map(({ group, count, setAside }): Share => ({ name: group, count, aside: setAside })).filter((s) => s.aside >= 0.5).sort((a, b) => b.aside - a.aside);
  const kinds = shares(things);
  return {
    due: [...over.sort((a, b) => known(b.cost) - known(a.cost) || a.years - b.years), ...ahead.sort((a, b) => a.years - b.years)],
    over: over.length,
    overCost: over.reduce((n, d) => n + known(d.cost), 0),
    years: replacementsByYear(all, USUAL, now).map(({ year, cost }) => ({ year, cost, names: all.filter((r) => r.year === year).map((r) => r.item.item) })),
    kinds,
    rooms: shares(things.map((a) => ({ ...a, group: a.room || 'No room' }))),
    aside: kinds.reduce((n, k) => n + k.aside, 0),
    rise: PRICE_RISE,
  };
}

// ---- a part of the list ----

export type Which = 'all' | 'use' | 'due' | 'undated' | 'unpriced' | 'oldPrice' | 'maybeGone' | 'gone';

export interface Narrow {
  /** All of them when it is empty. */
  room: string;
  which: Which;
  /** Words that are somewhere in the row. */
  find: string;
}

export const WHOLE: Narrow = { room: '', which: 'all', find: '' };
export const isWhole = (n: Narrow) => !n.room && n.which === 'all' && !n.find.trim();

/** Due within this many years counts as due. */
const SOON = 1;

/** The rows of the list that are asked for. */
export function rowsFor(things: Things, tab: Tab, calc: Calc, { room, which, find }: Narrow): Set<number> {
  const { all, inUse } = things;
  const used = new Map(inUse.map((a) => [a.row, a]));
  const maybe = which === 'maybeGone' ? maybeGone(things) : [];
  const is: Record<Which, (r: AssetRow, a: Asset | undefined) => boolean> = {
    all: () => true,
    use: (_, a) => !!a,
    due: (_, a) => !!a && a.life - a.age <= SOON,
    undated: (_, a) => !!a && !Number.isFinite(a.age),
    unpriced: (_, a) => !!a && !Number.isFinite(costNow(a)),
    oldPrice: (_, a) => !!a && hasOldPrice(a),
    maybeGone: (_, a) => !!a && maybe.includes(a),
    gone: (r) => r.gone,
  };
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const text = words.length ? textIn(tab, calc) : [];
  return new Set(all.flatMap((r) => {
    if ((room && r.room !== room) || !is[which](r, used.get(r.row))) return [];
    const says = words.length ? text[r.row - 1].join(' ').toLowerCase() : '';
    return words.every((w) => says.includes(w)) ? [r.row] : [];
  }));
}

/** The rooms by name, also those with nothing left in them. */
export const roomsIn = ({ all }: Things) => [...new Set(all.map((r) => r.room).filter(Boolean))].sort((a, b) => a.localeCompare(b));

// ---- a new thing ----

/** Another column with words in it that most things have, such as the shop. */
export interface MoreField {
  col: number;
  name: string;
}

/** The last things in the list, which say what a new one looks like. */
const LIKE = 10;

export function moreFields(tab: Tab, things: Things): MoreField[] {
  const known = new Set(Object.values(things.columns));
  const rows = things.all.map((r) => r.row);
  const [first, last] = widthOfList(tab, things);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i).flatMap((col): MoreField[] => {
    const name = String(cellIn(tab, things.head, col)?.v ?? '').trim();
    const words = rows.filter((r) => typeof cellIn(tab, r, col)?.v === 'string' && cellIn(tab, r, col)?.f === undefined).length;
    return name && !known.has(col) && words * 3 >= rows.length ? [{ col, name }] : [];
  });
}

/** How long a thing like this usually lasts: the last one by that name, one that is still there first, or else what the app has for its kind. */
export function usualLife({ all, config }: Things, item: string, room: string): number {
  const name = item.trim().toLowerCase();
  const named = all.filter((r) => !r.lifeGuessed && r.item.trim().toLowerCase() === name);
  const same = named.findLast((r) => !r.gone) ?? named.at(-1);
  return same?.life ?? lifeOf(groupLives(config), groupOf(item, groupRules(config), room, roomRules(config)));
}

/** What is typed for a new thing, by its column. */
export type NewThing = Record<number, string>;

/** The last row that the totals of the list go to, and that the app reads. */
function reachOf(book: Book, tab: Tab, { head, last, all }: Things): number {
  const ends: number[] = [];
  const take = (top: number, bottom: number) => {
    // A range that takes in the whole list, and doesn't just go on to the end of the tab.
    if (top <= all[0].row && bottom >= last && Number.isFinite(bottom)) ends.push(bottom);
  };
  for (const t of [...book.tabs, ...book.behind]) {
    for (const line of t.cells) {
      for (const c of line) {
        const parts = c?.f === undefined ? null : partsFor(c.f);
        if (!parts) continue;
        for (const p of partsOf(parts)) if (p.is === 'range' && (p.tab ?? t.name).toLowerCase() === tab.name.toLowerCase()) take(p.top, p.bottom);
      }
    }
  }
  for (const d of settingsIn(book).datasets) {
    if (d.key !== 'assets' || d.tab !== tab.name) continue;
    const { r0 = 0, r1 = Infinity } = parseRange(`${d.tab}!${d.range}`);
    if (r0 + 1 <= head) take(all[0].row, r1 + 1);
  }
  return Math.min(...ends);
}

/** The one that is there most often, and of those the last one. */
const mostOf = <T>(all: T[]): T | undefined => {
  const times = (x: T) => all.filter((y) => y === x).length;
  return all.reduceRight<T | undefined>((best, x) => (best === undefined || times(x) > times(best) ? x : best), undefined);
};

/**
 * Puts a new thing at the end of the list, with the formulas that the others have. As long as there are empty rows that
 * the totals of the list take in, it goes into the first one. Before those run out, another row is put in, so that the
 * totals always go on to the end.
 */
export function addThing(book: Book, tab: Tab, things: Things, typed: NewThing, bought?: AssetRow): { book: Book; row: number } {
  const { last } = things;
  const isEmpty = (row: number) => !(tab.cells[row - 1] ?? []).some((c) => c && (c.v !== undefined || c.f !== undefined));
  const reach = reachOf(book, tab, things);
  const [isFree, isLast] = [isEmpty(last + 1), last + 1 > tab.cells.length];
  // The row above the last one is within every range, also when nothing is empty below it.
  const row = reach <= last ? last : last + 1;
  const goesIn = row === last || (!isLast && (!isFree || row >= reach || !isEmpty(row + 1)));
  let next = goesIn ? insertRows(book, tab.name, row, 1, last) : book;
  const now = next.tabs.find((t) => t.name === tab.name)!;
  const like = things.all.slice(-LIKE).map((r) => (goesIn && r.row >= row ? r.row + 1 : r.row));
  const width = sizeOf(tab.cells).cols;
  const entries = Array.from({ length: width }, (_, i) => i + 1).flatMap((col): TabEntry[] => {
    // It looks the way that most of the last ones do, because one of them can have a colour that says something about it.
    const look = now.looks[mostOf(like.map((r) => cellIn(now, r, col)?.s ?? 0))!];
    const text = typed[col]?.trim();
    if (text) {
      const { look: said, ...to } = readTyped(text, look);
      return [{ row, col, to, look: said ?? look }];
    }
    // A formula that most of the last ones have goes on in the new one.
    const shifted = like.flatMap((r) => {
      const f = cellIn(now, r, col)?.f;
      return f === undefined || unknownIn(f)?.length ? [] : [shiftFormula(f, row - r, 0)];
    });
    const most = mostOf(shifted);
    const usual = shifted.filter((f) => f === most).length * 2 > like.length ? most : undefined;
    return [{ row, col, to: usual === undefined ? null : { f: usual }, look }];
  });
  next = enterCells(next, tab.name, entries);
  if (bought) next = withoutRow(next, tab.name, widthOfList(tab, things), bought.row + (goesIn ? 1 : 0));
  return { book: next, row };
}

/** Takes a thing out of the list. The row stays when something beside the list has something in it, such as what was done for upkeep. */
function withoutRow(book: Book, name: string, [first, last]: [number, number], row: number): Book {
  const cells = book.tabs.find((t) => t.name === name)!.cells[row - 1] ?? [];
  const isBeside = cells.some((c, i) => (i + 1 < first || i + 1 > last) && (c?.v !== undefined || c?.f !== undefined));
  if (!isBeside) return removeRows(book, name, row, 1).book;
  return enterCells(book, name, Array.from({ length: last - first + 1 }, (_, i) => ({ row, col: first + i, to: null })));
}
