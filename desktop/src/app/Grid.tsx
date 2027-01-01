/**
 * A table that is used like a sheet: click a cell and type, move with the arrow keys, select a block, copy, paste and
 * fill down, and drag a heading to another place. It draws only the rows in view, and knows nothing about what is in
 * them.
 */
import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { EntryBox, type EntryBoxHandle } from './EntryBox';
import { fillDown, onTableKey } from './tableKeys';
import { widthOfText } from './tableView';

const ROW = 24;
/** The columns that stay in view take no more of the table than this. */
const MOST = 0.6;

export interface Cell {
  row: number;
  col: number;
}

/** From the cell that was clicked first to the one opposite it. */
export interface Selection {
  at: Cell;
  to: Cell;
}

/** The same as a block, with its corners in order. */
export const blockOf = ({ at, to }: Selection) => ({ top: Math.min(at.row, to.row), bottom: Math.max(at.row, to.row), left: Math.min(at.col, to.col), right: Math.max(at.col, to.col) });

export interface GridColumn {
  key: string;
  width: number;
  className: string;
  head: ReactNode;
  title?: string;
  /** It has words in it, which start at the left. */
  words?: boolean;
}

/** A name over the columns that are about the same thing. */
export interface GridGroup {
  key: string;
  /** How many columns it goes over. */
  columns: number;
  className: string;
  head: ReactNode;
  title?: string;
}

export interface GridBand {
  key: string;
  /** How many columns it goes over. */
  columns: number;
  className: string;
  head: ReactNode;
}

export interface GridRow {
  key: string;
  className: string;
  head: ReactNode;
  title?: string;
  /** Only its heading, over the whole width. It has no cells to choose. */
  line?: boolean;
}

export interface GridText {
  text: string;
  className?: string;
  title?: string;
}

type TextOf = (row: number, col: number) => GridText;

/** A heading that is being dragged, or the place it is dropped at: a band, or a column. */
export interface Heading {
  band?: string;
  col: number;
}

export interface DropPlace {
  /** The line is drawn in front of this column. */
  line: number;
  /** What letting go here does, in a few words. */
  label: string;
  drop: () => void;
}

export interface GridHandle {
  focus(): void;
  /** Scrolls so that this row is some way down from the top. */
  show(row: number): void;
  /** Scrolls no further than it takes to have this cell in view. */
  reveal(c: Cell): void;
}

interface Props {
  ref?: Ref<GridHandle>;
  label: string;
  /** 1 is the usual size of the text and the cells. */
  size: number;
  headWidth: number;
  bands: GridBand[];
  /** When there is more than one column about the same thing, all of the columns are in one of these. */
  groups?: GridGroup[];
  columns: GridColumn[];
  /** How many of the first columns stay in view beside the headings of the rows. */
  fixed?: number;
  rows: GridRow[];
  /** What comes behind the last row. */
  after?: ReactNode;
  /** Rows that stay in view at the bottom. */
  foot: GridRow[];
  /** Whether those can be chosen and typed into as well. They count on from the last row. */
  openFoot?: boolean;
  cell: TextOf;
  footCell: TextOf;
  selection: Selection;
  onSelect: (s: Selection) => void;
  /**
   * What the box starts with when the cell is edited. Null when it can't be, and then it is opened instead. `typing`
   * is set when a key was pressed, and not Enter or the mouse.
   */
  entry: (c: Cell, typing: boolean) => string | null;
  /** Something was typed into the cell. Says why when it can't be that. */
  onType: (c: Cell, text: string) => string | null;
  /** What `to` is called in a formula that is typed into `from`, so that a click on it can put that in. Null when it can't. */
  refer?: (from: Cell, to: Cell) => string | null;
  /** A cell is pressed while nothing is typed in the table itself. True when a box somewhere else took it. */
  onPoint?: (c: Cell) => boolean;
  onClear: (s: Selection) => void;
  copy: (s: Selection) => string;
  onPaste: (s: Selection, text: string) => void;
  /** Fills these rows with what is in the selection. */
  onFill: (from: Selection, top: number, bottom: number) => void;
  /** Enter, or a double click, on a cell that isn't edited that way. */
  onOpen: (c: Cell) => void;
  /** Whether a heading can be dragged, and what dropping it does. `right` is set over the right half of a column. */
  canDrag: (from: Heading) => boolean;
  dropPlace: (from: Heading, col: number, right: boolean) => DropPlace | null;
  /** A right click or double click on a heading. */
  onHeading: (h: Heading) => void;
  /** A right click on a cell, or the menu key while it is chosen: what can be done with it, at this place in the window. */
  onMenu?: (c: Cell, x: number, y: number) => void;
}

interface RowProps {
  id: string;
  index: number;
  row: GridRow;
  columns: GridColumn[];
  /** How many of them stay in view, and where each column starts. */
  fixed: number;
  lefts: number[];
  cell: TextOf;
  style?: CSSProperties;
}

/** The class of a column that stays in view. The last one has an edge. */
const staysAt = (col: number, fixed: number) => (col < fixed ? (col === fixed - 1 ? 'stays edge' : 'stays') : '');

const Row = memo(function Row({ id, index, row, columns, fixed, lefts, cell, style }: RowProps) {
  if (row.line) {
    return (
      <div role="row" className={`sheet-row ${row.className}`} style={style}>
        <div role="rowheader" className="line-head">
          <span>{row.head}</span>
        </div>
      </div>
    );
  }
  return (
    <div role="row" className={`sheet-row ${row.className}`} style={style}>
      <div role="rowheader" className="row-head" title={row.title} data-row={index}>
        {row.head}
      </div>
      {columns.map((c, i) => {
        const t = cell(index, i);
        return (
          <div role="gridcell" key={c.key} id={`${id}-${index}-${i}`} className={[c.className, t.className, staysAt(i, fixed)].filter(Boolean).join(' ')} title={t.title} style={i < fixed ? { left: lefts[i] } : undefined}>
            {t.text}
          </div>
        );
      })}
    </div>
  );
});

/** Why a cell can't be what was typed, and on which side of the cell there is room to say so. */
interface Problem {
  why: string;
  above: boolean;
  before: boolean;
}

/** The text in the cell that is being edited. */
interface Edit {
  cell: Cell;
  text: string;
  /** It was started by typing: then the arrow keys move on. */
  quick: boolean;
  /** How much of the table is in view before the cell, and from its left side on. The box grows no further. */
  room: { before: number; after: number };
  problem?: Problem;
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

export function Grid({ ref, label, size, headWidth, bands, groups, columns, fixed: wanted = 0, rows, after, foot, openFoot, cell, footCell, selection, onSelect, entry, onType, refer, onPoint, onClear, copy, onPaste, onFill, onOpen, canDrag, dropPlace, onHeading, onMenu }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ first: 0, count: 40, width: 0 });
  const editor = useRef<EntryBoxHandle>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [fill, setFill] = useState<{ top: number; bottom: number } | null>(null);
  const drag = useRef<'select' | 'rows' | 'fill' | null>(null);
  const id = label.toLowerCase();
  const high = Math.round(ROW * size);

  const lefts = useMemo(() => columns.reduce<number[]>((all, c) => [...all, all[all.length - 1] + c.width], [headWidth]), [columns, headWidth]);
  const template = useMemo(() => [headWidth, ...columns.map((c) => c.width)].map((w) => `${w}px`).join(' '), [columns, headWidth]);
  // In a small window nothing would be left to scroll.
  const fixed = (lefts[wanted] ?? Infinity) <= view.width * MOST ? wanted : 0;
  /** Where the columns that scroll come into view. */
  const edge = lefts[fixed];
  const last = { row: rows.length - 1, col: columns.length - 1 };
  /** The last row that can be chosen. */
  const end = last.row + (openFoot ? foot.length : 0);
  const block = blockOf(selection);
  const { at } = selection;
  /** The rows at the bottom are a part of their own, so a selection is all in them or not at all. */
  const inFoot = at.row > last.row;

  const look = () => {
    const el = box.current;
    if (!el) return;
    // In steps of a few rows, so that most scrolling draws nothing new.
    const first = Math.max(0, Math.floor(el.scrollTop / high / 8) * 8 - 8);
    const count = Math.ceil(el.clientHeight / high) + 24;
    const width = el.clientWidth;
    setView((v) => (v.first === first && v.count === count && v.width === width ? v : { first, count, width }));
  };
  useLayoutEffect(() => {
    look();
    const watch = new ResizeObserver(look);
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [high, rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const room = () => ({ height: box.current!.clientHeight - head.current!.offsetHeight - foot.length * high, width: box.current!.clientWidth - edge });
  /** Keeps the cell in view that was moved to. */
  const reveal = (c: Cell) => {
    const el = box.current!;
    const { height, width } = room();
    const top = c.row * high;
    if (c.row <= last.row) {
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + high > el.scrollTop + height) el.scrollTop = top + high - height;
    }
    if (c.col < fixed) return;
    const left = lefts[c.col] - edge;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (left + columns[c.col].width > el.scrollLeft + width) el.scrollLeft = left + columns[c.col].width - width;
  };

  useImperativeHandle(ref, () => ({
    focus: () => {
      const take = () => box.current?.focus({ preventScroll: true });
      take();
      // While a window is still there, nothing behind it can have the focus.
      if (document.activeElement !== box.current) setTimeout(take);
    },
    show: (row) => {
      box.current!.scrollTop = Math.max(0, row * high - room().height * 0.4);
      look();
    },
    reveal,
  }));

  /** This row, or the one behind it when it is only a line. Going up, that is the one above it. */
  const rowAt = (row: number, from: number) => (rows[row]?.line ? row + (row < from ? -1 : 1) : row);
  const select = (to: Cell, extend = false) => {
    const next = { row: rowAt(to.row, extend ? selection.to.row : at.row), col: clamp(to.col, last.col) };
    onSelect(extend ? { at, to: next } : { at: next, to: next });
    reveal(next);
  };
  /** Moves on from a cell, or makes the selection reach that far. Only a single step goes into the rows at the bottom, or out of them. */
  const move = (from: Cell, down: number, across: number, extend = false) => {
    const row = from.row + down;
    const [first, final] = inFoot ? [last.row + 1, end] : [0, last.row];
    const steps = Math.abs(down) === 1 && !extend && row >= 0 && row <= end;
    select({ row: steps ? row : Math.max(first, Math.min(final, row)), col: from.col + across }, extend);
  };

  const start = (c: Cell, typed?: string) => {
    const had = entry(c, typed !== undefined);
    if (had === null) {
      if (typed === undefined) onOpen(c);
      return;
    }
    const before = c.col < fixed ? lefts[c.col] - headWidth : clamp(lefts[c.col] - edge - box.current!.scrollLeft, room().width);
    const after = c.col < fixed ? box.current!.clientWidth - lefts[c.col] : room().width - before;
    setEdit({ cell: c, text: typed ?? had, quick: typed !== undefined, room: { before, after } });
  };
  /** Takes what was typed, and moves on when it can be that. */
  const finish = (down: number, across: number) => {
    if (!edit) return;
    const why = onType(edit.cell, edit.text);
    if (why !== null) {
      const isLow = inFoot || (edit.cell.row + 1) * high - box.current!.scrollTop > room().height * 0.7;
      // It stands on the side of the cell where there is room for it.
      return setEdit({ ...edit, problem: { why, above: isLow, before: edit.room.before > edit.room.after } });
    }
    setEdit(null);
    if (down || across) move(edit.cell, down, across);
    box.current?.focus({ preventScroll: true });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.target !== box.current) return;
    onTableKey(e, {
      selection, move, start, onSelect, onClear,
      last,
      page: Math.max(1, Math.floor(room().height / high) - 1),
      onFill: (across) => {
        const fill = across || inFoot ? null : fillDown(selection);
        if (fill) onFill(fill.from, fill.top, fill.bottom);
      },
    });
  };

  /** The column under the pointer, and whether that is over its right half. */
  const columnUnder = (clientX: number) => {
    const inBox = clientX - box.current!.getBoundingClientRect().left - box.current!.clientLeft;
    // The ones that stay in view are where they are without scrolling.
    const x = fixed && inBox < edge ? inBox : clientX - body.current!.getBoundingClientRect().left;
    const col = clamp(x >= lefts[lefts.length - 1] ? last.col : lefts.findIndex((l) => l > x) - 1, last.col);
    return { col, right: x > lefts[col] + columns[col].width / 2 };
  };
  /** The cell under the pointer, in the part of the table that it was pressed in. */
  const cellUnder = (e: MouseEvent, isLow: boolean): Cell => {
    const row = Math.floor((e.clientY - (isLow ? bottom : body).current!.getBoundingClientRect().top) / high);
    return { row: isLow ? rows.length + clamp(row, foot.length - 1) : clamp(row, last.row), col: columnUnder(e.clientX).col };
  };
  /** Set when what was pressed last put its name into a formula. The box that it is typed in keeps the focus then. */
  const pointed = useRef(false);
  const point = (c: Cell) => {
    const name = edit && refer?.(edit.cell, c);
    pointed.current = edit ? !!name && editor.current!.take(name) : !!onPoint?.(c);
    return pointed.current;
  };
  const keepFocus = (e: MouseEvent) => pointed.current && e.preventDefault();
  const onDown = (e: PointerEvent) => {
    pointed.current = false;
    if (e.button || (e.target as HTMLElement).closest('input, button, .line-head')) return;
    const isLow = e.currentTarget === bottom.current;
    const c = cellUnder(e, isLow);
    const line = (e.target as HTMLElement).closest('.row-head');
    if (!line && !(e.target as HTMLElement).closest('.fill') && point(c)) return;
    if (edit) finish(0, 0);
    drag.current = (e.target as HTMLElement).closest('.fill') ? 'fill' : line ? 'rows' : 'select';
    if (drag.current === 'rows') onSelect({ at: { row: c.row, col: 0 }, to: { row: c.row, col: last.col } });
    else if (drag.current === 'select') select(c, e.shiftKey && isLow === inFoot);
    e.currentTarget.setPointerCapture(e.pointerId);
    box.current!.focus({ preventScroll: true });
    e.preventDefault();
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.current) return;
    const c = cellUnder(e, inFoot);
    if (drag.current === 'fill') {
      setFill(c.row > block.bottom ? { top: block.bottom + 1, bottom: c.row } : c.row < block.top ? { top: c.row, bottom: block.top - 1 } : null);
      reveal({ row: c.row, col: at.col });
    } else if (drag.current === 'rows') onSelect({ at, to: { row: rowAt(c.row, selection.to.row), col: last.col } });
    else if (c.row !== selection.to.row || c.col !== selection.to.col) select(c, true);
  };
  const onDouble = (e: MouseEvent) => !pointed.current && !(e.target as HTMLElement).closest('.row-head, .line-head, input') && start(at);
  const onRight = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    // The menu key lands on the table itself.
    const isKey = target === box.current;
    if (!onMenu || (!isKey && (!body.current!.contains(target) || target.closest('input, button, .line-head, .row-head')))) return;
    e.preventDefault();
    if (isKey && inFoot) return;
    const c = isKey ? at : cellUnder(e, false);
    if (!isKey) select(c);
    const r = isKey && document.getElementById(`${id}-${c.row}-${c.col}`)?.getBoundingClientRect();
    onMenu(c, r ? r.left : e.clientX, r ? r.bottom : e.clientY);
  };
  const onUp = () => {
    if (drag.current === 'fill' && fill) onFill(selection, fill.top, fill.bottom);
    drag.current = null;
    setFill(null);
  };
  const pressing = { onPointerDown: onDown, onMouseDown: keepFocus, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp, onDoubleClick: onDouble };

  // ---- dragging a heading ----
  const [held, setHeld] = useState<{ from: Heading; x: number; y: number; place: DropPlace | null; left: number } | null>(null);
  /** Where a heading was pressed. It is only dragged once the pointer has moved a little. */
  const press = useRef<{ from: Heading; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const headingOf = (target: EventTarget): Heading | null => {
    const el = (target as HTMLElement).closest<HTMLElement>('[data-col], [data-band]');
    if (!el) return null;
    return el.dataset.band === undefined ? { col: Number(el.dataset.col) } : { band: el.dataset.band, col: Number(el.dataset.first) };
  };
  const onHeadDown = (e: PointerEvent) => {
    dragged.current = pointed.current = false;
    const from = e.button ? null : headingOf(e.target);
    // While a formula is typed, a heading stands for its column.
    if (from && from.band === undefined && !(e.target as HTMLElement).closest('button') && point({ row: (edit?.cell ?? at).row, col: from.col })) return;
    // The small buttons in a heading are for clicking only. A band is one big button.
    if (from && canDrag(from) && (from.band !== undefined || !(e.target as HTMLElement).closest('button'))) press.current = { from, x: e.clientX, y: e.clientY };
  };
  const onHeadMove = (e: PointerEvent) => {
    const p = press.current;
    if (!p || (!held && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6)) return;
    if (!held) head.current!.setPointerCapture(e.pointerId);
    dragged.current = true;
    const under = columnUnder(e.clientX);
    const place = dropPlace(p.from, under.col, under.right);
    const left = place ? lefts[place.line] + (under.col < fixed ? box.current!.scrollLeft : 0) : 0;
    setHeld({ from: p.from, x: e.clientX, y: e.clientY, place, left });
  };
  const onHeadUp = (e: PointerEvent) => {
    if (held && e.type === 'pointerup') held.place?.drop();
    press.current = null;
    setHeld(null);
  };
  // Near an edge the table scrolls along, for as long as the heading is held there.
  useEffect(() => {
    if (!held) return;
    const r = box.current!.getBoundingClientRect();
    const isOverFixed = fixed > 0 && held.x < r.left + edge;
    const step = held.x > r.right - 50 ? 14 : !isOverFixed && held.x < r.left + edge + 30 ? -14 : 0;
    if (!step) return;
    const t = setInterval(() => (box.current!.scrollLeft += step), 16);
    return () => clearInterval(t);
  }, [held, fixed, edge]);
  useEffect(() => {
    if (!held) return;
    const stop = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      press.current = null;
      setHeld(null);
    };
    window.addEventListener('keydown', stop);
    return () => window.removeEventListener('keydown', stop);
  }, [held]);

  const clip = (e: ClipboardEvent, then?: () => void) => {
    if (e.target !== box.current) return;
    e.clipboardData.setData('text/plain', copy(selection));
    e.preventDefault();
    then?.();
  };

  const place = (top: number, bottom: number, left: number, right: number): CSSProperties => ({ top: (top - (inFoot ? rows.length : 0)) * high, height: (bottom - top + 1) * high, left: lefts[left], width: lefts[right + 1] - lefts[left] });
  // The table can have shrunk under a selection that is about to be moved.
  const shown = block.bottom <= end && block.right <= last.col;
  const typed = edit && edit.cell.row <= end && edit.cell.col <= last.col ? edit : null;
  useEffect(() => {
    if (edit && !typed) setEdit(null);
  }, [edit, typed]);

  /** The box to type in is as wide as its text. Near the right edge it grows to the left. */
  const boxFor = ({ cell: { row, col }, text, room: { before, after } }: Edit): CSSProperties => {
    const width = Math.min(before + after, Math.max(columns[col].width, widthOfText(text, false) * size + 20));
    return { ...place(row, row, col, col), left: lefts[col] - Math.max(0, width - after), width, textAlign: columns[col].words || text.startsWith('=') ? 'left' : 'right' };
  };

  /** Around the chosen cells, and the box to type in: for the columns from `from` to `to`. */
  const marksIn = (from: number, to: number) => {
    const typing = typed && typed.cell.col >= from && typed.cell.col <= to ? typed : null;
    const [left, right] = [Math.max(block.left, from), Math.min(block.right, to)];
    /** A block that is partly in the columns that stay in view has no line where they end. */
    const around = (top: number, bottom: number): CSSProperties => ({ ...place(top, bottom, left, right), ...(left > block.left ? { borderLeftWidth: 0 } : {}), ...(right < block.right ? { borderRightWidth: 0 } : {}) });
    return (
      <>
        {shown && left <= right && (
          <>
            {(block.top !== block.bottom || block.left !== block.right) && <div className="picked" style={around(block.top, block.bottom)} />}
            {at.col >= from && at.col <= to && <div className="active" style={place(at.row, at.row, at.col, at.col)} />}
            {fill && <div className="filling" style={around(fill.top, fill.bottom)} />}
            {!edit && !inFoot && right === block.right && <div className="fill" title="Drag down to fill the months below" style={{ top: (block.bottom + 1) * high - 4, left: lefts[block.right + 1] - 4 }} />}
          </>
        )}
        {typing && (
          <EntryBox
            ref={editor}
            autoFocus
            className={typing.problem ? 'editor bad' : 'editor'}
            aria-label="Type into the cell"
            aria-invalid={!!typing.problem}
            style={boxFor(typing)}
            text={typing.text}
            onText={(text) => setEdit({ ...typing, text, problem: undefined })}
            onFocus={(e) => !typing.quick && e.target.select()}
            onBlur={() => !typing.problem && finish(0, 0)}
            onKeyDown={(e) => {
              const moves: Record<string, [number, number]> = { Enter: [e.shiftKey ? -1 : 1, 0], Tab: [0, e.shiftKey ? -1 : 1], ...(typing.quick ? { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } : {}) };
              if (e.key === 'Escape') {
                setEdit(null);
                box.current!.focus({ preventScroll: true });
              } else if (moves[e.key]) finish(...moves[e.key]);
              else return;
              e.preventDefault();
            }}
          />
        )}
        {typing?.problem && (
          <div role="alert" className={['problem', typing.problem.above && 'above', typing.problem.before && 'before'].filter(Boolean).join(' ')} style={place(typing.cell.row, typing.cell.row, typing.cell.col, typing.cell.col)}>
            <span>{typing.problem.why}</span>
          </div>
        )}
      </>
    );
  };
  const marks = marksIn(fixed, last.col);
  const fixedMarks = fixed > 0 && <div className="stays-marks">{marksIn(0, fixed - 1)}</div>;

  const line = held?.place && <div className="drop-line" style={{ left: held.left }} />;
  let first = 0;
  let group = 0;
  return (
    <div
      ref={box}
      className={held ? 'sheet dragging' : 'sheet'}
      role="grid"
      aria-label={label}
      aria-rowcount={end + 1}
      aria-colcount={columns.length}
      aria-activedescendant={inFoot ? `${id}-foot-${at.row - rows.length}-${at.col}` : `${id}-${at.row}-${at.col}`}
      tabIndex={0}
      style={{ '--columns': template, '--size': size, '--row': `${high}px`, '--edge': `${edge}px` } as CSSProperties}
      onScroll={look}
      onContextMenu={onRight}
      onKeyDown={onKey}
      onCopy={(e) => clip(e)}
      onCut={(e) => clip(e, () => onClear(selection))}
      onPaste={(e) => {
        if (e.target !== box.current) return;
        onPaste(selection, e.clipboardData.getData('text/plain'));
        e.preventDefault();
      }}
    >
      <div
        className="sheet-head"
        ref={head}
        onPointerDown={onHeadDown}
        onMouseDown={keepFocus}
        onPointerMove={onHeadMove}
        onPointerUp={onHeadUp}
        onPointerCancel={onHeadUp}
        // Letting go of a heading isn't a click on it.
        onClickCapture={(e) => {
          if (dragged.current) e.stopPropagation();
          dragged.current = false;
        }}
        onContextMenu={(e) => {
          const h = headingOf(e.target);
          if (!h) return;
          e.preventDefault();
          onHeading(h);
        }}
        onDoubleClick={(e) => {
          const h = headingOf(e.target);
          if (h && !(e.target as HTMLElement).closest('button')) onHeading(h);
        }}
      >
        <div className="sheet-row bands">
          <div className="corner" />
          {bands.map((b) => {
            const at = first;
            first += b.columns;
            return (
              <div key={b.key} className={at < fixed ? `${b.className} stays edge` : b.className} data-band={b.key} data-first={at} style={{ gridColumn: `span ${b.columns}`, ...(at < fixed ? { left: lefts[at] } : {}) }}>
                <div>{b.head}</div>
              </div>
            );
          })}
        </div>
        {groups && (
          <div role="row" className="sheet-row names groups">
            <div className="corner" />
            {groups.map((g) => {
              const at = group;
              group += g.columns;
              return (
                <div role="columnheader" key={g.key} data-col={at} aria-colspan={g.columns} className={[g.className, at < fixed ? (at + g.columns === fixed ? 'stays edge' : 'stays') : ''].filter(Boolean).join(' ')} title={g.title} style={{ gridColumn: `span ${g.columns}`, ...(at < fixed ? { left: lefts[at] } : {}) }} onClick={() => !pointed.current && onSelect({ at: { row: selection.at.row, col: at }, to: { row: selection.at.row, col: at + g.columns - 1 } })}>
                  {g.head}
                </div>
              );
            })}
          </div>
        )}
        <div role="row" className={groups ? 'sheet-row names figures' : 'sheet-row names'}>
          <div className="corner" />
          {columns.map((c, i) => (
            <div role="columnheader" key={c.key} data-col={i} className={[c.className, staysAt(i, fixed)].filter(Boolean).join(' ')} title={c.title} style={i < fixed ? { left: lefts[i] } : undefined} onClick={() => !pointed.current && onSelect({ at: { row: at.row, col: i }, to: { row: at.row, col: i } })}>
              {c.head}
            </div>
          ))}
        </div>
        {line}
      </div>
      <div
        className="sheet-body"
        ref={body}
        style={{ height: rows.length * high, width: lefts[lefts.length - 1] }}
        {...pressing}
      >
        {!inFoot && fixedMarks}
        {rows.slice(view.first, view.first + view.count).map((r, i) => (
          <Row key={r.key} id={id} index={view.first + i} row={r} columns={columns} fixed={fixed} lefts={lefts} cell={cell} style={{ top: (view.first + i) * high }} />
        ))}
        {!inFoot && marks}
        {line}
      </div>
      {after && (
        <div className="sheet-after">
          <div>{after}</div>
        </div>
      )}
      <div className="sheet-foot" ref={bottom} {...(openFoot ? pressing : {})}>
        {inFoot && fixedMarks}
        {foot.map((r, i) => (
          <Row key={r.key} id={`${id}-foot`} index={i} row={r} columns={columns} fixed={fixed} lefts={lefts} cell={footCell} />
        ))}
        {inFoot && marks}
      </div>
      {held && (
        <div className={held.place ? 'held' : 'held not-here'} style={{ left: held.x + 14, top: held.y + 16 }}>
          {held.place?.label ?? 'It can’t go here'}
        </div>
      )}
    </div>
  );
}
