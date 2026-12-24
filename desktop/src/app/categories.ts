/** Finding a category by typing a few letters of it. */
import { bankColumns, categoryNames, rowMonth, type Book } from '../model/book';
import { addMonths, monthLabel } from '../model/dates';
import { lastOver } from '../model/figures';
import { catKey, squash } from '../model/text';

/** What the screen calls a row that you've said doesn't count. */
export const NOT_COUNTED = 'Not counted';

export const categoryLabel = (category: string | undefined) => category || NOT_COUNTED;

export interface CategoryName {
  name: string;
  /** Since when nothing went on it. Missing when it is in use, or new. */
  old?: string;
}

/**
 * Every category there is: the ones in use, most used first, then the planning tab's others, and last the ones that
 * nothing went on in the last year.
 */
export function allNames(book: Book): CategoryName[] {
  const last = new Map<string, string>();
  for (const r of book.rows) {
    if (r.category && rowMonth(r) > (last.get(catKey(r.category)) ?? '')) last.set(catKey(r.category), rowMonth(r));
  }
  const used = categoryNames(book.rows);
  const others = bankColumns(book).map((c) => squash(c.name)).filter((n) => !last.has(catKey(n)));
  const since = addMonths(lastOver(book), -11);
  const all = [...used, ...others].map((name): CategoryName => {
    const month = last.get(catKey(name));
    return month && month < since ? { name, old: monthLabel(month) } : { name };
  });
  return [...all.filter((n) => !n.old), ...all.filter((n) => n.old)];
}

/** Names that fit what was typed: those that start with it, then those with a word that does, then the rest. */
export function matches(typed: string, names: CategoryName[]): CategoryName[] {
  const t = catKey(typed);
  if (!t) return names;
  const rank = ({ name }: CategoryName) => {
    const k = catKey(name);
    if (k.startsWith(t)) return 0;
    if (k.split(/[^a-z0-9]+/).some((word) => word.startsWith(t))) return 1;
    return k.includes(t) ? 2 : 3;
  };
  return names
    .map((name) => ({ name, rank: rank(name) }))
    .filter((x) => x.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.name);
}
