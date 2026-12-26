/** What the keys do in a table that is used like a sheet. */
import type { KeyboardEvent } from 'react';
import { blockOf, type Cell, type Selection } from './Grid';

interface Table {
  selection: Selection;
  /** The last row and column. */
  last: Cell;
  /** How many rows are in view. */
  page: number;
  /** Moves on from a cell, or makes the selection reach that far. */
  move: (from: Cell, down: number, across: number, extend: boolean) => void;
  /** Starts to edit a cell, with what was typed when that is how it started. */
  start: (c: Cell, typed?: string) => void;
  onSelect: (s: Selection) => void;
  onClear: (s: Selection) => void;
  /** Ctrl with D, or with R where that fills to the right. */
  onFill: (across: boolean) => void;
  /** Ctrl with + puts rows or columns in, and with − takes them out. Only where those are your own. */
  onLines?: (isOut: boolean) => void;
  /** What cells look like: Ctrl with B, I or \, and Ctrl and Alt with V for the look of what was copied. Only in a table where that is up to you. */
  onLook?: (what: LookKey) => void;
}

export type LookKey = 'bold' | 'italic' | 'plain' | 'like';
const LOOK_KEYS: Record<string, LookKey> = { b: 'bold', i: 'italic', '\\': 'plain' };

/** Does what a key is for. The browser does the rest with the keys that aren't for the table. */
export function onTableKey(e: KeyboardEvent, { selection, last, page, move, start, onSelect, onClear, onFill, onLines, onLook }: Table) {
  const { at, to } = selection;
  const ctrl = e.ctrlKey || e.metaKey;
  const go = (down: number, across: number) => move(e.shiftKey ? to : at, down, across, e.shiftKey);
  const far = last.row + last.col + 2;
  const look = !ctrl || !onLook || e.shiftKey ? undefined : e.altKey ? (e.key.toLowerCase() === 'v' ? 'like' : undefined) : LOOK_KEYS[e.key.toLowerCase()];
  const keys: Record<string, () => void> = {
    ArrowUp: () => go(ctrl ? -far : -1, 0),
    ArrowDown: () => go(ctrl ? far : 1, 0),
    ArrowLeft: () => go(0, ctrl ? -far : -1),
    ArrowRight: () => go(0, ctrl ? far : 1),
    PageUp: () => go(-page, 0),
    PageDown: () => go(page, 0),
    Home: () => go(ctrl ? -far : 0, -far),
    End: () => go(ctrl ? far : 0, far),
    Tab: () => move(at, 0, e.shiftKey ? -1 : 1, false),
    Enter: () => (e.shiftKey ? move(at, -1, 0, false) : start(at)),
    F2: () => start(at),
    Delete: () => onClear(selection),
    Backspace: () => onClear(selection),
    Escape: () => onSelect({ at, to: at }),
  };
  // At the edge, Tab leaves the table as it does anywhere else.
  if (e.key === 'Tab' && (e.shiftKey ? at.col === 0 : at.col === last.col)) return;
  if (keys[e.key]) keys[e.key]();
  else if (look) onLook!(look);
  else if (ctrl && /^[dr]$/i.test(e.key) && !e.shiftKey) onFill(e.key.toLowerCase() === 'r');
  else if (ctrl && onLines && /^[+=\-_]$/.test(e.key)) onLines(/[-_]/.test(e.key));
  else if (e.key.length === 1 && !ctrl && !e.altKey) start(at, e.key);
  else return;
  e.preventDefault();
}

/** The rows that Ctrl+D fills, and from which one: one row is filled from the one above it, and more rows from the first of them. */
export function fillDown(selection: Selection): { from: Selection; top: number; bottom: number } | null {
  const b = blockOf(selection);
  const from = b.bottom > b.top ? b.top : b.top - 1;
  return from < 0 ? null : { from: { at: { row: from, col: b.left }, to: { row: from, col: b.right } }, top: from + 1, bottom: b.bottom };
}
