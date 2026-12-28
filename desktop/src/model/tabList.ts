/**
 * Adding, copying, renaming and removing whole tabs, and a fresh copy of the sheet that doesn't have all of that yet.
 * Tabs go by their names, so everything that knows one by its name follows along when that changes.
 */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import type { Book } from './book';
import { linesIn } from './lineMatch';
import { keepTabs, enterTab, isBlankThere, type TabClash, type TabEntry } from './tabEdit';
import { cellName } from './sheetFormula';
import { withShow } from './tabHidden';
import { keepLooks } from './tabLooks';
import { redoSteps } from './tabRows';
import { cellIn, looksIn, sameTyped, sizeOf, type Tab, type Typed } from './tabs';
import { squash } from './text';

type Lists = Pick<Book, 'tabs' | 'behind'>;

/** The most letters that Google takes. */
export const LONGEST_NAME = 100;

const isSameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** What Google calls it. Undefined while it isn't there. */
const inGoogle = (t: Tab): string | undefined => (t.made && !t.made.isThere ? undefined : (t.was ?? t.name));
/** The settings tab of the app is found by its name, and says where the rest is. */
export const isFixed = (name: string) => name === CONFIG_TAB;

/** What is wrong with a name for a tab, in words. Null when nothing is. `of` is the tab that gets it, when that is there already. */
export function wrongTabName(book: Book, name: string, of?: string): string | null {
  const wanted = squash(name);
  if (!wanted) return 'It needs a name.';
  if (book.tabs.some((t) => t.name !== of && isSameName(t.name, wanted)) || book.behind.some((t) => isSameName(t.name, wanted))) return 'Another tab is called that already.';
  if (isFixed(wanted)) return 'The finance app looks for its settings in a tab with that name.';
  // A fresh copy would take the one for the other.
  const theirs = [...book.gone, ...book.tabs.flatMap((t) => (t.was !== undefined && t.name !== of ? [t.was] : []))];
  return theirs.some((n) => isSameName(n, wanted)) ? 'Google still has another tab with that name. Load a fresh copy without it first, or choose another name.' : null;
}

/** A name that is free: "Loan 2" for a copy of "Loan". */
export function freeName(book: Book, like: string): string {
  const [, plain] = like.match(/^(.*?)(?: \d+)?$/)!;
  for (let n = 2; ; n++) if (wrongTabName(book, `${plain} ${n}`) === null) return `${plain} ${n}`;
}

/** Puts a tab in the list behind this one, or at its end. */
function behindOne(tabs: Tab[], tab: Tab, after?: string): Tab[] {
  const at = tabs.findIndex((t) => t.name === after);
  return at < 0 ? [...tabs, tab] : [...tabs.slice(0, at + 1), tab, ...tabs.slice(at + 1)];
}

const EMPTY: Omit<Tab, 'name'> = { cells: [], looks: [{}], widths: {}, hidden: { rows: [], cols: [] }, frozen: { rows: 0, cols: 0 } };

/** An empty tab, behind this one. */
export const addTab = (book: Book, name: string, after?: string): Book => ({ ...book, tabs: behindOne(book.tabs, { ...EMPTY, name: squash(name), made: {} }, after) });

/** A copy of a tab, behind it. A formula in it only looks at the first one when it says the name of that. */
export function copyTab(book: Book, from: string, name: string): Book {
  const tab = book.tabs.find((t) => t.name === from);
  if (!tab) return book;
  const { was: _w, made, isHidden: _h, ...rest } = tab;
  // Google makes it from the one that it has.
  const like = made && !made.isThere ? made.like : from;
  const to = squash(name);
  return {
    ...book,
    tabs: behindOne(book.tabs, { ...rest, name: to, made: like === undefined ? {} : { like } }, from),
    // A copy of a plan by age would be out of the list on its own.
    away: { ...book.away, [to]: false },
    ...(book.variables[from] ? { variables: { ...book.variables, [to]: book.variables[from] } } : {}),
  };
}

const PLAIN = /^(?!(?:[A-Za-z]{1,3}\d+|[Rr]\d*[Cc]\d*|true|false)$)[A-Za-z_][A-Za-z0-9_]*$/i;
/** The name of a tab as a formula has it. */
const quoted = (name: string) => (PLAIN.test(name) ? name : `'${name.replace(/'/g, "''")}'`);
/** Text in quotes, or the name of a tab. */
const TAB = /"[^"]*"|(?:'((?:[^']|'')+)'|(?<![\w.#])([A-Za-z_][\w.]*))!/g;

/** A formula once a tab got another name. */
export function formulaRenamed(f: string, from: string, to: string): string {
  if (!f.toLowerCase().includes(from.toLowerCase().replace(/'/g, "''"))) return f;
  return f.replace(TAB, (all, inQuotes?: string, plain?: string) => {
    const name = inQuotes?.replace(/''/g, "'") ?? plain;
    return name !== undefined && isSameName(name, from) ? `${quoted(to)}!` : all;
  });
}

/** The names of the tabs that a formula looks at. */
export const tabsNamed = (f: string): string[] => (f.includes('!') ? [...f.matchAll(TAB)].flatMap(([, inQuotes, plain]) => inQuotes?.replace(/''/g, "'") ?? plain ?? []) : []);

/** All tabs once one of them got another name. */
function renamedIn({ tabs, behind }: Lists, from: string, to: string): Lists {
  const after = <T extends { f?: string }>(cell: T): T => {
    const f = cell.f && formulaRenamed(cell.f, from, to);
    return f === cell.f ? cell : { ...cell, f };
  };
  const each = (tab: Tab): Tab => {
    const cells = tab.cells.map((line) => {
      const next = line.map((c) => c && after(c));
      return next.some((c, i) => c !== line[i]) ? next : line;
    });
    return {
      ...tab,
      ...(tab.name === from ? { name: to } : {}),
      cells,
      ...(tab.changed ? { changed: Object.fromEntries(Object.entries(tab.changed).map(([cell, typed]) => [cell, typed && after(typed)])) } : {}),
      ...(tab.made?.like === from ? { made: { ...tab.made, like: to } } : {}),
    };
  };
  return { tabs: tabs.map(each), behind: behind.map(each) };
}

/** The rows of the app's settings that are about a tab. `key` is the workbook that it is in. */
function settingsFor(config: Tab | undefined, key: string, name: string): { row: number; tab: number; key: number }[] {
  const text = (row: number, col: number) => String(cellIn(config, row, col)?.v ?? '').trim();
  const head = Array.from(config?.cells[0] ?? [], (_, i) => text(1, i + 1).toLowerCase());
  const [type, tab, workbook, its] = ['type', 'tab', 'value', 'key'].map((h) => head.indexOf(h) + 1);
  return (config?.cells ?? []).flatMap((_, i) => {
    const row = i + 1;
    // Only a list can come from another workbook.
    const from = text(row, type).toLowerCase() === 'dataset' ? text(row, workbook) : '';
    return row > 1 && from === key && (text(row, tab) === name || text(row, its) === `header_row:${name}`) ? [{ row, tab, key: its }] : [];
  });
}

const settingsOf = (book: Book) => (book.within ? { key: book.within.key, config: book.within.settings } : { key: '', config: book.tabs.find((t) => t.name === CONFIG_TAB) });

/** The app's settings with the new name of a tab in them. */
function settingsRenamed(config: Tab, key: string, from: string, to: string): Tab {
  return enterTab(config, settingsFor(config, key, from).map(({ row, tab, key: its }): TabEntry =>
    cellIn(config, row, tab)?.v === from ? { row, col: tab, to: { v: to } } : { row, col: its, to: { v: `header_row:${to}` } }));
}

const withKey = <T>(all: Record<string, T>, from: string, to: string): Record<string, T> => (Object.hasOwn(all, from) ? Object.fromEntries(Object.entries(all).map(([k, v]) => [k === from ? to : k, v])) : all);
const withoutKey = <T>(all: Record<string, T>, name: string): Record<string, T> => (Object.hasOwn(all, name) ? Object.fromEntries(Object.entries(all).filter(([k]) => k !== name)) : all);

/** Gives a tab another name. Everything that looks at it goes on doing so. */
export function renameTab(book: Book, from: string, name: string): Book {
  const to = squash(name);
  if (from === to || !book.tabs.some((t) => t.name === from)) return book;
  const all = renamedIn(book, from, to);
  const tabs = all.tabs.map(({ was, ...t }): Tab => {
    if (t.name !== to) return was === undefined ? t : { ...t, was };
    const theirs = was ?? from;
    return (t.made && !t.made.isThere) || theirs === to ? t : { ...t, was: theirs };
  });
  const next: Book = {
    ...book, ...all, tabs,
    away: withKey(book.away, from, to),
    bar: withKey(book.bar, from, to),
    variables: withKey(book.variables, from, to),
    resets: book.resets.map((r) => (r.tab === from ? { ...r, tab: to } : r)),
    ...(book.google?.looksAt ? { google: { ...book.google, looksAt: looksRenamed(book.google.looksAt, from, to) } } : {}),
  };
  const { key, config } = settingsOf(next);
  if (!config) return next;
  const settings = settingsRenamed(config, key, from, to);
  return next.within ? { ...next, within: { ...next.within, settings } } : { ...next, tabs: next.tabs.map((t) => (t === config ? settings : t)) };
}

const looksRenamed = (looks: Record<string, string[]>, from: string, to: string) => Object.fromEntries(Object.entries(looks).map(([tab, at]) => [tab, at.map((n) => (isSameName(n, from) ? to : n))]));

/** Takes a tab out. Formulas that look at it have no answer then. */
export function removeTab(book: Book, name: string): Book {
  const tab = book.tabs.find((t) => t.name === name);
  if (!tab) return book;
  const theirs = inGoogle(tab);
  // Google makes a copy before it removes this one, and it can have another name there.
  const tabs = book.tabs.filter((t) => t !== tab).map((t): Tab => (t.made?.like === name && theirs !== undefined ? { ...t, made: { ...t.made, like: theirs } } : t));
  return { ...book, tabs, gone: theirs === undefined ? book.gone : [...book.gone, theirs], away: withoutKey(book.away, name), bar: withoutKey(book.bar, name), variables: withoutKey(book.variables, name) };
}

/** The other tabs with a formula that looks at this one. */
export const usedBy = (book: Book, name: string): string[] =>
  book.tabs.filter((t) => t.name !== name && t.cells.some((line) => line.some((c) => c?.f?.toLowerCase().includes(name.toLowerCase().replace(/'/g, "''")) && looksIn(c.f, name)))).map((t) => t.name);

/** What goes by a tab, and would miss it. */
export interface Missed {
  /** The tabs with a formula that looks at it, also those that the tool has figures of its own for. */
  tabs: string[];
  /** Whether the finance app reads it. */
  byApp: boolean;
}

export function missing(book: Book, name: string): Missed {
  const { key, config } = settingsOf(book);
  const planned = Object.entries(book.google?.looksAt ?? {}).flatMap(([tab, at]) => (at.some((n) => isSameName(n, name)) ? [tab] : []));
  return { tabs: [...planned, ...usedBy(book, name)], byApp: settingsFor(config, key, name).length > 0 };
}

// ---- a fresh copy ----

/** What Google would have in the cells of a tab, where that isn't what is in them here. */
function differencesFrom(theirs: Tab, mine: Tab): Record<string, Typed> {
  const [a, b] = [sizeOf(theirs.cells), sizeOf(mine.cells)];
  const out: Record<string, Typed> = {};
  for (let row = 1; row <= Math.max(a.rows, b.rows); row++) {
    for (let col = 1; col <= Math.max(a.cols, b.cols); col++) {
      const [was, is] = [cellIn(theirs, row, col), cellIn(mine, row, col)];
      // Google fills those in itself.
      if (!is?.grown && !sameTyped(was, is)) out[cellName(row, col)] = was?.f !== undefined ? { f: was.f } : was?.v !== undefined ? { v: was.v } : null;
    }
  }
  return out;
}

/** A tab of a fresh copy with what is only for the tool: how it looks here, how wide its columns are, what stays in view and what is shown. */
function withOwn(theirs: Tab, mine: Tab): Tab {
  if (!mine.dressed && !mine.wide && !mine.stays && !mine.show) return theirs;
  const to = linesIn(theirs, mine);
  const moved = <T>(all: Record<number, T> = {}, line: (n: number) => number | null): Record<number, T> =>
    Object.fromEntries(Object.entries(all).flatMap(([n, has]) => (line(Number(n)) === null ? [] : [[line(Number(n)), has]])));
  const wide = moved(mine.wide, to.col);
  const next = { ...keepLooks(theirs, mine, to), ...(Object.keys(wide).length ? { wide } : {}), ...(mine.stays ? { stays: mine.stays } : {}) };
  return mine.show ? withShow(next, { rows: moved(mine.show.rows, to.row), cols: moved(mine.show.cols, to.col) }) : next;
}

/** The order that the tabs had here, with those that Google doesn't have behind the ones that they were behind. */
function inOrder(theirs: Tab[], own: Tab[], mine: Tab[]): Tab[] {
  const order = mine.map((t) => t.name);
  return own.reduce((all, tab) => {
    const before = order.slice(0, order.indexOf(tab.name)).findLast((name) => all.some((t) => t.name === name));
    return before === undefined ? [tab, ...all] : behindOne(all, tab, before);
  }, theirs);
}

/**
 * The tabs of a fresh copy, with everything that was done to the ones here and isn't in Google yet: tabs that were added,
 * renamed and removed, rows and columns, and what was typed.
 */
export function bringOver(fresh: Lists, { tabs: mine, gone }: Pick<Book, 'tabs' | 'gone'>): Lists & Pick<Book, 'gone'> & { clashes: TabClash[] } {
  const names = new Set(fresh.tabs.map((t) => t.name));
  const isLeft = (t: Tab) => t.was !== undefined && names.has(t.was) && !names.has(t.name);
  const renamed = mine.filter(isLeft).reduce((all, t) => renamedIn(all, t.was!, t.name), { tabs: fresh.tabs, behind: fresh.behind });
  const has = new Set(renamed.tabs.map((t) => t.name));
  // What Google would have, once it has made the tabs that are new here.
  const isNew = (t: Tab) => !!t.made && !t.made.isThere && !has.has(t.name);
  const [ours, those] = [mine.filter(isNew), mine.filter((t) => !isNew(t))];
  const madeThere = ours.map((t): Tab => {
    const like = t.made!.like === undefined ? undefined : renamed.tabs.find((x) => x.name === t.made!.like);
    return { ...(like ?? EMPTY), name: t.name, made: like ? { like: like.name } : {} };
  });
  const again = redoSteps({ ...renamed, tabs: [...renamed.tabs, ...madeThere] }, mine.filter((t) => !isBlankThere(t)));
  const { tabs, clashes } = keepTabs(again.tabs.filter((t) => has.has(t.name)), those);
  const kept = tabs.filter((t) => has.has(t.name)).map((t): Tab => {
    const had = those.find((x) => x.name === t.name);
    return !had ? t : {
      ...withOwn(t, had),
      ...(isLeft(had) ? { was: had.was } : {}),
      ...(had.made ? { made: { isThere: true } } : {}),
    };
  });
  // One that Google doesn't have any more only stays for what was changed in it. Then all of it is new there.
  const lost = tabs.filter((t) => !has.has(t.name)).map(({ was: _w, steps: _s, ...t }): Tab => ({ ...t, made: {}, changed: differencesFrom({ ...EMPTY, name: t.name }, t) }));
  const own = ours.map(({ changed: _c, steps: _s, ...t }): Tab => {
    const theirs = again.tabs.find((x) => x.name === t.name)!;
    const changed = differencesFrom(theirs, t);
    return { ...t, made: theirs.made, ...(theirs.steps ? { steps: theirs.steps } : {}), ...(Object.keys(changed).length ? { changed } : {}) };
  });
  const left = gone.filter((name) => names.has(name));
  return { tabs: inOrder(kept.filter((t) => !left.includes(t.was ?? t.name)), [...own, ...lost], mine), behind: again.behind, gone: left, clashes };
}

/** Which tabs the formulas of these look at, by the names that they have here. */
export const looksHere = (looks: Record<string, string[]> | undefined, tabs: Tab[]) =>
  tabs.reduce((all, t) => (all && t.was !== undefined ? looksRenamed(all, t.was, t.name) : all), looks);
