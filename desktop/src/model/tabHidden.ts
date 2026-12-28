/**
 * Which rows and columns of a tab are out of sight. The tool goes by what the sheet hides, until someone shows or hides
 * them here. That is for the tool only, so a fresh copy doesn't change it, and Google never hears of it.
 */
import type { Book } from './book';
import type { Tab } from './tabs';

export type Way = 'rows' | 'cols';
type Hides = Pick<Tab, 'hidden' | 'show'>;

/** The rows or the columns that are out of sight here, by their numbers in the sheet. */
export function hiddenHere({ hidden, show }: Hides, way: Way): Set<number> {
  const out = new Set(hidden[way]);
  for (const [line, isShown] of Object.entries(show?.[way] ?? {})) {
    if (isShown) out.delete(Number(line));
    else out.add(Number(line));
  }
  return out;
}

/** Those that the sheet hides and that are shown here. */
export const shownHere = ({ hidden, show }: Hides, way: Way): number[] => hidden[way].filter((line) => show?.[way]?.[line]);

/** Without what is the same as in the sheet, so that this only has what someone chose here. */
export function withShow<T extends Tab>(tab: T, show: NonNullable<Tab['show']>): T {
  const { show: _was, ...rest } = tab;
  const own = Object.fromEntries((['rows', 'cols'] as const).flatMap((way) => {
    const theirs = new Set(tab.hidden[way]);
    const some = Object.entries(show[way] ?? {}).filter(([line, isShown]) => isShown === theirs.has(Number(line)));
    return some.length ? [[way, Object.fromEntries(some)]] : [];
  }));
  return (Object.keys(own).length ? { ...rest, show: own } : rest) as T;
}

/** Shows these rows or columns of a tab, or takes them out of sight. What is in them counts either way. */
export function showLines(book: Book, name: string, way: Way, lines: number[], isShown: boolean): Book {
  const tab = book.tabs.find((t) => t.name === name);
  const some = tab ? lines.filter((line) => hiddenHere(tab, way).has(line) === isShown) : [];
  if (!tab || !some.length) return book;
  const next = withShow(tab, { ...tab.show, [way]: { ...tab.show?.[way], ...Object.fromEntries(some.map((line) => [line, isShown])) } });
  return { ...book, tabs: book.tabs.map((t) => (t === tab ? next : t)) };
}

/** One that is out of sight, or a few beside each other that have no name to tell them apart by. */
export interface OutOfSight {
  first: number;
  last: number;
  name: string;
}

/** What is out of sight, in the order of the sheet. */
export function outOfSight(lines: number[], nameOf: (line: number) => string): OutOfSight[] {
  const all: OutOfSight[] = [];
  for (const line of lines) {
    const [name, before] = [nameOf(line), all.at(-1)];
    if (before && !name && !before.name && before.last === line - 1) before.last = line;
    else all.push({ first: line, last: line, name });
  }
  return all;
}

/**
 * Where a table goes on past something that is out of sight: by the place of a line that is shown, counted from 0, what is
 * hidden right before it. `shown` and `hidden` are in the order of the sheet.
 */
export function gapsIn(shown: number[], hidden: number[]): Map<number, number[]> {
  const gaps = new Map<number, number[]>();
  let at = 0;
  for (const line of hidden) {
    while (at < shown.length && shown[at] < line) at++;
    if (at === shown.length) break;
    gaps.set(at, [...(gaps.get(at) ?? []), line]);
  }
  return gaps;
}
