/** Copying, pasting and filling blocks of cells, in a table that has rows and columns of more than one kind. */
import type { RefObject } from 'react';
import { parseDelimited } from '../model/text';
import { plural } from './format';
import { blockOf, type Selection } from './Grid';

/** A table's cells, as far as that takes. */
export interface Cells<R, C, E> {
  rows: R[];
  columns: C[];
  /** Rows of the same kind are copied and filled together. The others between them are passed over. */
  kindOf: (r: R) => string;
  canType: (r: R, c: C) => boolean;
  /** What was typed there, or else its figure. */
  contentOf: (r: R, c: C) => E | null;
  textOf: (r: R, c: C) => string;
  /** What was typed or pasted. Null when it is blank, undefined when it can't be read. */
  read: (text: string, r: R, c: C) => E | null | undefined;
  /** For a table that is filled with rows from another sheet, whose columns can be a little different. */
  outside?: {
    /** All columns there are, the hidden ones among them. A row from outside can have something for those as well. */
    every: C[];
    /** Whether a cell is worked out from others. It stays so, whether or not the row has something for it. */
    isWorkedOut: (r: R, c: C) => boolean;
    /** How badly a text would fit in a cell. */
    misfit: (text: string, r: R, c: C) => number;
  };
}

export interface Filled<R, C, E> {
  r: R;
  c: C;
  entry: E | null;
}

/** What was copied last, so that pasting it in rows of the same kind keeps more than its text. */
export interface Copied<E> {
  kind: string;
  text: string;
  entries: (E | null)[][];
}

const linesOf = <R, C, E>(t: Cells<R, C, E>, top: number, bottom: number, like: R) => t.rows.slice(top, bottom + 1).filter((r) => t.kindOf(r) === t.kindOf(like));

/** Every cell of a selection. */
export function cellsIn<R, C, E>(t: Pick<Cells<R, C, E>, 'rows' | 'columns'>, s: Selection): { r: R; c: C }[] {
  const b = blockOf(s);
  return t.rows.slice(b.top, b.bottom + 1).flatMap((r) => t.columns.slice(b.left, b.right + 1).map((c) => ({ r, c })));
}

export function copyBlock<R, C, E>(t: Cells<R, C, E>, s: Selection): Copied<E> {
  const b = blockOf(s);
  const columns = t.columns.slice(b.left, b.right + 1);
  const lines = linesOf(t, b.top, b.bottom, t.rows[s.at.row]);
  return {
    kind: t.kindOf(t.rows[s.at.row]),
    text: lines.map((r) => columns.map((c) => t.textOf(r, c)).join('\t')).join('\n'),
    entries: lines.map((r) => columns.map((c) => t.contentOf(r, c))),
  };
}

export interface Pasted<R, C, E> {
  cells: Filled<R, C, E>[];
  /** How many couldn't be read. */
  bad: number;
  /** How many were left as they are, because they are worked out. */
  left: number;
}

/** Puts a block of text in from the selection on. What can't be typed into, such as a total, is passed over. */
export function pasteBlock<R, C, E>(t: Cells<R, C, E>, s: Selection, text: string, copied: Copied<E> | null): Pasted<R, C, E> {
  const block = parseDelimited(text, '\t');
  const [h, w] = [block.length, Math.max(0, ...block.map((line) => line.length))];
  if (!h || !w) return { cells: [], bad: 0, left: 0 };
  const b = blockOf(s);
  const like = t.rows[s.at.row];
  const mine = copied?.kind === t.kindOf(like) && copied.text === text.replace(/\r\n/g, '\n').replace(/\n$/, '') ? copied.entries : null;
  const [tall, wide] = [linesOf(t, b.top, b.bottom, like).length, b.right - b.left + 1];
  // A block that fits in the selection a whole number of times fills it.
  const [down, across] = [tall % h ? h : Math.max(h, tall), wide % w ? w : Math.max(w, wide)];
  const lines = linesOf(t, b.top, t.rows.length - 1, like).slice(0, down);
  const from = t.columns.slice(b.left);
  let columns = from.slice(0, across);
  // One cell goes where you point, and so does what was copied here.
  const outside = mine || w < 2 ? undefined : t.outside;
  if (outside) {
    // The row can be without the cells that are worked out, and it can have the hidden ones. It goes where it fits best.
    const newest = lines[lines.length - 1];
    const typed = (some: C[]) => some.filter((c) => t.canType(newest, c) && !outside.isWorkedOut(newest, c)).slice(0, w);
    const all = outside.every.slice(outside.every.indexOf(from[0]));
    const misfit = (some: C[]) => lines.slice(0, h).reduce((n, r, i) => n + block[i].reduce((m, x, j) => m + (j < some.length ? outside.misfit(x, r, some[j]) : x.trim() ? NOWHERE : 0), 0), 0);
    const ways = [columns, typed(from), all.slice(0, w), typed(all)].map((some) => ({ some, off: misfit(some) }));
    columns = ways.reduce((best, way) => (way.off < best.off ? way : best)).some;
  }
  const out: Pasted<R, C, E> = { cells: [], bad: 0, left: 0 };
  const isLeft = (r: R, c: C) => !!outside && t.canType(r, c) && outside.isWorkedOut(r, c);
  const over = from.slice(0, Math.max(...columns.map((c) => from.indexOf(c))) + 1);
  lines.forEach((r, i) => {
    out.left += over.filter((c) => isLeft(r, c)).length;
    columns.forEach((c, j) => {
      if (!t.canType(r, c) || isLeft(r, c)) return;
      const entry = mine ? mine[i % h][j % w] : t.read(block[i % h][j % w] ?? '', r, c);
      if (entry === undefined) out.bad++;
      else out.cells.push({ r, c, entry });
    });
  });
  return out;
}
/** For a text with no column left to go in. */
const NOWHERE = 10;

/** Fills these rows with what is in the selection. */
export function fillBlock<R, C, E>(t: Cells<R, C, E>, source: Selection, top: number, bottom: number): Filled<R, C, E>[] {
  const b = blockOf(source);
  const columns = t.columns.slice(b.left, b.right + 1);
  const like = t.rows[b.top];
  const block = linesOf(t, b.top, b.bottom, like).map((r) => columns.map((c) => t.contentOf(r, c)));
  return linesOf(t, top, bottom, like).flatMap((r, i) => columns.flatMap((c, j) => (t.canType(r, c) ? [{ r, c, entry: block[i % block.length][j] }] : [])));
}

/** What was done to some cells, for the step in Undo and for the message about it. */
export const DONE = { typing: 'Changed', filling: 'Filled', pasting: 'Pasted', clearing: 'Emptied' };
export type Did = keyof typeof DONE;

interface Editing<R, C, E> {
  cells: Cells<R, C, E>;
  copied: RefObject<Copied<E> | null>;
  /** Whether there is something in a cell that can be emptied. */
  hasSome: (r: R, c: C) => boolean;
  /** Takes the changes in one step. `left` is how many cells a paste left as they were, because they are worked out. */
  put: (cells: Filled<R, C, E>[], did: Did, left?: number) => void;
  tell: (problem: string) => void;
}

/** What a table does when something in it is copied, pasted, filled or emptied. */
export const editing = <R, C, E>({ cells, copied, hasSome, put, tell }: Editing<R, C, E>) => ({
  copy: (s: Selection) => (copied.current = copyBlock(cells, s)).text,
  onPaste: (s: Selection, text: string) => {
    const pasted = pasteBlock(cells, s, text, copied.current);
    put(pasted.cells, 'pasting', pasted.left);
    if (pasted.bad) tell(`${plural(pasted.bad, 'cell')} couldn’t be read as a number, so ${pasted.bad === 1 ? 'it' : 'they'} stayed as before.`);
  },
  onFill: (source: Selection, top: number, bottom: number) => put(fillBlock(cells, source, top, bottom), 'filling'),
  onClear: (s: Selection) => put(cellsIn(cells, s).flatMap(({ r, c }) => (cells.canType(r, c) && hasSome(r, c) ? [{ r, c, entry: null }] : [])), 'clearing'),
});
