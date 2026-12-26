/**
 * The columns that the app's settings name. The app finds a column by the text above it, and which one it is of those with
 * the same text. That text is Google's. Here a column can have another name already, or not be in Google yet, and then it
 * is found by its name here. When it gets another name here, the settings go along with that.
 */
import { CONFIG_COLUMNS, CONFIG_TAB } from '../../../src/config/appConfig';
import { norm } from '../../../src/data/load';
import type { Book } from './book';
import { newLines } from './rowSteps';
import { enterTab, isBlankThere, placeOf, type TabEntry } from './tabEdit';
import { sizeOf, type Tab } from './tabs';
import { catKey } from './text';

export type ConfigColumn = (typeof CONFIG_COLUMNS)[number];

/** A row of the settings, with what is typed in it. */
export interface ConfigRow extends Record<ConfigColumn, string> {
  /** Counted from 1, as in the sheet. */
  row: number;
}

/** Where each column of the settings is, counted from 1, and 0 when it isn't there. */
export function configPlaces(grid: string[][]): Record<ConfigColumn, number> {
  const head = Array.from(grid[0] ?? [], (h) => (h ?? '').trim().toLowerCase());
  return Object.fromEntries(CONFIG_COLUMNS.map((c) => [c, head.indexOf(c) + 1])) as Record<ConfigColumn, number>;
}

/** The rows that say something, in the way that the app reads them. The type is in small letters. */
export function configRows(grid: string[][]): ConfigRow[] {
  const at = configPlaces(grid);
  return grid.flatMap((line, i) => {
    const texts = Object.fromEntries(CONFIG_COLUMNS.map((c) => [c, at[c] ? (line[at[c] - 1] ?? '').trim() : ''])) as Record<ConfigColumn, string>;
    const type = texts.type.toLowerCase();
    return i && type && !type.startsWith('#') ? [{ ...texts, type, row: i + 1 }] : [];
  });
}

/** What is typed in a tab. A formula is nothing here. */
const typedIn = (tab: Tab): string[][] => tab.cells.map((line) => Array.from(line, (c) => (c?.f === undefined ? String(c?.v ?? '') : '')));

/** The rows of the settings that Google doesn't have in this way, as far as they say which column it is. */
export function changedRows(config: Tab, at: Record<ConfigColumn, number>): (row: number) => boolean {
  if (isBlankThere(config)) return () => true;
  const fresh = newLines(config.steps);
  const which = [at.tab, at.header, at.occurrence];
  for (const cell of Object.keys(config.changed ?? {})) {
    const { row, col } = placeOf(cell);
    if (which.includes(col)) fresh.add(row);
  }
  return (row) => fresh.has(row);
}

/** The texts above the columns of a tab: in Google, and as they are here. The first one is that of column A. */
export interface Headings {
  there: string[];
  here: string[];
}

/** The columns that only the tool has, by key, with a place behind everything that the sheet has. */
function ownColumns(book: Book, from: number): { key: string; name: string; col: number }[] {
  const has = book.google?.plan?.columns ?? {};
  return [...book.plan, ...book.holdings].filter((c) => !(c.key in has)).map(({ key, name }, i) => ({ key, name, col: from + i + 1 }));
}

/** The last column of the planning tab that has something, or that has a heading. */
function lastColumn(book: Book, there: string[]): number {
  const plan = book.google!.plan!;
  const behind = book.behind.find((t) => t.name === plan.tab);
  return Math.max(there.length, behind ? sizeOf(behind.cells).cols : 0, ...Object.values(plan.columns), ...Object.values(plan.ahead ?? {}));
}

/** The headings of the planning tab with the names that its columns have here, and those that only are here behind them. */
export function planHeadings(book: Book, there: string[]): Headings {
  const place = book.google?.plan;
  if (!place) return { there, here: there };
  const here = Array.from(there, (h) => h ?? '');
  for (const { key, name } of book.shape?.names ?? []) if (place.columns[key]) here[place.columns[key] - 1] = name;
  for (const { name, col } of ownColumns(book, lastColumn(book, there))) here[col - 1] = name;
  return { there, here: Array.from(here, (h) => h ?? '') };
}

/** The book as if Google had a column for everything that is in it, in the places that `planHeadings` gives them. */
export function withOwnColumns(book: Book, there: string[]): Book {
  const place = book.google?.plan;
  const own = place ? ownColumns(book, lastColumn(book, there)) : [];
  return own.length ? { ...book, google: { ...book.google!, plan: { ...place!, columns: { ...place!.columns, ...Object.fromEntries(own.map((c) => [c.key, c.col])) } } } } : book;
}

const known = new WeakMap<string[], Map<string, number[]>>();
/** The columns with each heading, from left to right, counted from 0. */
export function columnsWith(headings: string[], name: string): number[] {
  let by = known.get(headings);
  if (!by) {
    by = new Map();
    headings.forEach((h, i) => {
      const key = norm(h ?? '');
      by!.set(key, [...(by!.get(key) ?? []), i]);
    });
    known.set(headings, by);
  }
  return by.get(norm(name)) ?? [];
}

/**
 * Which column this is, counted from 0, or -1. What Google has as well was written for the headings there, and what was
 * changed here for the headings here.
 */
export function columnFor({ there, here }: Headings, header: string, occurrence: number, isChanged: boolean): number {
  const [first, then] = isChanged ? [here, there] : [there, here];
  return columnsWith(first, header)[occurrence - 1] ?? columnsWith(then, header)[occurrence - 1] ?? -1;
}

/** What a setting says about which one it is. Without a number it is the first one. */
export const occurrenceIn = (text: string) => (Number.isInteger(Number(text)) && Number(text) > 0 ? Number(text) : 1);

/** The heading and the number that find this column, counted from 0. */
export const namedBy = (headings: string[], col: number) => ({ header: headings[col].replace(/\s+/g, ' ').trim(), occurrence: columnsWith(headings, headings[col]).indexOf(col) + 1 });

/** Every column here has the name that comes after this change, so what the settings call them goes along with it. */
export function followNames(was: Book, now: Book, renamed: { from: string; to: string; inRows: boolean }): Book {
  const config = now.tabs.find((t) => t.name === CONFIG_TAB);
  const plan = now.google?.plan;
  if (!config || !plan) return now;
  const grid = typedIn(config);
  const at = configPlaces(grid);
  const rows = configRows(grid);
  const row = Number(rows.findLast((r) => r.type === 'setting' && r.key === `header_row:${plan.tab}`)?.value || 1);
  const behind = now.behind.find((t) => t.name === plan.tab);
  const there = Array.from(behind?.cells[row - 1] ?? [], (c) => String(c?.v ?? ''));
  const [before, after] = [planHeadings(was, there), planHeadings(now, there)];
  const isChanged = changedRows(config, at);
  const [from, to] = [catKey(renamed.from), renamed.to];
  // As long as Google has another name for a category, its rows there have that name.
  const theirs = now.shape?.names.find((n) => n.key === catKey(to))?.was.name ?? to;
  const entries = rows.flatMap((r): TabEntry[] => {
    const put = (column: ConfigColumn, v: string | number): TabEntry[] => (at[column] ? [{ row: r.row, col: at[column], to: { v } }] : []);
    if (r.type === 'bankcat' && renamed.inRows) {
      const names = r.value.split(',').map((n) => n.trim()).filter(Boolean);
      if (!names.some((n) => catKey(n) === from)) return [];
      const all = names.flatMap((n) => (catKey(n) === from ? [theirs, to] : [n]));
      return put('value', all.filter((n, i) => all.findIndex((x) => catKey(x) === catKey(n)) === i).join(', '));
    }
    if (r.type !== 'field' || r.tab !== plan.tab) return [];
    const col = columnFor(before, r.header, occurrenceIn(r.occurrence), isChanged(r.row));
    if (col < 0) return [];
    const { header, occurrence } = namedBy(after.here, col);
    const isOther = norm(header) !== norm(r.header);
    return [
      ...(isOther ? put('header', header) : []),
      ...(occurrence !== occurrenceIn(r.occurrence) ? put('occurrence', occurrence) : []),
      // The app shows it by that name too, unless it was given one of its own there.
      ...(isOther && norm(r.label) === norm(r.header) ? put('label', header) : []),
    ];
  });
  const next = enterTab(config, entries);
  return next === config ? now : { ...now, tabs: now.tabs.map((t) => (t === config ? next : t)) };
}
