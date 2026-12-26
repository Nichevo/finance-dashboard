/**
 * Where the rows and columns of a tab are in a fresh copy of it, when some were put in, moved or taken out in Google
 * itself. Nothing says so there, so they are known by what is in them.
 */
import { sizeOf, type Tab, type TabCell } from './tabs';

/** Where a line is in the other list, both counted from 1. Null when it isn't there any more. */
type Where = (line: number) => number | null;

/** The most work that comparing two lists line by line may be. */
const MOST = 9_000_000;

/** What was typed in a cell. Of a formula it only says that there is one, because those change when others come and go. */
const typed = (c: TabCell | undefined) => (c?.f !== undefined ? '=' : c?.v === undefined ? '' : `${typeof c.v === 'string' ? '"' : ''}${c.v}`);
const wordsOf = (all: string[]) => all.filter((x) => x.startsWith('"') && x.trim().length > 1);
/** What a line has in it, and only its words. Without the gaps, so that empty cells in between change nothing. */
const inLine = (cells: (TabCell | undefined)[]): [all: string, words: string] => {
  const all = cells.map(typed).filter(Boolean);
  return [all.join('\t'), wordsOf(all).join('\t')];
};

/** The longest list of pairs in both, in their order. The numbers count from 0, and `to` isn't among them. */
function pairs(a: string[], b: string[], from: [number, number], to: [number, number]): [number, number][] {
  let [[i, j], [m, n]] = [from, to];
  const [before, behind]: [number, number][][] = [[], []];
  while (i < m && j < n && a[i] === b[j]) before.push([i++, j++]);
  while (m > i && n > j && a[m - 1] === b[n - 1]) behind.unshift([--m, --n]);
  const [h, w] = [m - i, n - j];
  if (!h || !w || h * w > MOST) return [...before, ...behind];
  // By row and column, how many pairs there are at most from there on.
  const best = Array.from({ length: h + 1 }, () => new Uint16Array(w + 1));
  for (let r = h - 1; r >= 0; r--) for (let c = w - 1; c >= 0; c--) best[r][c] = a[i + r] === b[j + c] ? best[r + 1][c + 1] + 1 : Math.max(best[r + 1][c], best[r][c + 1]);
  const between: [number, number][] = [];
  for (let r = 0, c = 0; r < h && c < w; ) {
    if (a[i + r] === b[j + c]) between.push([i + r++, j + c++]);
    else if (best[r + 1][c] >= best[r][c + 1]) r++;
    else c++;
  }
  return [...before, ...between, ...behind];
}

/** The lines of one list in the other: those with the same in them, then those with the same words, and then what is left between them. */
function matched(mine: [string, string][], theirs: [string, string][]): Where {
  const to = new Map<number, number>();
  const taken = new Set<number>();
  const keep = (a: number, b: number) => (to.set(a, b), taken.add(b));
  const look = (level: 0 | 1 | 2, from: [number, number], end: [number, number]) => {
    const [h, w] = [end[0] - from[0], end[1] - from[1]];
    if (!h || !w) return;
    if (level === 2) {
      if (h === w) for (let i = 0; i < h; i++) keep(from[0] + i, from[1] + i);
      return;
    }
    // An empty line, or one without words, says nothing about which one it is among the words.
    const all = (of: [string, string][], side: string) => of.map((x, i) => x[level] || (level ? `${side}${i}` : ''));
    let at = from;
    for (const [a, b] of pairs(all(mine, 'a'), all(theirs, 'b'), from, end)) {
      look(level === 0 ? 1 : 2, at, [a, b]);
      keep(a, b);
      at = [a + 1, b + 1];
    }
    look(level === 0 ? 1 : 2, at, end);
  };
  look(0, [0, 0], [mine.length, theirs.length]);
  // One that went somewhere else is known by its words, when no other line has the same.
  const once = (all: [string, string][]) => {
    const at = new Map<string, number>();
    all.forEach(([, words], i) => words && at.set(words, at.has(words) ? -1 : i));
    return at;
  };
  const [here, there] = [once(mine), once(theirs)];
  for (const [words, i] of here) {
    const j = there.get(words) ?? -1;
    if (i >= 0 && j >= 0 && !to.has(i) && !taken.has(j)) keep(i, j);
  }
  // Past the last ones there is nothing to know them by.
  return (line) => (line > mine.length ? line + theirs.length - mine.length : to.has(line - 1) ? to.get(line - 1)! + 1 : null);
}

const asBefore: Where = (line) => line;

export function linesIn(theirs: Tab, mine: Tab): { row: Where; col: Where } {
  const [a, b] = [sizeOf(mine.cells), sizeOf(theirs.cells)];
  // When there are more or fewer columns and as many rows, it was the columns that came or went.
  const row = a.rows === b.rows && a.cols !== b.cols ? asBefore : matched(mine.cells.map((line) => inLine(Array.from(line ?? []))), theirs.cells.map((line) => inLine(Array.from(line ?? []))));
  if (a.cols === b.cols && a.rows !== b.rows) return { row, col: asBefore };
  // Rows that came or went would make every column another one.
  const both = mine.cells.flatMap((_, r) => (row(r + 1) === null ? [] : [[r, row(r + 1)! - 1]]));
  const columns = (tab: Tab, side: 0 | 1, n: number) => Array.from({ length: n }, (_, c) => inLine(both.map((x) => tab.cells[x[side]]?.[c])));
  return { row, col: matched(columns(mine, 0, a.cols), columns(theirs, 1, b.cols)) };
}
