/**
 * How long the things at home lasted, from the ones that are gone. That says what to count on for the next one, and it
 * is only as good as what was written down on the day that something went.
 */
import { skippedGroups } from '../../../src/model/assetGroups';
import { GONE_WORDS, type Asset, type AssetRow } from '../../../src/model/extras';
import type { Book } from './book';
import { enterCells, readTyped, type TabEntry } from './tabEdit';
import { cellIn, lookIn, type Tab } from './tabs';
import type { Things } from './things';

export interface Past {
  row: number;
  brand: string;
  status: string;
  /** Years from the day that it was bought to the day that it was gone. */
  years: number;
}

export interface Lifespan {
  /** The way that it was written last. */
  name: string;
  /** The last one first. */
  past: Past[];
  /** In years. */
  average: number;
  /** What the list counts on for the ones that are there now, or else for the last one that was. */
  life: number;
  /** The ones that are there now, the oldest first. */
  now: Asset[];
}

const YEAR = 365.25 * 864e5;
/** So close to its age today, a number of years just goes on counting after a thing is gone. */
const COUNTING = 0.1;

const nameOf = (item: string) => item.trim().toLowerCase();

/** How long a thing that is gone lasted. NaN when nothing says so. */
export function lastedFor({ bought, ended, years }: AssetRow, now: Date): number {
  if (Number.isFinite(bought) && Number.isFinite(ended)) return (ended - bought) / YEAR;
  const today = (now.getTime() - bought) / YEAR;
  return Number.isFinite(ended) || Math.abs(years - today) > COUNTING || !Number.isFinite(bought) ? years : NaN;
}

/** The ones that had the most of them first. */
export function lifespans({ all, inUse, config }: Things, now: Date): Lifespan[] {
  const skipped = skippedGroups(config);
  const by = new Map<string, { name: string; past: (Past & { ended: number; life: number })[] }>();
  for (const r of all) {
    const years = r.gone && !skipped.has(r.group.toLowerCase()) ? lastedFor(r, now) : NaN;
    if (!(years > 0)) continue;
    const key = nameOf(r.item);
    const has = by.get(key) ?? { name: '', past: [] };
    by.set(key, { name: r.item, past: [...has.past, { row: r.row, brand: r.brand === r.item ? '' : r.brand, status: r.status, years, ended: Number.isFinite(r.ended) ? r.ended : 0, life: r.life }] });
  }
  return [...by]
    .map(([key, { name, past }]): Lifespan => {
      const sorted = [...past].sort((a, b) => b.ended - a.ended);
      const there = inUse.filter((a) => nameOf(a.item) === key).sort((a, b) => (Number.isFinite(b.age) ? b.age : -1) - (Number.isFinite(a.age) ? a.age : -1));
      const newest = there.findLast((a) => Number.isFinite(a.age)) ?? there[0];
      return {
        name: newest?.item ?? name,
        past: sorted.map(({ row, brand, status, years }) => ({ row, brand, status, years })),
        average: past.reduce((n, p) => n + p.years, 0) / past.length,
        life: newest?.life ?? sorted[0].life,
        now: there,
      };
    })
    .sort((a, b) => b.past.length - a.past.length || a.name.localeCompare(b.name));
}

/** A number of years to count on: half years count while it is short. */
const inYears = (n: number) => (n < 5 ? Math.max(0.5, Math.round(n * 2) / 2) : Math.round(n));

/** One that is gone could be an accident. */
const ENOUGH = 2;
/** Less than this part of what the list counts on is no difference. */
const SAME = 0.2;

/**
 * What to count on for the ones that are there now, when that isn't what the list says. Never less than one of them has
 * lasted already.
 */
export function betterLife({ past, average, life, now }: Lifespan): number | null {
  const years = inYears(average);
  const isShorter = years < life && now.some((a) => a.age > years);
  return now.length && past.length >= ENOUGH && !isShorter && years !== life && Math.abs(average - life) / life >= SAME ? years : null;
}

/** Counts on this many years for the ones that are there now. */
export function countOn(book: Book, tab: Tab, { columns }: Things, { now }: Lifespan, years: number): Book {
  const { life } = columns;
  return life ? enterCells(book, tab.name, now.map(({ row }) => ({ row, col: life, to: { v: years } }))) : book;
}

// ---- something is gone ----

/** What the list says for things that are gone, the most used first. */
export function waysToGo({ all }: Things): string[] {
  const count = new Map<string, number>();
  for (const r of all) if (r.gone && r.status) count.set(r.status, (count.get(r.status) ?? 0) + 1);
  return [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
}

/** What is written for a thing that is gone, when nobody says why. */
const GONE = 'Gone';

export const canGo = ({ columns }: Things) => !!(columns.ended || columns.status);

/** Writes down when a thing went and what happened, in the columns that the list has for that. `day` is typed, such as 24/12/2026. */
export function takeLeave(book: Book, tab: Tab, { columns, all }: Things, row: number, day: string, why: string): Book {
  const { ended, bought, status } = columns;
  const entries: TabEntry[] = [];
  if (ended && day.trim()) {
    // It looks like the other days in the list.
    const like = [ended, bought].flatMap((col) => (col ? all.map((r) => ({ row: r.row, col })) : [])).find(({ row: r, col }) => typeof cellIn(tab, r, col)?.v === 'number' && lookIn(tab, r, col)?.format);
    const look = like && lookIn(tab, like.row, like.col);
    const { look: said, ...to } = readTyped(day, look);
    entries.push({ row, col: ended, to, look: look ?? said });
  }
  const says = why.trim() || GONE;
  // Without a day it is only gone when the words say so.
  if (status) entries.push({ row, col: status, to: { v: entries.length || GONE_WORDS.test(says) ? says : `${GONE}, ${says}` } });
  return enterCells(book, tab.name, entries);
}
