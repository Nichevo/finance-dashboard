/** How a tab says which rows of a list it shows, and in which order. */
import { asShown } from '../model/asShown';
import { hasRule, type Arranged, type ColumnKind, type ListColumn, type Rule } from '../model/lists';
import { plural } from './format';

const SIZES: [up: string, down: string] = ['Smallest first', 'Largest first'];
/** What the two orders of a column are called. */
export const ORDERS: Record<ColumnKind, [up: string, down: string]> = { text: ['A to Z', 'Z to A'], number: SIZES, percent: SIZES, date: ['Oldest first', 'Newest first'] };

/** A column, with its heading. */
export type Named = Pick<ListColumn, 'kind' | 'format'> & { name: string };

/** The most things that are named. With more, it says how many there are. */
const NAMED = 3;

const either = (all: string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} or ${all.at(-1)}` : all[0]);

/** Such as "Shelf is Top or Wall" and "Paid from $25.00". */
export function ruleWords({ only, words, from, to }: Omit<Rule, 'col'>, { name, format }: Named): string {
  const say = (n: number) => asShown(n, format);
  const range = from !== undefined && from === to ? `is ${say(from)}` : [from !== undefined && `from ${say(from)}`, to !== undefined && `up to ${say(to)}`].filter(Boolean).join(' ');
  const ticked = only && (only.length > NAMED ? `is one of ${only.length}` : only.length ? `is ${either(only.map((t) => t || 'empty'))}` : 'has nothing ticked');
  return `${name} ${[ticked, words?.trim() && `has “${words.trim()}”`, range].filter(Boolean).join(' and ')}`;
}

/** How much is shown of a list, by what, and how it is sorted. Each is a sentence, or empty when there is nothing to say. */
export function viewWords({ rules, sorts, rows, of }: Pick<Arranged, 'rules' | 'sorts' | 'rows' | 'of'>, about: (col: number) => Named): { shown: string; by: string; sorted: string } {
  const all = rules.filter(hasRule);
  const [first, ...others] = sorts.map((s) => ({ ...s, ...about(s.col) }));
  return {
    shown: all.length ? `${rows.length} of ${plural(of, 'row')} shown.` : '',
    by: all.length ? `${all.map((r) => ruleWords(r, about(r.col))).join(', and ')}.` : '',
    sorted: first ? `Sorted by ${first.name}, ${lower(ORDERS[first.kind][first.isDown ? 1 : 0])}${others.length ? `, then by ${others.map((s) => s.name).join(' and ')}` : ''}.` : '',
  };
}

/** "largest first", but still "A to Z". */
const lower = (order: string) => (order.endsWith('first') ? order.toLowerCase() : order);
