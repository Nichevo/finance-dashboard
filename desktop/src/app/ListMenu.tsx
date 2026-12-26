/** Sorts the list that a column is in, or shows only some of its rows. What someone chooses is there straight away. */
import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { columnIn, columnName, dayIn, hasRule, hasWords, headsOf, keyOf, listFor, listsIn, type Arranged, type ColumnKind, type ListColumn, type ListView, type Rule, type TabList } from '../model/lists';
import type { Calc } from '../model/sheetCalc';
import { readTyped, typedText } from '../model/tabEdit';
import type { Tab } from '../model/tabs';
import { colLetters } from '../model/xlsx';
import { plural } from './format';
import { ORDERS } from './listWords';

/** The most things to tick that are drawn. The others are found by typing a part of them. */
const MOST = 150;

export interface ListMenuHandle {
  /** For the list around this row. Without a row, it is the longest one with something in that column. */
  openAt(x: number, y: number, col: number, row: number | null): void;
}

interface Props {
  ref?: Ref<ListMenuHandle>;
  tab: Tab;
  calc: Calc;
  view: Arranged | null;
  /** What it is about, when the tab doesn't have to say so itself. */
  own?: TabList;
  onView: (view: ListView | null) => void;
  /** It was closed, so the table can go on. */
  onDone: () => void;
}

interface Open {
  col: number;
  row: number | null;
  x: number;
  y: number;
}

export function ListMenu({ ref, tab, calc, view, own, onView, onDone }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Open | null>(null);
  useImperativeHandle(ref, () => ({ openAt: (x, y, col, row) => setOpen({ x, y, col, row }) }));
  // It is measured once it has everything in it, and stays in the window.
  useLayoutEffect(() => {
    const el = box.current!;
    if (!open || el.matches(':popover-open')) return;
    el.showPopover();
    const { width, height } = el.getBoundingClientRect();
    const [x, y] = [Math.max(4, Math.min(open.x, window.innerWidth - width - 4)), Math.max(4, Math.min(open.y, window.innerHeight - height - 4))];
    if (x !== open.x || y !== open.y) setOpen({ ...open, x, y });
    el.querySelector('button')?.focus();
  }, [open]);
  return (
    <div
      ref={box}
      className="menu-list list-menu"
      popover="auto"
      role="dialog"
      aria-label={open ? `Sort or filter by column ${colLetters(open.col)}` : undefined}
      style={open ? { inset: `${open.y}px auto auto ${open.x}px` } : undefined}
      onToggle={(e) => {
        if (e.newState === 'open') return;
        // Unless someone went on somewhere else.
        const at = document.activeElement;
        if (!at || at === document.body || e.currentTarget.contains(at) || at.matches('.sorts')) onDone();
        setOpen(null);
      }}
    >
      {open && <About key={open.col} {...open} tab={tab} calc={calc} view={view} own={own} onView={onView} />}
    </div>
  );
}

function About({ col, row, tab, calc, view, own, onView }: Pick<Props, 'tab' | 'calc' | 'view' | 'own' | 'onView'> & Pick<Open, 'col' | 'row'>) {
  const lists = useMemo(() => listsIn(tab, calc, own), [tab, calc, own]);
  const list = useMemo(() => listFor(tab, calc, lists, row, col), [tab, calc, lists, row, col]);
  const mine = list && view && view.list.first === list.first ? view : null;
  const rules = mine?.rules;
  const column = useMemo(() => list && columnIn(tab, calc, list, col, rules), [tab, calc, list, col, rules]);
  if (!list || !column) {
    return (
      <p className="small muted">
        There is no list in column {colLetters(col)}. A list is at least two rows under each other with something in this column.
      </p>
    );
  }
  const name = columnName(tab, calc, lists, list, col);
  const change = (to: Partial<Pick<ListView, 'rules' | 'sorts'>>) => onView({ list, heads: headsOf(tab, calc, list), rules: mine?.rules ?? [], sorts: mine?.sorts ?? [], ...to });
  const rule = rules?.find((r) => r.col === col) ?? { col };
  const sorts = mine?.sorts ?? [];
  /** The one that it is sorted by. The others only count where that is the same. */
  const by = sorts[0]?.col === col ? sorts[0] : undefined;
  return (
    <>
      <div className="about">
        <strong>{name}</strong>
        <small className="muted">
          {name === `Column ${colLetters(col)}` ? '' : `Column ${colLetters(col)}, `}rows {list.first} to {list.last}
          {view && !mine && `. The list in rows ${view.list.first} to ${view.list.last} is shown as in the sheet again then.`}
        </small>
      </div>
      <div className="zoom" role="group" aria-label="Sort">
        {ORDERS[column.kind].map((order, i) => {
          const isOn = !!by && !!by.isDown === !!i;
          return (
            <button key={order} aria-pressed={isOn} title={isOn ? 'Back to how it was' : 'The rows keep their numbers, and nothing changes in Google'} onClick={() => change({ sorts: [...(isOn ? [] : [{ col, ...(i ? { isDown: true as const } : {}) }]), ...sorts.filter((s) => s.col !== col)] })}>
              <span aria-hidden="true">{i ? '↓' : '↑'}</span> {order}
            </button>
          );
        })}
      </div>
      <Only column={column} all={() => columnIn(tab, calc, list, col).values.map((v) => v.text)} rule={rule} onRule={(to) => change({ rules: [...(mine?.rules ?? []).filter((r) => r.col !== col), to] })} />
      <div className="row">
        <small className="muted">
          {mine && mine.rows.length < mine.of ? `${mine.rows.length} of ${plural(mine.of, 'row')}` : `All ${plural(mine?.of ?? column.values.reduce((n, v) => n + v.n, 0), 'row')}`}
        </small>
        {!!mine?.rules.length && (
          <button className="link small" onClick={() => change({ rules: [] })}>
            Show all
          </button>
        )}
        {sorts.length > 0 && (
          <button className="link small" onClick={() => change({ sorts: [] })}>
            The sheet’s order
          </button>
        )}
      </div>
    </>
  );
}

/** What the rows that are shown have to have in this column. */
function Only({ column, all, rule, onRule }: { column: ListColumn; all: () => string[]; rule: Rule; onRule: (rule: Rule) => void }) {
  const { kind, format, values } = column;
  const words = rule.words ?? '';
  const matching = words.trim() ? values.filter((v) => hasWords(v.text, words.trim())) : values;
  const ticked = rule.only && new Set(rule.only.map(keyOf));
  const tick = (text: string, isOn: boolean) => {
    const every = all();
    const only = isOn ? [...(rule.only ?? []), text] : (rule.only ?? every).filter((t) => keyOf(t) !== keyOf(text));
    // With everything ticked it is as if nothing was asked.
    onRule({ ...rule, only: every.every((t) => only.some((o) => keyOf(o) === keyOf(t))) ? undefined : only });
  };
  return (
    <div role="group" aria-label="Show only" className="only">
      <small className="muted">Show only</small>
      {kind !== 'text' && (
        <div className="range">
          <End name="From" value={rule.from} kind={kind} format={format} onValue={(from) => onRule({ ...rule, from })} />
          <End name="to" value={rule.to} kind={kind} format={format} isLast onValue={(to) => onRule({ ...rule, to })} />
        </div>
      )}
      <input
        type="search"
        placeholder="Words in it"
        aria-label="Only rows with these words in this column"
        value={words}
        onChange={(e) => onRule({ ...rule, words: e.target.value })}
      />
      <ul>
        {matching.slice(0, MOST).map(({ text, key, n }) => (
          <li key={key}>
            <label>
              <input type="checkbox" checked={!ticked || ticked.has(key)} onChange={(e) => tick(text, e.target.checked)} />
              <span className={text ? 'cut' : 'cut muted'} title={text}>
                {text || 'Empty'}
              </span>
              <small className="muted">{n}</small>
            </label>
            <button className="link small" title={`Only ${text || 'what is empty'}`} aria-label={`Only ${text || 'what is empty'}`} onClick={() => onRule({ ...rule, only: [text] })}>
              only
            </button>
          </li>
        ))}
        {matching.length > MOST && <li className="small muted">And {plural(matching.length - MOST, 'other')}. Type a part of what you look for.</li>}
        {matching.length === 0 && <li className="small muted">{values.length ? 'Nothing in this column has that.' : 'The other columns leave nothing here.'}</li>}
      </ul>
      {hasRule(rule) && (
        <button className="link small" onClick={() => onRule({ col: rule.col })}>
          Everything in this column
        </button>
      )}
    </div>
  );
}

/** The least or the most that something can be. It counts as soon as it can be read. */
function End({ name, value, kind, format, isLast = false, onValue }: { name: string; value: number | undefined; kind: ColumnKind; format?: string; isLast?: boolean; onValue: (n: number | undefined) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const read = (text: string): number | undefined | null => {
    if (!text.trim()) return undefined;
    if (kind === 'date') return dayIn(text, isLast);
    if (text.trim().startsWith('=')) return null;
    const { v } = readTyped(text, { format });
    return typeof v === 'number' ? v : null;
  };
  // What was typed stays the way that it was typed, unless it was taken off elsewhere.
  const isOff = typed !== null && value === undefined && typeof read(typed) === 'number';
  const text = isOff ? '' : (typed ?? (value === undefined ? '' : typedText({ v: value }, { format })));
  return (
    <label>
      <small className="muted">{name}</small>
      <input
        aria-invalid={read(text) === null}
        placeholder={kind === 'date' ? (isLast ? 'Dec 2026' : '1/01/2026') : ''}
        value={text}
        onChange={(e) => {
          setTyped(e.target.value);
          const n = read(e.target.value);
          onValue(n ?? undefined);
        }}
      />
    </label>
  );
}
