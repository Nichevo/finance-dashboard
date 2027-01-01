import { useCallback, useMemo, useRef, useState } from 'react';
import { behind } from '../model/behind';
import { borrowedIn, TABLES, type Table } from '../model/borrowed';
import type { Book, PlanColumn } from '../model/book';
import { monthLabel, monthOf } from '../model/dates';
import { looksBack, readEntry, writeEntry, type Entry } from '../model/entry';
import { figuresOf, type Figures } from '../model/figures';
import { isHolding } from '../model/holdingEdit';
import { namesOf } from '../model/names';
import { headsOf, spendingTotal, typesOf } from '../model/planColumns';
import { canDrag, dropAt } from '../model/planDrop';
import { canEnter, entryAt, forYear, spread, type CellEntry } from '../model/planEdit';
import { hiddenColumns, withShown } from '../model/planHide';
import { blocksOf, cellAt, colourOf, isGroup, KEPT, lastTwelve, MEASURES, nextTwelve, rowsFrom, sumAt, timeOf, TOTALS, TYPES, type TableColumn, type TableRow } from '../model/planTable';
import { isForGoogle } from '../model/planToGoogle';
import { canTry } from '../model/planTry';
import { planWith, shape, type Change } from '../model/shape';
import { catKey } from '../model/text';
import { addUp, rowCount, total, unplanned } from '../model/totals';
import { yearAfter } from './addYear';
import { sumText } from './Bar';
import { cellsIn, DONE, editing, type Cells, type Copied, type Did } from './blockEdit';
import { allNames } from './categories';
import { BorrowDialog, borrowedTitle, BorrowedBar, borrowing, FromTable, roomFor } from './Borrowed';
import { borrowedCell, borrowedCopy, borrowedText } from './borrowedWords';
import { CellBar } from './CellBar';
import { useChosen, type Place } from './chosen';
import type { EntryBoxHandle } from './EntryBox';
import { dropFixed, FIXED_HINT, pinFor } from './fixed';
import { list, money, percent, plural, whole } from './format';
import { calledIn, whyNot } from './formulaWords';
import { Beside, PlanningGraphs, useGraphs } from './Graphs';
import { Grid, type Cell, type GridHandle, type GridText, type Heading } from './Grid';
import { MeasuresDialog } from './MeasuresDialog';
import { MenuAt, type MenuHandle } from './Menu';
import { NotYet } from './parts';
import { countNews, hiding, PlanDialog, whyHidden, type Subject } from './PlanDialog';
import { PlanTriesBand, usePlanTries } from './PlanTries';
import { COLUMNS, keptIn, useFolds, useView, withColumn, type View } from './planView';
import { monthsBehind, RowsDialog } from './RowsDialog';
import type { Session, State } from './session';
import { Choice, HeadTools, shortMonth, SizeButtons, TableTools, YearHead, yearTick } from './TableTools';
import { breakable, showing, useYears, widthFor, widthOfText } from './tableView';
import { TypesDialog } from './TypesDialog';

const HEAD = 112;
/** The window that is open to change the plan in. */
type Shaping = { is: 'column'; subject: Subject } | { is: 'types' | 'measures'; isNew?: boolean } | { is: 'borrowed' };

interface Props {
  state: State;
  session: Session;
  toGoogle: () => void;
  /** The cell to open on, when you come from what is behind it. */
  first?: Place;
  /** Goes to a cell of another table. */
  toTable: (table: Table, at: Place) => void;
}

export function Planning({ state, session, toGoogle, first, toTable }: Props) {
  const tries = usePlanTries(session, state.book);
  /** The plan, with what is being tried out. */
  const { book } = tries;
  const ownFigures = useMemo(() => figuresOf(state.book), [state.book]);
  const { plan } = book;
  const figures = useMemo(() => (book === state.book ? ownFigures : figuresOf(book)), [book, state.book, ownFigures]);
  const bank = useMemo(() => addUp(book.rows), [book.rows]);
  const [view, setView] = useView(first && ((v) => withColumn(plan, showing(v, first.when, figures.over), first.key)));
  const graphs = useGraphs();
  const grid = useRef<GridHandle>(null);
  const bar = useRef<EntryBoxHandle>(null);
  const menu = useRef<MenuHandle>(null);
  const copied = useRef<Copied<Entry> | null>(null);
  const [open, setOpen] = useState<{ column: TableColumn; when: string } | null>(null);
  const [shaping, setShaping] = useState<Shaping | null>(null);
  const names = useMemo(() => allNames(book), [book]);
  /** What formulas call the columns. */
  const called = useMemo(() => namesOf(book), [book]);

  // ---- what is in view ----
  const years = useYears(figures, view, setView);
  const { from, folded: foldedYears, haveRows: totals } = years;
  const byYear = view.rows === 'years';
  const rows = useMemo(() => rowsFrom(book, figures, { from, folded: foldedYears, totals, budgets: view.budgets }), [book, figures, from, foldedYears, totals, view.budgets]);
  const folded = useFolds(plan, view);
  const hidden = useMemo(() => hiddenColumns(book, figures), [book, figures]);
  const months = useMemo(() => figures.months.filter((m) => m >= from), [figures, from]);
  /** The columns that stay beside the months. */
  const kept = useMemo(() => keptIn(plan, { kept: view.kept }), [plan, view.kept]);
  /** The ones of those that come from another table. */
  const borrowed = useMemo(() => borrowedIn(kept, book, figures), [kept, book, figures]);
  const blocks = useMemo(() => blocksOf(book, figures, { folded, months, hidden, all: view.hidden, kept, borrowed }), [book, figures, folded, months, hidden, view.hidden, kept, borrowed]);
  const fixed = blocks[0]?.key === KEPT ? blocks[0].columns.length : 0;
  const heads = useMemo(() => headsOf(plan), [plan]);
  const types = useMemo(() => new Set(typesOf(plan).map((c) => c.key)), [plan]);
  const columns = useMemo(() => blocks.flatMap((b) => b.columns), [blocks]);
  const byKey = useMemo(() => new Map(plan.map((c) => [c.key, c])), [plan]);
  const away = useMemo(() => {
    const others = new Set(unplanned(book, months).map((o) => catKey(o.name)));
    return [...hidden.keys()].filter((k) => byKey.has(k) || others.has(k)).length;
  }, [book, months, hidden, byKey]);
  const twelve = useMemo(() => [lastTwelve(figures), nextTwelve(figures)], [figures]);
  const isMarked = useMemo(() => Object.entries(book.changed).some(([when, cells]) => Object.keys(cells).some((key) => !isHolding(key) && isForGoogle(book, when, key))), [book]);

  const cell = useCallback((r: number, i: number): GridText => textOf(book, figures, rows[r], columns[i], byKey.get(columns[i].key), tries.cells), [book, figures, rows, columns, byKey, tries.cells]);
  const footCell = useCallback((r: number, i: number): GridText => (columns[i].words ? { text: '' } : tidy(sumAt(figures, twelve[r], columns[i]), columns[i], false)), [figures, columns, twelve]);

  const toggle = (key: string) => {
    const turn = (keys: string[]) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
    if (key === TOTALS || key === MEASURES) setView({ closed: turn(view.closed) });
    else setView({ folded: turn([...folded].filter((k) => !view.closed.includes(k))) });
  };
  const showColumn = (c: { key: string; name: string }, isShown: boolean) => session.plan((b) => withShown(b, figuresOf(b), c.key, isShown), ...hiding(c.name, isShown));
  /** Opens the window that this column, or everything in this block, is changed in. */
  const shapeColumn = (c: TableColumn) => {
    if (c.from) setShaping({ is: 'borrowed' });
    else if (c.measure) setShaping({ is: 'measures' });
    else if (types.has(c.key)) setShaping({ is: 'types' });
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
            width: Math.ceil(Math.max(alone, roomFor(c.from).least, widthOfText(also, false) + 14, widthFor(c.heading, { bold: c.total, words: c.words, folds: c.open !== undefined && !isHead, lines: roomFor(c.from).lines }, figs)) * view.size),
            words: c.words,
            className: ['cell', c.colour ?? colourOf(blocks, n), c.total ? (c.depth ? 'subtotal' : 'total') : '', c.words ? 'words' : '', c.hidden ? 'away' : '', i ? '' : 'first'].filter(Boolean).join(' '),
            title: c.from ? borrowedTitle(c.from) : `${isHead ? `${b.name}, total` : c.name}${says.length ? `. ${says.join(' ')}` : ''}`,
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
                  {c.from && <FromTable of={c.from} />}
                </span>
                <HeadTools
                  name={c.name}
                  isHidden={!!c.hidden}
                  onShow={c.measure || c.from ? undefined : (isShown) => showColumn(c, isShown)}
                  keeping={pinFor(kept, c.key, (kept) => setView({ kept }))}
                  hideHint={isHead || (b.key === KEPT && heads.has(c.key) && !c.depth) ? 'Hide the whole group' : undefined}
                  onChange={() => shapeColumn(c)}
                  changeHint={c.from ? 'Choose columns from other tables' : c.measure ? 'Choose the percentages and averages' : b.key === TYPES ? 'Choose what counts in it' : 'Change its name or its group'}
                />
              </>
            ),
          };
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blocks, kept, rows, book, figures, twelve, view.size],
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
          <span title={b.key === KEPT ? FIXED_HINT : undefined}>{b.name}</span>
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
  const thisMonth = monthOf(session.today());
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
              <YearHead year={r.when} isFolded={isFolded} onTurn={() => years.turn(r.when)} />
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
  const { chosen, choose, stay, goTo, goBack } = useChosen({
    grid, rows, columns,
    start: { row: start, col: Math.max(0, columns.findIndex((c, i) => i >= fixed && !c.total)) },
    again: [from, view.rows, view.size],
    first,
    // What folded away is in the total for its group.
    headOf: (key) => byKey.get(key)?.under,
  });

  if (!rows.length) return <p className="screen muted">No rows yet.</p>;

  // ---- typing, copying, filling ----
  const canType = (r: TableRow | undefined, c: TableColumn | undefined) => {
    const column = c && byKey.get(c.key);
    return !!r && !!column && (r.is === 'month' || r.is === 'budget') && canEnter(column, r.when) && (!tries.into || canTry(book, r.when, figures.over)) ? column : null;
  };
  /** A year that has months ahead takes a total to spread over them. */
  const canSpread = (r: TableRow, c: TableColumn) => r.is === 'year' && !c.total && !c.words && byKey.has(c.key) && figures.months.some((m) => m.startsWith(r.when) && m > figures.over);
  const labelFor = (cells: CellEntry[]) => (cells.length === 1 ? `${byKey.get(cells[0].key)!.name}, ${cells[0].when.length === 4 ? `budget ${cells[0].when}` : monthLabel(cells[0].when)}` : plural(cells.length, 'cell'));
  /** Says why when it can't be done. While something is typed, the box itself shows that. */
  const put = (cells: CellEntry[], did: Did | 'spreading'): string | null => {
    if (!cells.length) return null;
    const toast = did === 'spreading' ? `Spread it over ${plural(cells.length, 'month')}.` : cells.length > 1 ? `${DONE[did]} ${plural(cells.length, 'cell')}.` : undefined;
    const problem = tries.enter(cells, `${did} ${labelFor(cells)}`, toast);
    if (problem && did !== 'typing') session.tell(problem, { bad: true });
    return problem;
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
    return e !== null ? writeEntry(e, called.nameOf) : r.is === 'month' && r.ahead ? writeEntry(figures.at(r.when, column.key)) : '';
  };
  /** What was typed or pasted. Undefined when it can't be read, or says something that this cell can't look back at. */
  const read = (r: TableRow, column: PlanColumn, text: string): Entry | null | undefined => {
    if (column.holds === 'words') return text.trim() || null;
    const e = readEntry(text, called.keyOf);
    return r.is === 'budget' && e && forYear(figures, r.when, column.key, e) === null ? undefined : e;
  };
  const onType = (at: Cell, text: string): string | null => {
    const r = rows[at.row];
    const c = columns[at.col];
    if (text === entry(at, true)) return null;
    if (canSpread(r, c)) {
      const e = readEntry(text, called.keyOf);
      const amount = e === null || e === undefined ? null : forYear(figures, r.when, c.key, e);
      const cells = amount === null ? null : spread(figures, r.when, c.key, amount);
      return cells ? put(cells, 'spreading') : whyNot(text, called, 'That can’t be spread over the months ahead. Type a total for the whole year.');
    }
    const column = canType(r, c);
    if (!column) return null;
    const e = read(r, column, text);
    if (e === undefined) return whyNot(text, called, 'Type a number, a sum such as =12*85, or: last year, last month, average 12.');
    return put([{ when: r.when, key: column.key, entry: e }], 'typing');
  };
  /** What a cell is called in a formula that is typed into another one. Only a year's own row has all of it. */
  const refer = (from: Cell, to: Cell): string | null => {
    const [r, there] = [rows[from.row], rows[to.row]];
    const other = columns[to.col].from;
    // A year of another table isn't always everything in it added up, so only its months go into a formula.
    if (other) return other.formula && r.is === 'month' && there.is === 'month' ? calledIn({ when: r.when, key: columns[from.col].key }, { when: there.when, key: other.formula }, called) : null;
    return there.is === (r.is === 'month' ? 'month' : 'year') ? calledIn({ when: r.when, key: columns[from.col].key }, { when: there.when, key: columns[to.col].key }, called) : null;
  };
  const contentOf = (r: TableRow, c: TableColumn): Entry | null => {
    const column = canType(r, c);
    if (column?.holds === 'words') return book.words[r.when]?.[c.key] ?? null;
    const v = cellAt(book, figures, r, c);
    if (c.from && c.from.as !== 'money') return v ?? null;
    const parts = c.measure?.as === 'share' ? 1000 : 100;
    return (column && entryAt(book, column, r.when, figures.over)) ?? (v === undefined ? null : Math.round(v * parts) / parts);
  };
  const copyOf = (r: TableRow, c: TableColumn): string => {
    if (c.words) return (book.words[r.when]?.[c.key] ?? '').replace(/\s+/g, ' ');
    const v = cellAt(book, figures, r, c);
    if (c.from) return borrowedCopy(c.from, v);
    if (c.measure) return v === undefined ? '' : c.measure.as === 'share' ? `${Math.round(v * 1000) / 10}%` : String(Math.round(v * 100) / 100);
    return String(Math.round((v ?? 0) * 100) / 100);
  };
  // A year's total between the months is passed over.
  const cells: Cells<TableRow, TableColumn, Entry> = {
    rows, columns, contentOf, kindOf: (r) => r.is, canType: (r, c) => !!canType(r, c), textOf: copyOf, read: (text, r, c) => read(r, canType(r, c)!, text),
  };
  const does = editing({
    cells, copied,
    hasSome: (r, c) => r.is === 'budget' || contentOf(r, c) !== null,
    put: (filled, did) => put(filled.map(({ r, c, entry }) => ({ when: r.when, key: c.key, entry })), did),
    tell: (problem) => session.tell(problem, { bad: true }),
  });
  const onOpen = (at: Cell) => {
    const r = rows[at.row];
    const c = columns[at.col];
    if (r.is === 'year') years.turn(r.when);
    else if (r.is === 'month' && !r.ahead && !c.measure && !c.from && !byKey.get(c.key)?.holds) setOpen({ column: c, when: r.when });
  };
  /** Whether what this figure is about has columns on Breakdowns. */
  const isBrokenDown = (r: TableRow, c: TableColumn) => (r.is === 'month' || r.is === 'year') && plan.some((p) => p.detail && p.under === c.key && !hidden.has(p.key));
  /** What a right click on a cell offers. What there is to see of a figure is in a window of its own. */
  const onMenu = (at: Cell, x: number, y: number) => {
    const [r, c] = [rows[at.row], columns[at.col]];
    if (!r || !c || c.words || r.is === 'now') return;
    const other = c.from;
    if (other) {
      if (r.is === 'month' || r.is === 'year') menu.current!.openAt(x, y, [[{ name: `Go to it in ${TABLES[other.from]}`, hint: 'Where it can be changed', go: () => toTable(other.from, { when: r.when, key: other.own }) }]]);
      return;
    }
    const isFigure = (r.is === 'month' || r.is === 'year') && !c.measure;
    const b = isFigure ? behind(book, figures, c.key, monthsBehind(figures, r.when)) : null;
    const hasSome = !!b && b.parts.length + b.own.length > 0;
    const isAhead = timeOf(figures, r) === 'ahead';
    const hint = b?.rows
      ? `${plural(b.rows, 'row')}${isAhead ? ' so far' : ''}`
      : hasSome
        ? 'None, but it shows where the figure is from'
        : c.measure
          ? 'Worked out from other columns'
          : !isFigure
            ? 'A budget has none'
            : isAhead
              ? 'A forecast has none yet'
              : 'There are none';
    menu.current!.openAt(x, y, [
      [
        { name: 'Show the rows from your statements', hint, go: hasSome ? () => setOpen({ column: c, when: r.when }) : undefined },
        ...(isBrokenDown(r, c) ? [{ name: 'See what’s behind it', hint: 'On Breakdowns', go: () => toTable('breakdowns', { when: r.when, key: c.key }) }] : []),
      ],
    ]);
  };

  // ---- shaping the plan ----
  const heading = (h: Heading) => {
    const b = blocks.find((x) => x.key === h.band);
    if (!b) shapeColumn(columns[h.col]);
    else if (isGroup(b) || b.key === MEASURES || b.key === TYPES) shapeColumn(b.columns[0]);
  };
  const dropPlace = (h: Heading, col: number, right: boolean) => {
    const c = columns[h.col];
    if (col < fixed && h.band === undefined) return dropFixed(columns, fixed, h.col, col, right, kept, (kept) => setView({ kept }));
    if (h.col < fixed) return null;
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
    const group = c?.holds === 'total' ? (heads.has(c.key) || isGroup(blocks[columns[chosen.at.col].block]) ? c.key : undefined) : c?.under;
    setShaping({ is: 'column', subject: { key: null, name: '', under: group, ...(c && c.holds !== 'total' ? { after: c.key } : {}), income: c?.income && !group } });
  };
  const more = yearAfter({ book: state.book, figures, session, byYear, hint: 'Goes on like the year before it, with the same rules and figures', goTo: (row) => goTo({ row }, 'well') });
  const adds = [
    { is: 'column', name: 'Category or group…', hint: 'A new column for bank rows and forecasts', add: addCategory },
    ...(spendingTotal(plan)
      ? [
          { is: 'type', name: 'Expense type…', hint: 'Such as needs or wants, over all groups', add: () => setShaping({ is: 'types', isNew: true }) },
          { is: 'measure', name: 'Percentage or average…', hint: 'Of any total, group or category', add: () => setShaping({ is: 'measures', isNew: true }) },
        ]
      : []),
    borrowing('planning', () => setShaping({ is: 'borrowed' })),
    more.inMenu,
  ];

  const at = { row: rows[chosen.at.row], column: columns[chosen.at.col] };
  const picked = cellsIn(cells, chosen).flatMap(({ r, c }) => (c.words || c.measure?.as === 'share' || (c.from && c.from.as !== 'money') ? [] : (cellAt(book, figures, r, c) ?? [])));
  const later = rows.slice(chosen.at.row + 1).filter((r) => r.is === 'month' && r.ahead);
  /** The chosen cell stays in view when other columns come beside it. */
  const changeView = (v: Partial<View>) => {
    setView(v);
    stay();
  };
  const closeShaping = () => {
    setShaping(null);
    grid.current?.focus();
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
    goTo({ key });
  };

  return (
    <div className="screen planning">
      <header className="screen-head">
        <h1>Planning</h1>
        <TableTools
          view={view}
          onView={changeView}
          years={years}
          onNow={goBack}
          ticks={[yearTick('Year totals', view, changeView), { name: 'Budgets', isOn: view.budgets, onTurn: (budgets) => changeView({ budgets }) }, graphs.tick]}
          hidden={away}
          hides="Columns with nothing in them for a year"
          adds={adds}
          more={
            !tries.isOpen && (
              <button onClick={tries.open} title="See what a change does, without changing your plan">
                Try things out{tries.all.length > 0 && ` (${tries.all.length})`}
              </button>
            )
          }
        >
          <Choice label="Columns" all={COLUMNS} value={view.columns} onChoose={(columns) => changeView({ columns, folded: undefined })} />
        </TableTools>
      </header>
      {book.google && !book.google.plan && (
        <p className="card notice">
          This master file is from an earlier version of the tool. Load a fresh copy of your Google sheet once, and your groups, budgets and forecast rules are here too.
          <button className="primary" onClick={toGoogle}>
            Load a copy
          </button>
        </p>
      )}
      {at.column.from ? (
        <BorrowedBar book={book} figures={figures} row={at.row} column={at.column.from} sum={picked.length > 1 ? sumText(picked, money) : undefined} onColumn={() => shapeColumn(at.column)} go={toTable} />
      ) : (
        <CellBar
          key={`${at.row.is} ${at.row.when} ${at.column.key}`}
          box={bar}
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
          onBreakdown={isBrokenDown(at.row, at.column) ? () => toTable('breakdowns', { when: at.row.when, key: at.column.key }) : undefined}
          onColumn={() => shapeColumn(at.column)}
        />
      )}
      <Beside onHide={graphs.hide} graphs={graphs.isOn && <PlanningGraphs book={book} figures={figures} column={at.column.key} when={at.row.when} share={at.column.measure?.as === 'share' ? at.column.measure.of : undefined} />}>
        <Grid
          ref={grid}
          label="Planning"
          size={view.size}
          headWidth={Math.round(HEAD * view.size)}
          bands={bands}
          columns={gridColumns}
          fixed={fixed}
          rows={gridRows}
          after={more.below}
          foot={foot}
          cell={cell}
          footCell={footCell}
          selection={chosen}
          onSelect={choose}
          entry={entry}
          onType={onType}
          refer={refer}
          onPoint={(c) => {
            const name = refer(chosen.at, c);
            return !!name && !!bar.current?.take(name);
          }}
          {...does}
          onOpen={onOpen}
          canDrag={(h) => (h.col < fixed ? h.band === undefined && fixed > 1 : canDrag(plan, blocks, h.col, h.band !== undefined))}
          dropPlace={dropPlace}
          onHeading={heading}
          onMenu={onMenu}
        />
      </Beside>
      {tries.isOpen && <PlanTriesBand tries={tries} plan={state.book} figures={ownFigures} />}
      <footer className="key small muted">
        <span className="swatch past" /> from your bank rows
        <span className="swatch ahead" /> forecast
        <span className="typed">123</span> typed in
        {tries.cells.size > 0 && (
          <>
            <span className="swatch tried" /> being tried out
          </>
        )}
        {isMarked && (
          <>
            <NotYet />
          </>
        )}
        <SizeButtons size={view.size} onSize={(size) => setView({ size })} />
        <MenuAt ref={menu} id="planning-cell" />
      </footer>
      {open && <RowsDialog book={book} column={open.column} when={open.when} inTable names={names} onChoose={(id, c) => session.choose(id, c)} onSplit={(id, parts) => session.split(id, parts)} onClose={() => (setOpen(null), grid.current?.focus())} />}
      {shaping?.is === 'column' && <PlanDialog book={book} figures={figures} hidden={hidden} subject={shaping.subject} onDo={change} onClose={closeShaping} />}
      {shaping?.is === 'types' && <TypesDialog book={book} figures={figures} hidden={hidden} isNew={shaping.isNew} onDo={(changes, label, toast) => session.shape(changes, label, toast)} onClose={closeShaping} />}
      {shaping?.is === 'borrowed' && <BorrowDialog book={book} figures={figures} into="planning" kept={kept} onKeep={(kept) => setView({ kept })} onClose={closeShaping} />}
      {shaping?.is === 'measures' && <MeasuresDialog book={book} figures={figures} hidden={hidden} isNew={shaping.isNew} onDo={(how, label, toast) => session.plan(how, label, toast)} onClose={closeShaping} />}
    </div>
  );
}

const shown = (v: number, c: TableColumn) => (c.from ? borrowedText(c.from, v) : c.measure?.as === 'share' ? percent(v) : whole(v));

/** A figure as the table shows it. Nothing at all stays blank, so that the figures stand out. */
function tidy(v: number | undefined, c: TableColumn, isTyped: boolean): GridText {
  if (c.from) return borrowedCell(c.from, v);
  const least = c.measure?.as === 'share' ? 0.0005 : 0.5;
  if (v === undefined || (Math.abs(v) < least / 100 && !isTyped)) return { text: '' };
  return { text: shown(v, c), className: c.total && v < -least ? 'minus' : undefined };
}

function textOf(book: Book, f: Figures, r: TableRow, c: TableColumn, column: PlanColumn | undefined, tried: ReadonlySet<string>): GridText {
  const isTried = (r.is === 'month' || r.is === 'budget') && tried.has(`${r.when} ${c.key}`);
  const isChanged = !isTried && (r.is === 'month' || r.is === 'budget') && isForGoogle(book, r.when, c.key);
  if (c.words) {
    const text = r.is === 'month' ? (book.words[r.when]?.[c.key] ?? '') : '';
    return { text, title: text || undefined, className: isTried ? 'tried' : isChanged ? 'changed' : undefined };
  }
  const v = cellAt(book, f, r, c);
  if (c.from) return borrowedCell(c.from, v);
  if (r.is === 'left') return { text: v === undefined ? '' : whole(v), className: v === undefined || Math.abs(v) < 0.5 ? undefined : v < 0 ? 'minus' : 'plus' };
  const e = column && r.is !== 'year' ? entryAt(book, column, r.when, f.over) : null;
  const isTyped = e !== null && !looksBack(e) && !(c.total && r.is === 'month');
  const t = tidy(v, c, isTyped);
  return { ...t, className: [t.className, isTyped && 'typed', isChanged && 'changed', isTried && 'tried'].filter(Boolean).join(' ') || undefined };
}
