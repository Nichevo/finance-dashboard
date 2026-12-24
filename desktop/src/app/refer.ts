/** Putting the name of a column into a formula that is being typed, by clicking on one of its cells. */

export interface Typing {
  text: string;
  /** Where the next letter goes. */
  caret: number;
  /** What was put in by the last click, for as long as nothing was typed since. Another click puts something else there. */
  put?: { from: number; to: number };
}

/** Whether a formula goes on with a name here: at its start, or behind a sign, a bracket or "of". */
const WAITS = /(?:^=|[=(,+\-*/<>&^]|\bof)\s*$/i;

/** The text with this name in it. Null when a name can't go where the caret is, so that a click means something else. */
export function withName({ text, caret, put }: Typing, name: string): Typing | null {
  if (!text.trimStart().startsWith('=')) return null;
  const isAgain = put?.to === caret;
  const before = text.slice(0, isAgain ? put.from : caret);
  if (!isAgain && !WAITS.test(before)) return null;
  const to = before.length + name.length;
  return { text: `${before}${name}${text.slice(caret)}`, caret: to, put: { from: before.length, to } };
}

/** What a cell is called in the formula of another one, so many months later. Null when a formula can't look at it. */
export function nameFrom(back: number, name: string | null): string | null {
  if (back < 0 || (!back && !name)) return null;
  const when = !back ? '' : back === 1 ? 'last month' : back === 12 ? 'last year' : back % 12 ? `${back} months ago` : `${back / 12} years ago`;
  return name ? `[${name}]${when && ` ${when}`}` : when;
}
