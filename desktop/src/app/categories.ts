/** Finding a category by typing a few letters of it. */
import { bankColumns, categoryNames, type Book } from '../model/book';
import { catKey, squash } from '../model/text';

/** What the screen calls a row that you've said doesn't count. */
export const NOT_COUNTED = 'Not counted';

export const categoryLabel = (category: string | undefined) => category || NOT_COUNTED;

/** Every category there is: the ones in use, most used first, then the planning tab's others. */
export function allNames(book: Book): string[] {
  const used = categoryNames(book.rows);
  const have = new Set(used.map(catKey));
  return [...used, ...bankColumns(book).map((c) => squash(c.name)).filter((n) => !have.has(catKey(n)))];
}

/** Names that fit what was typed: those that start with it, then those with a word that does, then the rest. */
export function matches(typed: string, names: string[]): string[] {
  const t = catKey(typed);
  if (!t) return names;
  const rank = (name: string) => {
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
