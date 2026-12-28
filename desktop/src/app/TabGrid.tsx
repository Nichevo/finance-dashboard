/**
 * A tab of the workbook the way that a sheet shows it: letters above the columns, numbers beside the rows, the sheet's
 * own colours and widths, and the rows and columns that stay in view. A list by itself and a plan by age have their headings there instead of
 * the letters. It draws only the rows in view.
 */
import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { colLetters } from '../model/xlsx';
import { EntryBox, type EntryBoxHandle } from './EntryBox';
import { plural } from './format';
import { blockOf, type Cell, type Selection } from './Grid';
import type { Lines } from './LineMenu';
import { fillDown, onTableKey, type LookKey } from './tableKeys';
import { widthIn } from './tableView';

const [ROW, HEAD] = [22, 46];
/** How high a line of a heading is, how many there can be, and what is around them. */
const [NAME_LINE, NAME_LINES, NAME_EDGE] = [15, 3, 8];
/** What the mark for hidden columns takes of a heading. */
const GAP = 26;
/** The font that sheets have. Others are wider, and then a number doesn't fit in its column any more. */
const FONT = "Arial, 'Liberation Sans', sans-serif";
export const widthInTab = (text: string, bold = false) => widthIn(FONT, bold ? 700 : 400, text);
/** The least that a column can be made. */
const NARROWEST = 20;
/** The most of the window that rows and columns which stay in view can take, so that there is room for the others. */
const MOST = 0.6;

export interface TabCellView {
  text: string;
  style?: CSSProperties;
  className?: string;
  title?: string;
  /** How wide the text can be, over the empty cells beside it. Only when it needs more than its own cell. */
  over?: number;
}

/** What a column is called, with the colours that its heading has in the sheet. */
export interface ColumnName {
  text: string;
  style?: CSSProperties;
  /** Google has another name there, or none. */
  isChanged: boolean;
  /** What it has in common with the columns behind it, over all of those together. */
  group?: { text: string; width: number };
}

/** What is out of sight right before a row or a column. */
export interface Gap {
  n: number;
  title: string;
}

export interface TabGridHandle {
  focus(): void;
  /** Lets someone type what this column is called. */
  name(column: number): void;
  /** Scrolls no further than it takes to have this cell in view, or only its row or its column. */
  reveal(c: Cell, only?: Lines): void;
  /** Scrolls to what is selected. A whole column is in view however far down one is, so only its place from the side counts, and the other way round for a row. */
  follow(): void;
  /** Puts this name into the formula that is being typed in the table. False when none is. */
  take(name: string): boolean;
  /** Whether there is room to keep this many rows and columns in view, as the window is now. */
  holds(stays: Cell): boolean;
}

/** Rows and columns are counted by what is shown, from 0. `rows` and `columns` have their numbers in the sheet. */
interface Props {
  ref?: Ref<TabGridHandle>;
  label: string;
  size: number;
  rows: number[];
  columns: { col: number; width: number }[];
  /** The rows and columns that Google doesn't have yet, by their numbers in the sheet. */
  isNew: { rows: Set<number>; columns: Set<number> };
  frozen: Cell;
  /** By the first row or column behind them. */
  gaps: Record<Lines, ReadonlyMap<number, Gap>>;
  /** Shows what is out of sight there. */
  onGap: (what: Lines, before: number) => void;
  /** What the columns are called, for a list by itself or a plan by age. Without it, they have their letters. */
  names?: ColumnName[];
  /** Gives a column another name. */
  onName?: (column: number, name: string) => void;
  /** The list that is sorted or that shows only some of its rows: which rows of the sheet it has, and what each column does to it. */
  listed: { first: number; last: number; by: ReadonlyMap<number, Listing> } | null;
  /** Opens what sorts and filters by this column, at this place in the window. */
  onList: (column: number, x: number, y: number) => void;
  cell: (row: number, col: number) => TabCellView;
  selection: Selection;
  onSelect: (s: Selection) => void;
  /** What the box starts with when the cell is edited. */
  entry: (c: Cell) => string;
  /** Says why when the cell can't be that. */
  onType: (c: Cell, text: string) => string | null;
  /** What these cells are called in a formula. */
  refer: (s: Selection) => string;
  /** Cells are pointed at while nothing is typed in the table itself. True when a box somewhere else took them. */
  onPoint: (s: Selection) => boolean;
  onClear: (s: Selection) => void;
  copy: (s: Selection, isCut: boolean) => string;
  onPaste: (s: Selection, text: string) => void;
  /** Fills these cells with what is in the selection. */
  onFill: (from: Selection, to: Selection) => void;
  /** Ctrl with + or −, for the rows that are selected, or for the columns when all of them is. */
  onLines: (what: Lines, isOut: boolean) => void;
  onLook: (what: LookKey) => void;
  /** The right mouse button, or the key for it, and what that is about. It is selected by then. */
  onMenu: (x: number, y: number, what: Lines[]) => void;
  /** Makes these columns so wide, or as wide as what is in them. Missing when they can't be now. */
  onWidth?: (columns: number[], width: number | null) => void;
}

/** What a column does to the list that it is in. */
export interface Listing {
  /** The rows are sorted by it. */
  sort?: 'up' | 'down';
  /** Only rows with something in it are shown. */
  isPart?: boolean;
}

interface Edit {
  cell: Cell;
  text: string;
  /** It was started by typing: then the arrow keys move on. */
  quick: boolean;
  /** How far the table was scrolled to the side then. */
  left: number;
  why?: string;
}

interface LineProps {
  index: number;
  number: number;
  isNew: boolean;
  isListed: boolean;
  gap?: Gap;
  columns: Props['columns'];
  lefts: number[];
  frozen: number;
  cell: Props['cell'];
  /** The part of the selection in this row, and of what is about to be filled. */
  from?: number;
  to?: number;
  at?: number;
  corner?: number;
  fillFrom?: number;
  fillTo?: number;
  /** Where it goes. The rows that stay in view go under each other by themselves. */
  top?: number;
  /** The box to type in, in the cell with this number. */
  editor?: ReactNode;
  editing?: number;
}

const Line = memo(function Line({ index, number, isNew, isListed, gap, columns, lefts, frozen, cell, from = -1, to = -2, at, corner, fillFrom = -1, fillTo = -2, top, editor, editing }: LineProps) {
  return (
    <div role="row" aria-rowindex={index + 1} className="tab-row" style={top === undefined ? undefined : { top }}>
      <div role="rowheader" data-row={index} className={['tab-number', from >= 0 && 'on', isNew && 'new', isListed && 'listed', gap && 'past'].filter(Boolean).join(' ')} title={isNew ? 'Google doesn’t have this row yet' : undefined}>
        {gap && <GapButton its={gap} what="rows" at={index} />}
        {number}
      </div>
      {columns.map(({ col }, i) => {
        const c = cell(index, i);
        const classes = ['tab-cell', c.className, i < frozen && 'stays', i === frozen - 1 && 'edge', i >= from && i <= to && 'picked', i === at && 'active', i >= fillFrom && i <= fillTo && 'filling', c.over && 'long'];
        return (
          <div role="gridcell" key={col} id={`tab-${index}-${i}`} data-row={index} data-col={i} className={classes.filter(Boolean).join(' ')} title={c.title} style={i < frozen ? { ...c.style, left: lefts[i] } : c.style}>
            {c.over ? <span style={{ width: c.over }}>{c.text}</span> : c.text}
            {i === corner && <i className="fill" title="Drag to fill the cells below, or to the right" />}
            {i === editing && editor}
          </div>
        );
      })}
    </div>
  );
});

/** Says that there is something out of sight here, and shows it. The table itself has what a click does, so that a row doesn't have to be drawn again. */
function GapButton({ its: { n, title }, what, at }: { its: Gap; what: Lines; at: number }) {
  return (
    <button className="gap" tabIndex={-1} data-gap={what} data-at={at} aria-label={`Show ${plural(n, `hidden ${what === 'rows' ? 'row' : 'column'}`)}`} title={title} onMouseDown={(e) => e.preventDefault()}>
      +{n}
    </button>
  );
}

/** A name such as Total_Costs can go on to the next line after the _. */
const inParts = (name: string) => name.replace(/_/g, '_\u200b');

/** Over how many lines the names of the columns go. */
function linesOf(names: ColumnName[], columns: Props['columns'], gaps: ReadonlyMap<number, Gap>, size: number): number {
  const linesIn = (text: string, width: number) => {
    let [lines, line] = [1, ''];
    for (const word of inParts(text).split(/ |(?<=\u200b)/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && widthInTab(next, true) * size > width) [lines, line] = [lines + 1, word];
      else line = next;
    }
    return lines;
  };
  return Math.min(NAME_LINES, Math.max(1, ...names.map((n, i) => linesIn(n.text, columns[i].width - NAME_EDGE - (gaps.has(i) ? GAP * size : 0)))));
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

export function TabGrid({ ref, label, size, rows, columns, isNew, frozen: wanted, gaps, onGap, names, onName, listed, onList, cell, selection, onSelect, entry, onType, refer, onPoint, onClear, copy, onPaste, onFill, onLines, onLook, onMenu, onWidth }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const editor = useRef<EntryBoxHandle>(null);
  const [view, setView] = useState({ first: 0, count: 40, height: 600, width: 1000 });
  const [edit, setEdit] = useState<Edit | null>(null);
  const [fill, setFill] = useState<Selection | null>(null);
  const drag = useRef<'select' | 'rows' | 'columns' | 'fill' | 'width' | null>(null);
  /** The column that is made wider or narrower: where that began, and where its side is now, both in the table. */
  const [side, setSide] = useState<{ col: number; from: number; to: number } | null>(null);
  /** The cell that was pressed last, when its name went into a formula. The box that it is typed in keeps the focus then. */
  const pointed = useRef<Cell | null>(null);
  const isDown = useRef(false);
  /** The menu that opens once the button is let go, because that would close it again. */
  const opens = useRef<(() => void) | null>(null);
  const high = Math.round(ROW * size);
  const headHigh = useMemo(() => (names ? Math.max(high, Math.round((linesOf(names, columns, gaps.columns, size) + (names.some((n) => n.group) ? 1 : 0)) * NAME_LINE * size + NAME_EDGE)) : high), [names, columns, gaps, size, high]);
  /** The column that gets another name now. */
  const [naming, setNaming] = useState<number | null>(null);
  const headWidth = Math.round(HEAD * size);
  const lefts = useMemo(() => columns.reduce<number[]>((all, c) => [...all, all[all.length - 1] + c.width], [headWidth]), [columns, headWidth]);
  // In a small window nothing would be left to scroll.
  const fits = { row: (n: number) => n * high + headHigh <= view.height * MOST, col: (n: number) => (lefts[n] ?? Infinity) <= view.width * MOST };
  const frozen = { row: fits.row(wanted.row) ? wanted.row : 0, col: fits.col(wanted.col) ? wanted.col : 0 };
  const last = { row: rows.length - 1, col: columns.length - 1 };
  const block = blockOf(selection);
  const { at } = selection;
  const [wholeRows, wholeColumns] = [block.left === 0 && block.right === last.col, block.top === 0 && block.bottom === last.row];

  const look = () => {
    const el = box.current!;
    // In steps of a few rows, so that most scrolling draws nothing new.
    const next = { first: Math.max(0, Math.floor(el.scrollTop / high / 8) * 8 - 8), count: Math.ceil(el.clientHeight / high) + 24, height: el.clientHeight, width: el.clientWidth };
    setView((v) => (Object.keys(next).every((k) => v[k as keyof typeof v] === next[k as keyof typeof v]) ? v : next));
  };
  useLayoutEffect(() => {
    look();
    const watch = new ResizeObserver(look);
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [high, rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const reveal = (c: Cell, only?: Lines) => {
    const el = box.current!;
    const height = el.clientHeight - frozen.row * high - headHigh;
    const top = (c.row - frozen.row) * high;
    if (c.row >= frozen.row && only !== 'columns') {
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + high > el.scrollTop + height) el.scrollTop = top + high - height;
    }
    if (c.col < frozen.col || only === 'rows') return;
    const [left, right] = [lefts[c.col] - lefts[frozen.col], lefts[c.col + 1] - el.clientWidth];
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (right > el.scrollLeft) el.scrollLeft = Math.min(left, right);
  };
  const followSelection = () => {
    if (wholeRows && wholeColumns) return;
    reveal(selection.to, wholeColumns ? 'columns' : wholeRows ? 'rows' : undefined);
  };
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus({ preventScroll: true }), reveal, follow: followSelection, name: (column) => (reveal({ row: at.row, col: column }), setNaming(column)), take: (name) => !!editor.current?.take(name), holds: ({ row, col }) => fits.row(row) && fits.col(col) }));

  const select = (to: Cell, extend = false) => {
    const next = { row: clamp(to.row, last.row), col: clamp(to.col, last.col) };
    onSelect(extend ? { at, to: next } : { at: next, to: next });
    reveal(next);
  };
  const start = (c: Cell, typed?: string) => {
    reveal(c);
    setEdit({ cell: c, text: typed ?? entry(c), quick: typed !== undefined, left: box.current!.scrollLeft });
  };
  /** A long formula scrolls the table to the side while it is typed. */
  const scrollBack = () => void (box.current!.scrollLeft = edit!.left);
  /** Takes what was typed, and moves on when it can be that. */
  const finish = (down: number, across: number) => {
    if (!edit) return;
    const why = onType(edit.cell, edit.text);
    if (why !== null) return setEdit({ ...edit, why });
    setEdit(null);
    if (down || across) {
      scrollBack();
      select({ row: edit.cell.row + down, col: edit.cell.col + across });
    }
    box.current?.focus({ preventScroll: true });
  };

  /** Under the letter of its column. */
  const openList = (col: number) => {
    const { left, bottom } = box.current!.querySelector(`.tab-letter[data-col="${col}"]`)!.getBoundingClientRect();
    // It gets the focus back when that closes.
    box.current!.focus({ preventScroll: true });
    onList(col, left, bottom);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== box.current) return;
    // As in other programs with sheets.
    if (e.altKey && e.key === 'ArrowDown') return e.preventDefault(), openList(at.col);
    onTableKey(e, {
      selection, last, start, onSelect, onClear, onLook,
      onLines: (isOut) => onLines(wholeColumns && !wholeRows ? 'columns' : 'rows', isOut),
      page: Math.max(1, Math.floor((box.current!.clientHeight - headHigh) / high) - frozen.row - 1),
      move: (from, down, across, extend) => select({ row: from.row + down, col: from.col + across }, extend),
      onFill: (across) => {
        if (!across) {
          const down = fillDown(selection);
          if (down) onFill(down.from, { at: { row: down.top, col: block.left }, to: { row: down.bottom, col: block.right } });
          return;
        }
        const from = block.right > block.left ? block.left : block.left - 1;
        if (from >= 0) onFill({ at: { row: block.top, col: from }, to: { row: block.bottom, col: from } }, { at: { row: block.top, col: from + 1 }, to: { row: block.bottom, col: block.right } });
      },
    });
  };

  /** The cell under the pointer. On a letter or a number it is the first one of that column or row. */
  const under = (x: number, y: number): Cell | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-row], [data-col]');
    return el && box.current!.contains(el) ? { row: Number(el.dataset.row ?? 0), col: Number(el.dataset.col ?? 0) } : null;
  };
  /** How far to the right something is in the table, however far that is scrolled. */
  const across = (x: number) => x - box.current!.getBoundingClientRect().left + box.current!.scrollLeft;
  /** The columns that get another width with this one: all that are selected, when it is one of them. */
  const together = (col: number) => (wholeColumns && col >= block.left && col <= block.right ? columns.slice(block.left, block.right + 1) : [columns[col]]).map((c) => c.col);

  /** Puts the name of these cells in the formula that is being typed, when there is one. */
  const point = (s: Selection) => (edit ? !!editor.current?.take(refer(s)) : onPoint(s));
  useEffect(() => {
    const onRelease = () => {
      isDown.current = false;
      if (opens.current) setTimeout(opens.current);
      opens.current = null;
    };
    const ends = ['pointerup', 'pointercancel'];
    for (const end of ends) window.addEventListener(end, onRelease, true);
    return () => ends.forEach((end) => window.removeEventListener(end, onRelease, true));
  }, []);
  const onDown = (e: PointerEvent) => {
    isDown.current = true;
    pointed.current = null;
    const el = e.target as HTMLElement;
    const c = under(e.clientX, e.clientY);
    if (e.button || !c || el.closest('input, .by, .gap')) return;
    const what = el.closest('.side') ? 'width' : el.closest('.fill') ? 'fill' : el.closest('.tab-letter') ? 'columns' : el.closest('.tab-number') ? 'rows' : 'select';
    if (what === 'select' && point({ at: c, to: c })) {
      pointed.current = c;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (edit) finish(0, 0);
    drag.current = what;
    // With Shift, all rows or columns from the one that was selected up to this one.
    if (what === 'rows') onSelect({ at: { row: e.shiftKey ? at.row : c.row, col: 0 }, to: { row: c.row, col: last.col } });
    else if (what === 'columns') onSelect({ at: { row: 0, col: e.shiftKey ? at.col : c.col }, to: { row: last.row, col: c.col } });
    else if (what === 'width') setSide({ col: c.col, from: across(e.clientX), to: across(e.clientX) });
    else if (what === 'select') select(c, e.shiftKey);
    e.currentTarget.setPointerCapture(e.pointerId);
    box.current!.focus({ preventScroll: true });
    e.preventDefault();
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.current && !(pointed.current && e.buttons)) return;
    if (side) return setSide({ ...side, to: Math.max(side.from - columns[side.col].width + NARROWEST * size, across(e.clientX)) });
    const r = box.current!.getBoundingClientRect();
    // Past an edge, the table scrolls along.
    const c = under(clampIn(e.clientX, r.left + headWidth + 2, r.left + view.width - 2), clampIn(e.clientY, r.top + headHigh + 2, r.top + view.height - 2));
    if (!c) return;
    // Over more cells, it is their range that goes into the formula.
    if (pointed.current) return void point({ at: pointed.current, to: c });
    if (drag.current === 'fill') {
      const [down, across] = [Math.max(c.row - block.bottom, block.top - c.row), Math.max(c.col - block.right, block.left - c.col)];
      if (down <= 0 && across <= 0) setFill(null);
      else if (down >= across) setFill({ at: { row: c.row > block.bottom ? block.bottom + 1 : c.row, col: block.left }, to: { row: c.row > block.bottom ? c.row : block.top - 1, col: block.right } });
      else setFill({ at: { row: block.top, col: c.col > block.right ? block.right + 1 : c.col }, to: { row: block.bottom, col: c.col > block.right ? c.col : block.left - 1 } });
      reveal(c);
    } else if (drag.current === 'rows') onSelect({ at, to: { row: c.row, col: last.col } });
    else if (drag.current === 'columns') onSelect({ at, to: { row: last.row, col: c.col } });
    else if (c.row !== selection.to.row || c.col !== selection.to.col) select(c, true);
  };
  const onUp = () => {
    if (drag.current === 'fill' && fill) onFill(selection, fill);
    if (side && Math.abs(side.to - side.from) >= 1) onWidth?.(together(side.col), Math.round((columns[side.col].width + side.to - side.from) / size));
    drag.current = null;
    setFill(null);
    setSide(null);
  };

  const filling = fill && blockOf(fill);
  /** A box that says more than its cell can hold goes on over the ones beside it. */
  const typing = edit && (
    <>
      <EntryBox
        ref={editor}
        autoFocus
        className={edit.why ? 'editor bad' : 'editor'}
        aria-label="Type into the cell"
        aria-invalid={!!edit.why}
        style={{ width: Math.min(view.width - headWidth - 20, Math.max(columns[edit.cell.col].width, widthInTab(edit.text) * size + 22)) }}
        text={edit.text}
        onText={(text) => setEdit({ ...edit, text, why: undefined })}
        onFocus={(e) => !edit.quick && e.target.select()}
        onBlur={() => !edit.why && finish(0, 0)}
        onKeyDown={(e) => {
          const moves: Record<string, [number, number]> = { Enter: [e.shiftKey ? -1 : 1, 0], Tab: [0, e.shiftKey ? -1 : 1], ...(edit.quick ? { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } : {}) };
          e.stopPropagation();
          if (e.key === 'Escape') {
            scrollBack();
            setEdit(null);
            box.current!.focus({ preventScroll: true });
          } else if (moves[e.key]) finish(...moves[e.key]);
          else return;
          e.preventDefault();
        }}
      />
      {edit.why && (
        <span role="alert" className="tab-problem">
          {edit.why}
        </span>
      )}
    </>
  );
  const line = (index: number, top?: number) => {
    const isIn = index >= block.top && index <= block.bottom;
    const isFilling = filling && index >= filling.top && index <= filling.bottom;
    const isEdited = edit?.cell.row === index;
    return (
      <Line
        key={rows[index]}
        index={index}
        number={rows[index]}
        isNew={isNew.rows.has(rows[index])}
        isListed={!!listed && rows[index] >= listed.first && rows[index] <= listed.last}
        gap={gaps.rows.get(index)}
        columns={columns}
        lefts={lefts}
        frozen={frozen.col}
        cell={cell}
        top={top}
        {...(isIn ? { from: block.left, to: block.right } : {})}
        {...(isFilling ? { fillFrom: filling.left, fillTo: filling.right } : {})}
        {...(at.row === index ? { at: at.col } : {})}
        {...(index === block.bottom && !edit ? { corner: block.right } : {})}
        {...(isEdited ? { editing: edit.cell.col, editor: typing } : {})}
      />
    );
  };
  const clip = (e: ClipboardEvent, isCut: boolean) => {
    if (e.target !== box.current) return;
    e.clipboardData.setData('text/plain', copy(selection, isCut));
    e.preventDefault();
    if (isCut) onClear(selection);
  };
  /** What there is to say about the heading of a column. */
  const titleOf = (i: number) => {
    const { col } = columns[i];
    const says = [names && `${names[i].text ? `${names[i].text}, column` : 'Column'} ${colLetters(col)} of the sheet`, isNew.columns.has(col) ? 'Google doesn’t have this column yet' : names?.[i].isChanged && 'Google has another name here', onName && 'A double click gives it another name'];
    return says.filter(Boolean).join('. ') || undefined;
  };
  const from = view.first + frozen.row;
  const inView = rows.slice(from, from + view.count).map((_, i) => from + i);
  // The row that something is typed in stays, so that one can scroll to the cells that a formula needs.
  if (edit && edit.cell.row >= frozen.row && !inView.includes(edit.cell.row)) inView.push(edit.cell.row);
  return (
    <div
      ref={box}
      className="tab-grid"
      role="grid"
      aria-label={label}
      aria-rowcount={rows.length}
      aria-colcount={columns.length}
      aria-activedescendant={`tab-${at.row}-${at.col}`}
      tabIndex={0}
      style={{ '--columns': [headWidth, ...columns.map((c) => c.width)].map((w) => `${w}px`).join(' '), '--size': size, '--font': FONT, '--row': `${high}px` } as CSSProperties}
      onScroll={look}
      onKeyDown={onKey}
      onCopy={(e) => clip(e, false)}
      onCut={(e) => clip(e, true)}
      onPaste={(e) => {
        if (e.target !== box.current) return;
        onPaste(selection, e.clipboardData.getData('text/plain'));
        e.preventDefault();
      }}
      onPointerDown={onDown}
      onMouseDown={(e: MouseEvent) => pointed.current && e.preventDefault()}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onContextMenu={(e) => {
        const el = e.target as HTMLElement;
        if (el.closest('input')) return;
        e.preventDefault();
        // The key for the menu is about the selection, wherever the mouse is.
        const isKey = e.target === box.current;
        const c = isKey ? null : under(e.clientX, e.clientY);
        if (!c && !isKey) return;
        if (edit) finish(0, 0);
        const isRow = isKey ? wholeRows : !!el.closest('.tab-number');
        const isColumn = isKey ? wholeColumns : !!el.closest('.tab-letter');
        const isIn = !c || ((isColumn ? wholeColumns : c.row >= block.top && c.row <= block.bottom) && (isRow ? wholeRows : c.col >= block.left && c.col <= block.right));
        // The menu is about the selection, so that has to be there first.
        if (!isIn) flushSync(() => onSelect(isRow ? { at: { row: c.row, col: 0 }, to: { row: c.row, col: last.col } } : isColumn ? { at: { row: 0, col: c.col }, to: { row: last.row, col: c.col } } : { at: c, to: c }));
        const what: Lines[] = isRow ? ['rows'] : isColumn ? ['columns'] : ['rows', 'columns'];
        const at = isKey ? document.getElementById(`tab-${selection.at.row}-${selection.at.col}`)?.getBoundingClientRect() : undefined;
        const [x, y] = at ? [at.left + 12, at.bottom] : [e.clientX, e.clientY];
        // On Windows this comes after the button is let go, and elsewhere before.
        if (isDown.current && !isKey) opens.current = () => onMenu(x, y, what);
        else onMenu(x, y, what);
      }}
      onDoubleClick={(e) => {
        const c = under(e.clientX, e.clientY);
        // The table has the pointer since it went down, so the click doesn't say what it was on.
        if (c && document.elementFromPoint(e.clientX, e.clientY)?.closest('.side')) return onWidth?.(together(c.col), null);
        const letter = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tab-letter');
        if (c && letter && onName && !(e.target as HTMLElement).closest('input, .by, .gap')) return setNaming(c.col);
        if (c && !pointed.current && !(e.target as HTMLElement).closest('input, .tab-letter, .tab-number')) start(c);
      }}
      onClick={(e) => {
        const gap = (e.target as HTMLElement).closest<HTMLElement>('.gap');
        if (!gap) return;
        if (edit) finish(0, 0);
        onGap(gap.dataset.gap as Lines, Number(gap.dataset.at));
      }}
    >
      <div className="tab-head">
        <div role="row" className="tab-row" style={names && { height: headHigh }}>
          <div className="tab-number" />
          {columns.map(({ col }, i) => (
            <div role="columnheader" key={col} data-col={i} aria-label={names?.[i].text || colLetters(col)} title={titleOf(i)} className={['tab-letter', names && (names[i].text ? 'named' : 'named none'), names?.[i].group && 'grouped', i >= block.left && i <= block.right && 'on', (isNew.columns.has(col) || names?.[i].isChanged) && 'new', gaps.columns.has(i) && 'past', i < frozen.col && 'stays', i === frozen.col - 1 && 'edge'].filter(Boolean).join(' ')} style={{ ...names?.[i].style, ...(i < frozen.col ? { left: lefts[i] } : {}) }}>
              {names?.[i].group && (
                <small className="group" style={{ width: names[i].group.width - 1 }} title={names[i].group.text}>
                  <span style={{ left: lefts[frozen.col] }}>{names[i].group.text}</span>
                </small>
              )}
              {gaps.columns.has(i) && <GapButton its={gaps.columns.get(i)!} what="columns" at={i} />}
              {naming === i ? (
                <NameBox
                  name={names?.[i].text ?? ''}
                  width={Math.max(columns[i].width, NAME_BOX)}
                  onDone={(name) => {
                    setNaming(null);
                    box.current?.focus({ preventScroll: true });
                    if (name !== null) onName?.(col, name);
                  }}
                />
              ) : names ? (
                <span>{inParts(names[i].text) || colLetters(col)}</span>
              ) : (
                colLetters(col)
              )}
              <ListButton its={listed?.by.get(col)} onOpen={() => (edit && finish(0, 0), openList(i))} />
              {onWidth && <i aria-hidden="true" className="side" title="Drag to make it wider or narrower. A double click fits it to what is in it." />}
            </div>
          ))}
        </div>
        {rows.slice(0, frozen.row).map((_, i) => line(i))}
      </div>
      <div className="tab-body" style={{ height: (rows.length - frozen.row) * high, width: lefts[lefts.length - 1] }}>
        {inView.map((i) => line(i, (i - frozen.row) * high))}
      </div>
      {side && <i className="new-side" style={{ left: side.to, height: (rows.length + 1) * high }} />}
    </div>
  );
}

/** The least width of the box for a name. */
const NAME_BOX = 190;

/** The box over the heading of a column, to type its name in. Nothing changes with Escape. */
function NameBox({ name, width, onDone }: { name: string; width: number; onDone: (name: string | null) => void }) {
  const isDone = useRef(false);
  const done = (to: string | null) => {
    if (isDone.current) return;
    isDone.current = true;
    onDone(to === name ? null : to);
  };
  return (
    <input
      className="naming"
      aria-label="Name of the column"
      placeholder="Name"
      autoFocus
      defaultValue={name}
      style={{ width }}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => done(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Tab') done(e.currentTarget.value);
        else if (e.key === 'Escape') done(null);
        else return;
        e.preventDefault();
      }}
    />
  );
}

const SAYS = { up: 'sorted by this column', down: 'sorted by this column, from the other end' };

/** Beside the letter of a column. Without anything to say it is only there when the mouse is. */
function ListButton({ its, onOpen }: { its?: Listing; onOpen: () => void }) {
  const says = [its?.isPart && 'only some rows are shown by this column', its?.sort && SAYS[its.sort]].filter(Boolean).join(', and ');
  return (
    <button className={its ? 'by on' : 'by'} tabIndex={-1} aria-label="Sort or filter by this column" title={`${says ? `${says[0].toUpperCase()}${says.slice(1)}` : 'Sort or filter by this column'} (Alt+↓)`} onMouseDown={(e) => e.preventDefault()} onClick={onOpen}>
      {its?.sort === 'up' ? '↑' : its?.sort === 'down' ? '↓' : ''}
      {its?.isPart ? (
        <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
          <path d="M0.5 1h9L6 5.2V9L4 8V5.2z" fill="currentColor" />
        </svg>
      ) : its ? null : '▾'}
    </button>
  );
}

const clampIn = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
