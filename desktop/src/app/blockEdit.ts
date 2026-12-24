/** Copying, pasting and filling blocks of cells, in a table that has rows and columns of more than one kind. */
import { parseDelimited } from '../model/text';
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

/** Puts a block of text in from the selection on. What can't be typed into, such as a total, is passed over. `bad` counts what couldn't be read. */
export function pasteBlock<R, C, E>(t: Cells<R, C, E>, s: Selection, text: string, copied: Copied<E> | null): { cells: Filled<R, C, E>[]; bad: number } {
  const block = parseDelimited(text, '\t');
  const [h, w] = [block.length, Math.max(0, ...block.map((line) => line.length))];
  if (!h || !w) return { cells: [], bad: 0 };
  const b = blockOf(s);
  const like = t.rows[s.at.row];
  const mine = copied?.kind === t.kindOf(like) && copied.text === text.replace(/\r\n/g, '\n').replace(/\n$/, '') ? copied.entries : null;
  const lines = linesOf(t, b.top, t.rows.length - 1, like);
  const [tall, wide] = [linesOf(t, b.top, b.bottom, like).length, b.right - b.left + 1];
  // A block that fits in the selection a whole number of times fills it.
  const [down, across] = [tall % h ? h : Math.max(h, tall), wide % w ? w : Math.max(w, wide)];
  const cells: Filled<R, C, E>[] = [];
  let bad = 0;
  lines.slice(0, down).forEach((r, i) => t.columns.slice(b.left, b.left + across).forEach((c, j) => {
    if (!t.canType(r, c)) return;
    const entry = mine ? mine[i % h][j % w] : t.read(block[i % h][j % w] ?? '', r, c);
    if (entry === undefined) bad++;
    else cells.push({ r, c, entry });
  }));
  return { cells, bad };
}

/** Fills these rows with what is in the selection. */
export function fillBlock<R, C, E>(t: Cells<R, C, E>, source: Selection, top: number, bottom: number): Filled<R, C, E>[] {
  const b = blockOf(source);
  const columns = t.columns.slice(b.left, b.right + 1);
  const like = t.rows[b.top];
  const block = linesOf(t, b.top, b.bottom, like).map((r) => columns.map((c) => t.contentOf(r, c)));
  return linesOf(t, top, bottom, like).flatMap((r, i) => columns.flatMap((c, j) => (t.canType(r, c) ? [{ r, c, entry: block[i % block.length][j] }] : [])));
}
