/** What formulas call the columns: each by its name, and by a name of its own where two would have the same one. */
import type { Book } from './book';
import { catKey, squash } from './text';

export interface Names {
  nameOf(key: string): string;
  keyOf(name: string): string | undefined;
}

/** The plan's columns have the first choice. After them come the ones that say more about those, and then what everything is worth. */
export function namesOf({ plan, holdings }: Pick<Book, 'plan' | 'holdings'>): Names {
  const names = new Map<string, string>();
  const keys = new Map<string, string>();
  const give = (key: string, name: string, more: string | undefined) => {
    const isFree = (n: string) => !keys.has(catKey(n));
    let own = squash(name);
    if (!isFree(own) && more) own = `${own} (${more})`;
    for (let [n, base] = [2, own]; !isFree(own); n++) own = `${base} ${n}`;
    names.set(key, own);
    keys.set(catKey(own), key);
  };
  const byKey = new Map(plan.map((c) => [c.key, c]));
  for (const c of plan) if (!c.detail && c.holds !== 'words') give(c.key, c.name, undefined);
  for (const c of plan) if (c.detail && c.holds !== 'words') give(c.key, c.name, byKey.get(c.under ?? '')?.name);
  for (const h of holdings) give(h.key, h.name, 'worth');
  return { nameOf: (key) => names.get(key) ?? key, keyOf: (name) => keys.get(catKey(name)) };
}
