import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Book, PlanColumn } from '../model/book';
import { monthLabel, MONTH_NAMES } from '../model/dates';
import { looksBack, readEntry, writeEntry, type Entry } from '../model/entry';
import { figuresOf, type Figures } from '../model/figures';
import { spendingTotal } from '../model/planColumns';
import { canDrag, dropAt } from '../model/planDrop';
import { canEnter, entryAt, forYear, spread, type CellEntry } from '../model/planEdit';
import { hiddenColumns, withShown } from '../model/planHide';
import { blocksOf, cellAt, colourOf, isGroup, lastTwelve, MEASURES, nextTwelve, rowsFrom, sumAt, timeOf, TOTALS, TYPES, yearsOf, type TableColumn, type TableRow } from '../model/planTable';
import { isForGoogle } from '../model/planToGoogle';
import { addYear, dropYear, lastAdded, nextYear } from '../model/planYears';
import { planWith, shape, type Change } from '../model/shape';
import { catKey, parseDelimited } from '../model/text';
import { addUp, rowCount, total, unplanned } from '../model/totals';
import { allNames } from './categories';
import { CellBar } from './CellBar';
import { list, percent, plural, whole } from './format';
import { blockOf, Grid, type Cell, type GridHandle, type GridText, type Heading, type Selection } from './Grid';
import { MeasuresDialog } from './MeasuresDialog';
import { RowsDialog } from './parts';
import { countNews, hiding, PlanDialog, whyHidden, type Subject } from './PlanDialog';
import { PlanTools } from './PlanTools';
import { breakable, SIZES, useFolds, useView, widthFor, widthOfText, type View } from './planView';
import type { Session, State } from './session';
import { TypesDialog } from './TypesDialog';

const HEAD = 112;
/** What was done to some cells, for the step in Undo and for the message about it. */
const DONE = { typing: 'Changed', filling: 'Filled', pasting: 'Pasted', clearing: 'Emptied', spreading: 'Spread it over' };
/** A cell by what it is and not by where it stands, because rows and columns come and go. */
interface Spot {
  row: TableRow;
  key: string;
}
/** The window that is open to change the plan in. */
type Shaping = { is: 'column'; subject: Subject } | { is: 'types' | 'measures'; isNew?: boolean };

const shortMonth = (m: string) => `${MONTH_NAMES[Number(m.slice(5)) - 1].slice(0, 3)} ${m.slice(0, 4)}`;
/** The month on the calendar. */
const today = () => `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

/** An eye, with a line through it when a click hides something. */
function Eye({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="1.1em" height="1.1em" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="1.9" />
      {off && <path d="M2.8 13.6 13.2 2.4" />}
    </svg>
  );
}

export function Planning({ state, session, toGoogle }: { state: State; session: Session; toGoogle: () => void }) {
  const { book } = state;
  const { plan } = book;
  const figures = useMemo(() => figuresOf(book), [book]);
  const bank = useMemo(() => addUp(book.rows), [book.rows]);
  const [view, setView] = useView();
  const grid = useRef<GridHandle>(null);
  const [spots, setSpots] = useState<{ at: Spot; to: Spot } | null>(null);
  const [open, setOpen] = useState<{ category: string; month: string } | null>(null);
  const [shaping, setShaping] = useState<Shaping | null>(null);
  const names = useMemo(() => allNames(book), [book]);

  // ---- what is in view ----
  const years = useMemo(() => yearsOf(figures), [figures]);
  const thisYear = Number(figures.over.slice(0, 4));
  const byYear = view.rows === 'years';
  const back = byYear ? view.yearsBack : view.back;
  const from = years.find((y) => Number(y) >= thisYear - back) ?? '';
  const foldedYears = useMemo(() => new Set(years.filter((y) => byYear !== view.turned.includes(y))), [years, byYear, view.turned]);
  // When the rows are the years, those stay, also to fold one again that was opened.
  const totals = view.totals || byYear;
  const rows = useMemo(() => rowsFrom(book, figures, { from, folded: foldedYears, totals, budgets: view.budgets }), [book, figures, from, foldedYears, totals, view.budgets]);
  const folded = useFolds(plan, view);
  const hidden = useMemo(() => hiddenColumns(book, figures), [book, figures]);
  const months = useMemo(() => figures.months.filter((m) => m >= from), [figures, from]);
  const blocks = useMemo(() => blocksOf(book, figures, { folded, months, hidden, all: view.hidden }), [book, figures, folded, months, hidden, view.hidden]);
  const columns = useMemo(() => blocks.flatMap((b) => b.columns), [blocks]);
  const byKey = useMemo(() => new Map(plan.map((c) => [c.key, c])), [plan]);
  const away = useMemo(() => {
    const others = new Set(unplanned(book, months).map((o) => catKey(o.name)));
    return [...hidden.keys()].filter((k) => byKey.has(k) || others.has(k)).length;
  }, [book, months, hidden, byKey]);
  const twelve = useMemo(() => [lastTwelve(figures), nextTwelve(figures)], [figures]);
  const isMarked = useMemo(() => Object.entries(book.changed).some(([when, cells]) => Object.keys(cells).some((key) => isForGoogle(book, when, key))), [book]);

  const cell = useCallback((r: number, i: number): GridText => textOf(book, figures, rows[r], columns[i], byKey.get(columns[i].key)), [book, figures, rows, columns, byKey]);
  const footCell = useCallback((r: number, i: number): GridText => (columns[i].words ? { text: '' } : tidy(sumAt(figures, twelve[r], columns[i]), columns[i], false)), [figures, columns, twelve]);

  const toggle = (key: string) => {
    const turn = (keys: string[]) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
    if (key === TOTALS || key === MEASURES) setView({ closed: turn(view.closed) });
    else setView({ folded: turn([...folded].filter((k) => !view.closed.includes(k))) });
  };
  const toggleYear = (y: string) => setView({ turned: view.turned.includes(y) ? view.turned.filter((x) => x !== y) : [...view.turned, y] });
  const showColumn = (c: { key: string; name: string }, isShown: boolean) => session.plan((b) => withShown(b, figuresOf(b), c.key, isShown), ...hiding(c.name, isShown));
  /** Opens the window that this column, or everything in this block, is changed in. */
  const shapeColumn = (c: TableColumn) => {
    if (c.measure) setShaping({ is: 'measures' });
    else if (blocks[c.block].key === TYPES) setShaping({ is: 'types' });
    else setShaping({ is: 'column', subject: { key: c.key, name: byKey.get(c.key)?.name ?? c.name } });
  };

  const gridColumns = useMemo(
    () =>
      blocks.flatMap((b, n) =>
        b.columns.map((c, i) => {
          const isHead = isGroup(b) && c.total && c.depth === 0;
          const figs = [...rows.map((r) => cellAt(book, figures, r, c)), ...twelve.map((t) => sumAt(figures, t, c))].map((v) => shown(v ?? 0, c));
          const alone = b.columns.length === 1 && !b.folds ? widthOfText(b.name, true) + 20 : 0;
          const also = c.also && b.open ? `+${c.also.length} hidden` : '';
          const says = [
            c.hidden && whyHidden(book, figures, c.key, c.hidden),
            c.uncounted && c.hidden !== 'apart' && (isGroup(b) ? 'The total doesn’t count this one.' : 'No total counts this one.'),
            c.also && `It also counts ${list(c.also)}, which ${c.also.length > 1 ? 'are' : 'is'} hidden.`,
          ].filter(Boolean);
          return {
            key: `${b.key}|${c.key}`,
            width: Math.ceil(Math.max(alone, widthOfText(also, false) + 10, widthFor(c.heading, { bold: c.total, words: c.words, folds: c.open !== undefined && !isHead }, figs)) * view.size),
            className: ['cell', colourOf(blocks, n), c.total ? (c.depth ? 'subtotal' : 'total') : '', c.words ? 'words' : '', c.hidden ? 'away' : '', i ? '' : 'first'].filter(Boolean).join(' '),
            title: `${isHead ? `${b.name}, total` : c.name}${says.length ? `. ${says.join(' ')}` : ''}`,
            head: (
              <>
                {c.open !== undefined && !isHead && (
                  <button className="turn" aria-expanded={c.open} aria-label={`${c.open ? 'Fold' : 'Open'} ${c.name}`} onClick={(e) => (e.stopPropagation(), toggle(c.key))}>
                    {c.open ? '▾' : '▸'}
                  </button>
                )}
                <span className={c.uncounted && !c.words ? 'uncounted' : undefined}>
                  {breakable(c.heading)}
                  {also && <small> {also}</small>}
                </span>
                <span className="tools">
                  {!c.measure && (
                    <button
                      tabIndex={-1}
                      aria-label={`${c.hidden ? 'Show' : 'Hide'} ${c.name}`}
                      title={c.hidden ? 'Always show it' : isHead ? 'Hide the whole group' : 'Hide it'}
                      onClick={(e) => (e.stopPropagation(), showColumn(c, !!c.hidden))}
                    >
                      <Eye off={!c.hidden} />
                    </button>
                  )}
                  <button tabIndex={-1} aria-label={`Change ${c.name}`} title={c.measure ? 'Choose the percentages and averages' : b.key === TYPES ? 'Choose what counts in it' : 'Change its name or its group'} onClick={(e) => (e.stopPropagation(), shapeColumn(c))}>
                    ✎
                  </button>
                </span>
              </>
            ),
          };
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blocks, rows, book, figures, twelve, view.size],
  );
  const bands = blocks.map((b, n) => ({
    key: b.key,
    columns: b.columns.length,
    className: `band ${colourOf(blocks, n)}`,
    head: (
      <>
        {b.folds ? (
          <button aria-expanded={b.open} title={isGroup(b) ? `${b.open ? 'Fold' : 'Open'} ${b.name}, or drag it to another place` : b.name} onClick={() => toggle(b.key)}>
            <span aria-hidden="true">{b.open ? '▾' : '▸'}</span> {b.open || !isGroup(b) ? b.name : ''}
          </button>
        ) : (
          <span>{b.name}</span>
        )}
        {(b.key === MEASURES || b.key === TYPES) && (
          <button aria-label={`Change the ${b.name.toLowerCase()}`} title={b.key === TYPES ? 'Choose which categories count in each' : 'Choose which ones there are'} onClick={() => shapeColumn(b.columns[0])}>
            ✎
          </button>
        )}
      </>
    ),
  }));

  const waiting = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of book.rows) if (r.category === undefined) n.set(r.month ?? r.date.slice(0, 7), (n.get(r.month ?? r.date.slice(0, 7)) ?? 0) + 1);
    return n;
  }, [book.rows]);
  const thisMonth = today();
  const gridRows = useMemo(
    () =>
      rows.map((r) => {
        if (r.is === 'now') return { key: 'now', className: 'now', line: true, head: 'Forecasts from here on' };
        const left = r.is === 'month' && !r.ahead ? (waiting.get(r.when) ?? 0) : 0;
        const isFolded = foldedYears.has(r.when);
        // Without the row for the year above it, a budget has to say what year it is for.
        const year = totals || foldedYears.has(r.when) ? '' : ` ${r.when}`;
        return {
          key: `${r.is} ${r.when}`,
          className: r.is === 'month' || r.is === 'year' ? `${r.is} ${timeOf(figures, r)}` : r.is,
          head:
            r.is === 'month' ? (
              <>
                {shortMonth(r.when)}
                {left > 0 ? <span className="warn-dot">!</span> : r.when === thisMonth && <span className="now-mark">now</span>}
              </>
            ) : r.is === 'year' ? (
              <button className="turn" aria-expanded={!isFolded} title={isFolded ? `Open the months of ${r.when}` : `Fold ${r.when} to one row`} onClick={() => toggleYear(r.when)}>
                <span aria-hidden="true">{isFolded ? '▸' : '▾'}</span> {r.when}
              </button>
            ) : r.is === 'budget' ? (
              `Budget${year}`
            ) : year ? (
              `Left${year}`
            ) : (
              'Budget left'
            ),
          title: left ? `${plural(left, 'row')} of this month still ${left === 1 ? 'needs' : 'need'} a category.` : undefined,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, waiting, foldedYears, totals, view.turned, figures, thisMonth],
  );
  const foot = [
    { key: 'last', className: 'year past', head: 'Last 12', title: 'The last 12 months that are over' },
    { key: 'next', className: 'year ahead', head: 'Next 12', title: 'The next 12 months' },
  ];

  // It opens on the first month ahead.
  const nextMonth = twelve[1][0] ?? '';
  const now = rows.findIndex((r) => (r.is === 'month' ? r.when === nextMonth : r.is === 'year' && r.when === nextMonth.slice(0, 4)));
  const start = now < 0 ? Math.max(0, rows.length - 1) : now;
  const cellOf = ({ row, key }: Spot): Cell => {
    const same = rows.findIndex((r) => r.is === row.is && r.when === row.when);
    // What folded away is in the total for its year, or for its group.
    const r = same >= 0 ? same : rows.findIndex((x) => x.is === 'year' && x.when === row.when.slice(0, 4));
    let k: string | undefined = key;
    while (k && !columns.some((c) => c.key === k)) k = byKey.get(k)?.under;
    return { row: r < 0 ? start : r, col: Math.max(0, columns.findIndex((c) => c.key === k)) };
  };
  const first = { row: start, col: Math.max(0, columns.findIndex((c) => !c.total)) };
  const chosen: Selection = spots ? { at: cellOf(spots.at), to: cellOf(spots.to) } : { at: first, to: first };
  const spotOf = (c: Cell): Spot => ({ row: rows[c.row], key: columns[c.col].key });
  const setSelection = (s: Selection) => setSpots({ at: spotOf(s.at), to: spotOf(s.to) });
  /** Set when the chosen cell has to be scrolled to, once it is there: just into view, or with what comes under it. */
  const follow = useRef<'just' | 'well' | null>(null);
  useLayoutEffect(() => {
    if (follow.current === 'well') grid.current?.show(chosen.at.row);
    if (follow.current) grid.current?.reveal(chosen.at);
    follow.current = null;
  });
  useLayoutEffect(() => grid.current?.show(start), [from, view.rows, view.size]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows.length) return <p className="screen muted">No rows yet.</p>;

  // ---- typing, copying, filling ----
  const canType = (r: TableRow | undefined, c: TableColumn | undefined) => {
    const column = c && byKey.get(c.key);
    return !!r && !!column && (r.is === 'month' || r.is === 'budget') && canEnter(column, r.when) ? column : null;
  };
  /** A year that has months ahead takes a total to spread over them. */
  const canSpread = (r: TableRow, c: TableColumn) => r.is === 'year' && !c.total && !c.words && byKey.has(c.key) && figures.months.some((m) => m.startsWith(r.when) && m > figures.over);
  const labelFor = (cells: CellEntry[]) => (cells.length === 1 ? `${byKey.get(cells[0].key)!.name}, ${cells[0].when.length === 4 ? `budget ${cells[0].when}` : monthLabel(cells[0].when)}` : plural(cells.length, 'cell'));
  const put = (cells: CellEntry[], did: keyof typeof DONE) => {
    const what = did === 'spreading' ? plural(cells.length, 'month') : plural(cells.length, 'cell');
    if (cells.length) session.enter(cells, `${did} ${labelFor(cells)}`, cells.length > 1 || did === 'spreading' ? `${DONE[did]} ${what}.` : undefined);
  };
  const entry = (at: Cell, typing: boolean): string | null => {
    const r = rows[at.row];
    const c = columns[at.col];
    if (canSpread(r, c)) return writeEntry(Math.round((cellAt(book, figures, r, c) ?? 0) * 100) / 100);
    const column = canType(r, c);
    if (!column) return null;
    if (column.holds === 'words') return book.words[r.when]?.[column.key] ?? '';
    const e = entryAt(book, column, r.when, figures.over);
    if (r.is === 'month' && !r.ahead && e === null && !column.holds && !typing) return null;
    return e !== null ? writeEntry(e) : r.is === 'month' && r.ahead ? writeEntry(figures.at(r.when, column.key)) : '';
  };
  /** What was typed or pasted. Undefined when it can't be read, or says something that this cell can't look back at. */
  const read = (r: TableRow, column: PlanColumn, text: string): Entry | null | undefined => {
    if (column.holds === 'words') return text.trim() || null;
    const e = readEntry(text);
    return r.is === 'budget' && e && forYear(figures, r.when, column.key, e) === null ? undefined : e;
  };
  const onType = (at: Cell, text: string): boolean => {
    const r = rows[at.row];
    const c = columns[at.col];
    if (text === entry(at, true)) return true;
    if (canSpread(r, c)) {
      const e = readEntry(text);
      const amount = e === null || e === undefined ? null : forYear(figures, r.when, c.key, e);
      const cells = amount === null ? null : spread(figures, r.when, c.key, amount);
      if (cells) put(cells, 'spreading');
      return !!cells;
    }
    const column = canType(r, c);
    if (!column) return true;
    const e = read(r, column, text);
    if (e === undefined) return false;
    put([{ when: r.when, key: column.key, entry: e }], 'typing');
    return true;
  };
  const cellsIn = (s: Selection) => {
    const b = blockOf(s);
    return rows.slice(b.top, b.bottom + 1).flatMap((r) => columns.slice(b.left, b.right + 1).map((c) => ({ r, c })));
  };
  /** Copying and filling go by lines of the same kind, so that a year's total between the months is passed over. */
  const lines = (top: number, bottom: number, like: TableRow) => rows.slice(top, bottom + 1).filter((r) => r.is === like.is);
  const contentOf = (r: TableRow, c: TableColumn): Entry | null => {
    const column = canType(r, c);
    if (column?.holds === 'words') return book.words[r.when]?.[c.key] ?? null;
    const v = cellAt(book, figures, r, c);
    const parts = c.measure?.as === 'share' ? 1000 : 100;
    return (column && entryAt(book, column, r.when, figures.over)) ?? (v === undefined ? null : Math.round(v * parts) / parts);
  };
  const copyOf = (r: TableRow, c: TableColumn): string => {
    if (c.words) return (book.words[r.when]?.[c.key] ?? '').replace(/\s+/g, ' ');
    const v = cellAt(book, figures, r, c);
    if (c.measure) return v === undefined ? '' : c.measure.as === 'share' ? `${Math.round(v * 1000) / 10}%` : String(Math.round(v * 100) / 100);
    return String(Math.round((v ?? 0) * 100) / 100);
  };
  const copied = useRef<{ text: string; entries: (Entry | null)[][] } | null>(null);
  const copy = (s: Selection) => {
    const b = blockOf(s);
    const cols = columns.slice(b.left, b.right + 1);
    const some = lines(b.top, b.bottom, rows[s.at.row]);
    const text = some.map((r) => cols.map((c) => copyOf(r, c)).join('\t')).join('\n');
    copied.current = { text, entries: some.map((r) => cols.map((c) => contentOf(r, c))) };
    return text;
  };
  /** Puts a block of entries in from this cell on. What can't be typed into, such as a total, is passed over. */
  const lay = (s: Selection, block: (Entry | null | undefined)[][]) => {
    const b = blockOf(s);
    const targets = lines(b.top, rows.length - 1, rows[s.at.row]);
    const tall = lines(b.top, b.bottom, rows[s.at.row]).length;
    const wide = b.right - b.left + 1;
    const [h, w] = [block.length, Math.max(...block.map((line) => line.length))];
    // A block that fits in the selection a whole number of times fills it.
    const [down, across] = [tall % h ? h : Math.max(h, tall), wide % w ? w : Math.max(w, wide)];
    const cells: CellEntry[] = [];
    let bad = 0;
    for (let i = 0; i < Math.min(down, targets.length); i++) {
      for (let j = 0; j < across; j++) {
        const column = canType(targets[i], columns[b.left + j]);
        if (!column) continue;
        const e = block[i % h][j % w];
        if (e === undefined) bad++;
        else cells.push({ when: targets[i].when, key: column.key, entry: e });
      }
    }
    put(cells, 'pasting');
    if (bad) session.tell(`${plural(bad, 'cell')} couldn’t be read as a number, so ${bad === 1 ? 'it' : 'they'} stayed as before.`, { bad: true });
  };
  const onPaste = (s: Selection, text: string) => {
    const mine = copied.current?.text === text.replace(/\r\n/g, '\n').replace(/\n$/, '') ? copied.current.entries : null;
    const left = blockOf(s).left;
    const words = (j: number) => !!columns[left + j]?.words;
    const block = mine ?? parseDelimited(text, '\t').map((line) => line.map((t, j) => (words(j) ? t.trim() || null : readEntry(t))));
    if (block.length) lay(s, block);
  };
  const onFill = (source: Selection, top: number, bottom: number) => {
    const b = blockOf(source);
    const cols = columns.slice(b.left, b.right + 1);
    const block = lines(b.top, b.bottom, rows[b.top]).map((r) => cols.map((c) => contentOf(r, c)));
    put(lines(top, bottom, rows[b.top]).flatMap((r, i) => cols.flatMap((c, j) => (canType(r, c) ? [{ when: r.when, key: c.key, entry: block[i % block.length][j] }] : []))), 'filling');
  };
  const onClear = (s: Selection) => put(cellsIn(s).flatMap(({ r, c }) => (canType(r, c) && (r.is === 'budget' || contentOf(r, c) !== null) ? [{ when: r.when, key: c.key, entry: null }] : [])), 'clearing');
  const onOpen = (at: Cell) => {
    const r = rows[at.row];
    const c = columns[at.col];
    if (r.is === 'year') toggleYear(r.when);
    else if (r.is === 'month' && !r.ahead && !c.measure && !byKey.get(c.key)?.holds) setOpen({ category: c.name, month: r.when });
  };

  // ---- shaping the plan ----
  const heading = (h: Heading) => {
    const b = blocks.find((x) => x.key === h.band);
    if (!b) shapeColumn(columns[h.col]);
    else if (isGroup(b) || b.key === MEASURES || b.key === TYPES) shapeColumn(b.columns[0]);
  };
  const dropPlace = (h: Heading, col: number, right: boolean) => {
    const c = columns[h.col];
    const d = dropAt(plan, blocks, { col: h.col, band: h.band !== undefined }, col, right);
    const drop = (change: Change) => {
      const next = planWith(plan, change);
      const [was, is] = [byKey.get(c.key)?.under, next.find((x) => x.key === c.key)?.under];
      const to = is ? byKey.get(is)!.name : null;
      const moved = change.do === 'add' ? `Added ${c.name} to ${to ?? 'the plan'}.` : was === is ? undefined : `Moved ${c.name} ${to ? `to ${to}` : 'out of its group'}.${countNews(plan, next, c.key)}`;
      session.shape([change], `${change.do === 'add' ? 'adding' : 'moving'} ${c.name}`, moved);
    };
    return d && { line: d.line, label: `${c.name}: ${d.label[0].toLowerCase()}${d.label.slice(1)}`, drop: () => d.change && drop(d.change) };
  };
  const addCategory = () => {
    const c = byKey.get(columns[chosen.at.col]?.key ?? '');
    const group = c?.holds === 'total' ? (isGroup(blocks[columns[chosen.at.col].block]) ? c.key : undefined) : c?.under;
    setShaping({ is: 'column', subject: { key: null, name: '', under: group, ...(c && c.holds !== 'total' ? { after: c.key } : {}), income: c?.income && !group } });
  };
  const next = nextYear(figures);
  const added = lastAdded(book, figures);
  const addNext = () => {
    session.plan(addYear, `adding ${next}`, `Added ${next}. Its forecasts go on like those of the year before.`);
    const spot: Spot = { row: byYear ? { is: 'year', when: next } : { is: 'month', when: `${next}-01`, ahead: true }, key: columns[chosen.at.col].key };
    setSpots({ at: spot, to: spot });
    follow.current = 'well';
  };
  const adds = [
    { is: 'column', name: 'Category or group…', hint: 'A new column for bank rows and forecasts', add: addCategory },
    ...(spendingTotal(plan)
      ? [
          { is: 'type', name: 'Expense type…', hint: 'Such as needs or wants, over all groups', add: () => setShaping({ is: 'types', isNew: true }) },
          { is: 'measure', name: 'Percentage or average…', hint: 'Of any total, group or category', add: () => setShaping({ is: 'measures', isNew: true }) },
        ]
      : []),
    { is: 'year', name: `The year ${next}`, hint: 'Goes on like the year before it', add: addNext },
  ];

  const at = { row: rows[chosen.at.row], column: columns[chosen.at.col] };
  const picked = cellsIn(chosen).flatMap(({ r, c }) => (c.words || c.measure?.as === 'share' ? [] : (cellAt(book, figures, r, c) ?? [])));
  const later = rows.slice(chosen.at.row + 1).filter((r) => r.is === 'month' && r.ahead);
  const size = SIZES.indexOf(view.size);
  const choose = (c: Cell) => setSelection({ at: c, to: c });
  /** The chosen cell stays in view when other columns come beside it. */
  const changeView = (v: Partial<View>) => {
    setView(v);
    if (spots) follow.current = 'just';
  };
  const closeShaping = () => {
    setShaping(null);
    grid.current?.focus();
  };
  const goNow = () => {
    grid.current?.show(start);
    grid.current?.focus();
    choose({ row: start, col: chosen.at.col });
  };
  const change = (changes: Change[], label: string, toast: string, key: string, isShown?: boolean) => {
    session.plan(
      (b) => {
        const next = shape(b, changes);
        return isShown === undefined ? next : withShown(next, figuresOf(next), key, isShown);
      },
      label,
      toast,
    );
    const spot = { ...spotOf(chosen.at), key };
    setSpots({ at: spot, to: spot });
    follow.current = 'just';
  };

  return (
    <div className="screen planning">
      <header className="screen-head">
        <h1>Planning</h1>
        <PlanTools view={view} onView={changeView} years={years} from={from} thisYear={thisYear} hidden={away} onNow={goNow} adds={adds} />
      </header>
      {book.google && !book.google.plan && (
        <p className="card notice">
          This master file is from an earlier version of the tool. Load a fresh copy of your Google sheet once, and your groups, budgets and forecast rules are here too.
          <button className="primary" onClick={toGoogle}>
            Load a copy
          </button>
        </p>
      )}
      <CellBar
        key={`${at.row.is} ${at.row.when} ${at.column.key}`}
        book={book}
        figures={figures}
        bankRows={at.row.is === 'month' ? rowCount(bank, at.column, at.row.when) : 0}
        bankSum={at.row.is === 'month' && byKey.has(at.column.key) ? total(bank, byKey.get(at.column.key)!, at.row.when) : 0}
        row={at.row}
        column={at.column}
        plan={byKey.get(at.column.key)}
        text={entry(chosen.at, true)}
        picked={picked}
        later={later.length}
        onType={(text) => onType(chosen.at, text)}
        onDone={() => grid.current?.focus()}
        onAll={(e) => put(later.map((r) => ({ when: r.when, key: at.column.key, entry: e })), 'filling')}
        onRows={() => onOpen(chosen.at)}
        onColumn={() => shapeColumn(at.column)}
      />
      <Grid
        ref={grid}
        label="Planning"
        size={view.size}
        headWidth={Math.round(HEAD * view.size)}
        bands={bands}
        columns={gridColumns}
        rows={gridRows}
        after={
          <>
            <button onClick={addNext} title="Goes on like the year before it, with the same rules and figures">
              + Add {next}
            </button>
            {added && (
              <button className="plain" onClick={() => session.plan(dropYear, `removing ${added}`, `Removed ${added}.`)}>
                Remove {added}
              </button>
            )}
          </>
        }
        foot={foot}
        cell={cell}
        footCell={footCell}
        selection={chosen}
        onSelect={setSelection}
        entry={entry}
        onType={onType}
        onClear={onClear}
        copy={copy}
        onPaste={onPaste}
        onFill={onFill}
        onOpen={onOpen}
        canDrag={(h) => canDrag(plan, blocks, h.col, h.band !== undefined)}
        dropPlace={dropPlace}
        onHeading={heading}
      />
      <footer className="key small muted">
        <span className="swatch past" /> from your bank rows
        <span className="swatch ahead" /> forecast
        <span className="typed">123</span> typed in
        {isMarked && (
          <>
            <span className="swatch changed" /> not in Google yet
          </>
        )}
        <span className="size">
          <button className="plain" aria-label="Smaller" disabled={size <= 0} onClick={() => setView({ size: SIZES[size - 1] })}>
            −
          </button>
          {Math.round(view.size * 100)}%
          <button className="plain" aria-label="Bigger" disabled={size >= SIZES.length - 1} onClick={() => setView({ size: SIZES[size + 1] })}>
            +
          </button>
        </span>
      </footer>
      {open && <RowsDialog book={book} category={open.category} month={open.month} names={names} onChoose={(id, c) => session.choose(id, c)} onClose={() => setOpen(null)} />}
      {shaping?.is === 'column' && <PlanDialog book={book} figures={figures} hidden={hidden} subject={shaping.subject} onDo={change} onClose={closeShaping} />}
      {shaping?.is === 'types' && <TypesDialog book={book} figures={figures} hidden={hidden} isNew={shaping.isNew} onDo={(changes, label, toast) => session.shape(changes, label, toast)} onClose={closeShaping} />}
      {shaping?.is === 'measures' && <MeasuresDialog book={book} figures={figures} hidden={hidden} isNew={shaping.isNew} onDo={(how, label, toast) => session.plan(how, label, toast)} onClose={closeShaping} />}
    </div>
  );
}

const shown = (v: number, c: TableColumn) => (c.measure?.as === 'share' ? percent(v) : whole(v));

/** A figure as the table shows it. Nothing at all stays blank, so that the figures stand out. */
function tidy(v: number | undefined, c: TableColumn, isTyped: boolean): GridText {
  const least = c.measure?.as === 'share' ? 0.0005 : 0.5;
  if (v === undefined || (Math.abs(v) < least / 100 && !isTyped)) return { text: '' };
  return { text: shown(v, c), className: c.total && v < -least ? 'minus' : undefined };
}

function textOf(book: Book, f: Figures, r: TableRow, c: TableColumn, column: PlanColumn | undefined): GridText {
  const isChanged = (r.is === 'month' || r.is === 'budget') && isForGoogle(book, r.when, c.key);
  if (c.words) {
    const text = r.is === 'month' ? (book.words[r.when]?.[c.key] ?? '') : '';
    return { text, title: text || undefined, className: isChanged ? 'changed' : undefined };
  }
  const v = cellAt(book, f, r, c);
  if (r.is === 'left') return { text: v === undefined ? '' : whole(v), className: v === undefined || Math.abs(v) < 0.5 ? undefined : v < 0 ? 'minus' : 'plus' };
  const e = column && r.is !== 'year' ? entryAt(book, column, r.when, f.over) : null;
  const isTyped = e !== null && !looksBack(e) && !(c.total && r.is === 'month');
  const t = tidy(v, c, isTyped);
  return { ...t, className: [t.className, isTyped && 'typed', isChanged && 'changed'].filter(Boolean).join(' ') || undefined };
}
