/** What to say about a variable of a plan in a line of its own: a name that fits, and what a little more of it does. */
import type { Effect } from '../model/planRisks';
import { kindOf } from '../model/tabEdit';
import { percent, short, whole } from './format';

/** Words between brackets that say all that is in it make a name too long for a line, unless they are only a few. */
const LISTED = /\s*(?:-\s*)?\([^()]{12,}\)/g;
export const shortName = (name: string) => name.replace(LISTED, '').trim() || name;

/** The names for a list. Where two would be the same, both keep all of it. */
export function shortNames(names: string[]): Map<string, string> {
  const n = new Map<string, number>();
  for (const name of names) n.set(shortName(name), (n.get(shortName(name)) ?? 0) + 1);
  return new Map(names.map((name) => [name, n.get(shortName(name))! > 1 ? name : shortName(name)]));
}

export const inWords = (text: string) => (text === 'Y' || text === 'TRUE' ? 'Yes' : text === 'N' || text === 'FALSE' ? 'No' : text);

export interface EffectWords {
  /** What was changed, such as "+0.5%" or "No". */
  step: string;
  /** What comes of it, such as "+$120k" or "gone at 71". */
  text: string;
  isGood: boolean;
  /** All of it in a sentence. */
  says: string;
}

/** Less than this at the age that they are compared at isn't worth an amount. */
const LITTLE = 500;

/** `format` is how the variable is written in the sheet, and `ages` are those of the plan with the one that is compared at. */
export function effectWords({ by, to, more, gone }: Effect, format: string | undefined, ages: { at: number; end: number }): EffectWords {
  const amount = by === undefined ? '' : kindOf(format) === 'percent' || Math.abs(by) < 0.1 ? percent(by).replace('.0%', '%') : format?.includes('$') ? short(by) : by < 1 ? String(by) : whole(by);
  const [step, change] = to === undefined ? [`+${amount}`, `With ${amount} more`] : [inWords(to), `With ${inWords(to)}`];
  const money = `${more < 0 ? '−' : '+'}${short(Math.abs(more))}`;
  const then = Math.abs(more) < LITTLE ? `there is about the same at ${ages.at}` : `there is ${short(Math.abs(more))} ${more < 0 ? 'less' : 'more'} at ${ages.at}`;
  if (gone === undefined) return { step, text: Math.abs(more) < LITTLE ? 'little' : money, isGood: more >= 0, says: `${change}, ${then}.` };
  return gone === null
    ? { step, text: `lasts to ${ages.end}`, isGood: true, says: `${change}, the money lasts past ${ages.end}, and ${then}.` }
    : { step, text: `gone at ${gone}`, isGood: more >= 0, says: `${change}, the money is gone at ${gone}, and ${then}.` };
}
