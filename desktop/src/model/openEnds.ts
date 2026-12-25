/**
 * Google's download has no ranges without an end. It gives them the last row that the tab with the formula has, and not
 * the one that they look at: Things!C2:C in a tab of 50 rows becomes Things!C2:C50, whatever there is below that in
 * Things. What was typed that way itself mostly has a $ in front of that row, or ends somewhere else.
 */
import { sizeOf, type Tab } from './tabs';

/** A range in another tab whose last row has no $. */
const RANGE = /(!\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3})(\d+)(?![\w(])/g;
const outsideQuotes = (f: string, how: (part: string) => string) => f.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : how(part))).join('');

/** The tab with those ranges as they are in Google. */
export function withOpenEnds(tab: Tab): Tab {
  const { rows } = sizeOf(tab.cells);
  const ends = new Map<number, number>();
  for (const line of tab.cells) for (const cell of line) {
    if (cell?.f?.includes('!')) outsideQuotes(cell.f, (part) => (part.replace(RANGE, (all, _, end: string) => (ends.set(Number(end), (ends.get(Number(end)) ?? 0) + 1), all)), part));
  }
  // A tab has only one last row, and nothing in it is below that.
  const [last] = [...ends].filter(([end]) => end >= rows).sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!last) return tab;
  const cells = tab.cells.map((line) => {
    const next = line.map((cell) => {
      const f = cell?.f?.includes('!') ? outsideQuotes(cell.f, (part) => part.replace(RANGE, (all, open: string, end: string) => (Number(end) === last ? open : all))) : cell?.f;
      return f === cell?.f ? cell : { ...cell, f };
    });
    return next.some((c, i) => c !== line[i]) ? next : line;
  });
  return { ...tab, cells };
}
