/** The columns of a big table that stay in view beside the months. Each screen keeps their keys in its view, as `kept`. */
import { isBorrowed } from '../model/borrowed';
import type { DropPlace } from './Grid';

/** The kept columns with this one in front of another of them, or behind them all. */
export function withKept(kept: string[], key: string, before?: string): string[] {
  if (key === before) return kept;
  const others = kept.filter((k) => k !== key);
  const at = before === undefined ? -1 : others.indexOf(before);
  return at < 0 ? [...others, key] : [...others.slice(0, at), key, ...others.slice(at)];
}

/** What the pin in a heading shows and does. */
export const pinFor = (kept: string[], key: string, onKeep: (kept: string[]) => void) => ({
  isKept: kept.includes(key),
  ...(isBorrowed(key) ? { letGoHint: 'Take it out of this table' } : {}),
  onKeep: (isKept: boolean) => onKeep(isKept ? withKept(kept, key) : kept.filter((k) => k !== key)),
});

/**
 * Drops a heading among the first columns, which stay in view: that keeps it there too, or changes their order. Columns
 * about the same thing have the same key and stay together.
 */
export function dropFixed(columns: { key: string; name: string }[], fixed: number, from: number, col: number, right: boolean, kept: string[], onKeep: (kept: string[]) => void): DropPlace {
  const { key, name } = columns[from];
  const own = columns.slice(0, fixed).map((c) => c.key);
  const [first, last] = [own.indexOf(own[col]), own.lastIndexOf(own[col])];
  const line = (first === last ? right : col > (first + last) / 2 || (col === (first + last) / 2 && right)) ? last + 1 : first;
  const before = own.slice(line).find((k) => k !== key);
  return { line, label: `${name}: ${from < fixed ? 'move within what stays in view' : 'keep it in view'}`, drop: () => onKeep(withKept(kept, key, before)) };
}

export const FIXED_HINT = 'These stay beside the months. Drag another heading here to keep that in view as well.';
