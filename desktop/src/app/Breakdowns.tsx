import { useCallback, useMemo, useRef, useState } from 'react';
import type { Book, Detail } from '../model/book';
import { borrowedIn, type Table } from '../model/borrowed';
import { monthLabel, monthOf } from '../model/dates';
import { misfit, readDetail, writeDetail } from '../model/detailEntry';
import { detailAt, detailBlocks, detailColour, detailOver, goingOn, isWorkedOut, type DetailColumn } from '../model/detailTable';
import { looksBack, type Entry } from '../model/entry';
import { figuresOf, type Figures } from '../model/figures';
import { namesOf } from '../model/names';
import { dropDetail } from '../model/planDrop';
import type { CellEntry } from '../model/planEdit';
import { hiddenColumns, withShown } from '../model/planHide';
import { KEPT, lastTwelve, nextTwelve, rowsFrom, timeOf, type TableRow } from '../model/planTable';
import { isForGoogle } from '../model/planToGoogle';
import { shape } from '../model/shape';
import { yearAfter } from './addYear';
import { Bar, sumText } from './Bar';
import { BorrowDialog, borrowedTitle, BorrowedBar, borrowing, FromTable, roomFor } from './Borrowed';
import { borrowedCell, borrowedCopy } from './borrowedWords';
import { cellsIn, DONE, editing, type Cells, type Copied, type Did } from './blockEdit';
import { useChosen, type Place } from './chosen';
import { DetailDialog, type DetailSubject } from './DetailDialog';
import { detailSays, detailText } from './detailWords';
import type { EntryBoxHandle } from './EntryBox';
import { dropFixed, FIXED_HINT, pinFor } from './fixed';
import { inDigits, plural } from './format';
import { calledIn, whyNot } from './formulaWords';
import { Grid, type Cell, type GridHandle, type GridText, type Heading } from './Grid';
import { hiding, whyHidden } from './PlanDialog';
import type { Session, State } from './session';
import { HeadTools, shortMonth, SizeButtons, TableTools, YearHead, yearTick } from './TableTools';
import { breakable, readOver, showing, USUAL, useSaved, useYears, widthFor, widthOfText, type TableView } from './tableView';
import { NotYet } from './parts';

interface View extends TableView {
  /** The blocks that are folded to the plan's own figure. */
  folded: string[];
  /** The columns that stay beside the months. */
  kept: string[];
}

const readView = readOver<View>({ ...USUAL, folded: [], kept: [] });
const HEAD = 112;

interface Props {
  state: State;
  session: Session;
  toGoogle: () => void;
  /** The cell to open on, when you come from the plan. */
  first?: Place;
  /** Goes to a cell of another table. */
  toTable: (table: Table, at: Place) => void;
}

/** What is behind the plan's figures: the readings and prices of a bill, or what something is made up of. */
export function Breakdowns({ state, session, toGoogle, first, toTable }: Props) {
  const { book } = state;
  const { plan } = book;
  const figures = useMemo(() => figuresOf(book), [book]);
  /** What formulas call the columns. */
  const called = useMemo(() => namesOf(book), [book]);
  const [view, setView] = useSaved('breakdowns view', readView, first && ((v) => ({ ...showing(v, first.when, figures.over), folded: v.folded.filter((k) => k !== first.key && k !== plan.find((c) => c.key === first.key)?.under) })));
  const grid = useRef<GridHandle>(null);
  const bar = useRef<EntryBoxHandle>(null);
  const copied = useRef<Copied<Entry> | null>(null);
  /** What the window that is open is about. */
  const [setting, setSetting] = useState<DetailSubject | null>(null);
  const [isBorrowing, setBorrowing] = useState(false);

  // ---- what is in view ----
  const years = useYears(figures, view, setView);
  const { from, folded: foldedYears, haveRows: totals } = years;
  const byYear = view.rows === 'years';
  const rows = useMemo(() => rowsFrom(book, figures, { from, folded: foldedYears, totals, budgets: false }), [book, figures, from, foldedYears, totals]);
  const hidden = useMemo(() => hiddenColumns(book, figures), [book, figures]);
  /** The fixed columns that come from another table. */
  const borrowed = useMemo(() => borrowedIn(view.kept, book, figures), [view.kept, book, figures]);
  const blocks = useMemo(() => detailBlocks(book, { folded: new Set(view.folded), hidden, all: view.hidden, kept: view.kept, borrowed }), [book, view.folded, view.hidden, hidden, view.kept, borrowed]);
  const fixed = blocks[0]?.key === KEPT ? blocks[0].columns.length : 0;
  const columns = useMemo(() => blocks.flatMap((b) => b.columns), [blocks]);
  /** The hidden ones as well, and those in blocks that are folded. */
  const every = useMemo(() => {
    const seen = new Map(columns.map((c) => [c.key, c]));
    return [...columns.filter((c) => c.from), ...detailBlocks(book, { folded: new Set(), hidden, all: true }).flatMap((b) => b.columns.map((c) => seen.get(c.key) ?? c))];
  }, [book, hidden, columns]);
  const byKey = useMemo(() => new Map(plan.map((c) => [c.key, c])), [plan]);
  const away = plan.filter((c) => c.detail && hidden.has(c.key)).length;
  const isMarked = useMemo(() => plan.some((c) => c.detail && Object.keys(book.changed).some((when) => isForGoogle(book, when, c.key))), [book, plan]);
  const texts = useMemo(() => rows.map((r) => columns.map((c) => textOf(book, figures, r, c))), [rows, columns, book, figures]);
  const twelve = useMemo(() => [lastTwelve(figures), nextTwelve(figures)].map((months) => columns.map((c): GridText => (c.from ? borrowedCell(c.from, detailOver(figures, months, c)) : { text: c.words ? '' : detailText(detailOver(figures, months, c), c) }))), [figures, columns]);
  const cell = useCallback((r: number, i: number) => texts[r][i], [texts]);
  const footCell = useCallback((r: number, i: number) => twelve[r][i], [twelve]);

  const toggle = (key: string) => setView({ folded: view.folded.includes(key) ? view.folded.filter((k) => k !== key) : [...view.folded, key] });
  const showColumn = (c: DetailColumn, isShown: boolean) => session.plan((b) => withShown(b, figuresOf(b), c.key, isShown), ...hiding(c.name, isShown));
  const setColumn = (c: DetailColumn) => (c.from ? setBorrowing(true) : c.detail && setSetting({ column: byKey.get(c.key)!, under: byKey.get(c.key)!.under }));
  const gridColumns = useMemo(
    () =>
      blocks.flatMap((b, n) =>
        b.columns.map((c, i) => {
          const at = columns.indexOf(c);
          const alone = b.columns.length === 1 ? widthOfText(b.name, true) + (b.folds ? 40 : 20) : 0;
          const width = Math.max(alone, roomFor(c.from).least, widthFor(c.heading, { bold: c.from ? c.total : !c.detail, folds: c.open !== undefined, lines: roomFor(c.from).lines }, [...texts, ...twelve].map((line) => line[at].text)));
          return {
            key: c.key,
            width: Math.ceil((c.words ? Math.min(150, width) : width) * view.size),
            words: c.words,
            className: ['cell', c.colour ?? detailColour(blocks, n), (c.from ? c.total : !c.detail) ? 'total' : '', c.words ? 'words' : '', c.hidden ? 'away' : '', i ? '' : 'first'].filter(Boolean).join(' '),
            title: c.from ? borrowedTitle(c.from) : c.detail ? `${c.name}${c.hidden ? `. ${whyHidden(book, figures, c.key, c.hidden)}` : ''}` : `${c.name}, as it is in Planning`,
            head: (
              <>
                {c.open !== undefined && (
                  <button className="turn" aria-expanded={c.open} aria-label={`${c.open ? 'Fold' : 'Open'} ${c.name}`} onClick={(e) => (e.stopPropagation(), toggle(c.key))}>
                    {c.open ? '▾' : '▸'}
                  </button>
                )}
                <span>
                  {breakable(c.heading)}
                  {c.from && <FromTable of={c.from} />}
                </span>
                <HeadTools
                  name={c.name}
                  isHidden={!!c.hidden}
                  keeping={pinFor(view.kept, c.key, (kept) => setView({ kept }))}
                  onShow={c.detail && ((isShown) => showColumn(c, isShown))}
                  onChange={c.detail || c.from ? () => setColumn(c) : undefined}
                  changeHint={c.from ? 'Choose columns from other tables' : 'Change its name, or how it is written'}
                />
              </>
            ),
          };
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blocks, columns, texts, twelve, view.size, view.folded],
  );
  const bands = blocks.map((b, n) => ({
    key: b.key,
    columns: b.columns.length,
    className: `band ${detailColour(blocks, n)}`,
    head: b.folds ? (
      <button aria-expanded={b.open} title={`${b.open ? 'Fold' : 'Open'} ${b.name}`} onClick={() => toggle(b.key)}>
        <span aria-hidden="true">{b.open ? '▾' : '▸'}</span> {b.name}
      </button>
    ) : (
      <span title={b.key === KEPT ? FIXED_HINT : undefined}>{b.name}</span>
    ),
  }));

  const thisMonth = monthOf(session.today());
  const gridRows = useMemo(
    () =>
      rows.map((r) => {
        if (r.is === 'now') return { key: 'now', className: 'now', line: true, head: 'Forecasts from here on' };
        return {
          key: `${r.is} ${r.when}`,
          className: `${r.is} ${timeOf(figures, r)}`,
          head:
            r.is === 'month' ? (
              <>
                {shortMonth(r.when)}
                {r.when === thisMonth && <span className="now-mark">now</span>}
              </>
            ) : (
              <YearHead year={r.when} isFolded={foldedYears.has(r.when)} onTurn={() => years.turn(r.when)} />
            ),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, foldedYears, view.turned, figures, thisMonth],
  );
  const foot = [
    { key: 'last', className: 'year past', head: 'Last 12', title: 'The last 12 months that are over' },
    { key: 'next', className: 'year ahead', head: 'Next 12', title: 'The next 12 months' },
  ];

  // It opens on the first month ahead, whose bills are the next ones to type in.
  const nextMonth = nextTwelve(figures)[0] ?? '';
  const now = rows.findIndex((r) => (r.is === 'month' ? r.when === nextMonth : r.is === 'year' && r.when === nextMonth.slice(0, 4)));
  const { chosen, choose, stay, goTo, goBack } = useChosen({
    grid, rows, columns,
    start: { row: now < 0 ? Math.max(0, rows.length - 1) : now, col: Math.max(0, columns.findIndex((c, i) => i >= fixed && c.detail)) },
    again: [from, view.rows, view.size],
    first,
    // What folded away is behind the plan's own figure.
    headOf: (key) => (byKey.get(key)?.detail ? byKey.get(key)!.under : undefined),
  });
  const dialog = setting && (
    <DetailDialog
      book={book}
      figures={figures}
      hidden={hidden}
      subject={setting}
      onDo={(changes, label, toast, key, isShown) => {
        session.plan(
          (b) => {
            const next = shape(b, changes);
            return isShown === undefined ? next : withShown(next, figuresOf(next), key, isShown);
          },
          label,
          toast,
        );
        goTo({ key });
      }}
      onClose={() => {
        setSetting(null);
        grid.current?.focus();
      }}
    />
  );

  if (!rows.length || !columns.length) {
    return (
      <div className="screen">
        <header className="screen-head">
          <h1>Breakdowns</h1>
        </header>
        <div className="card empty">
          <p>What is behind the figures in Planning goes here: the meter readings, the units and the prices of a bill, or the kinds of things that you bought.</p>
          <p>{away ? 'You hid every column that there is.' : 'Your Google sheet may have such columns already, so load a fresh copy of it first.'}</p>
          <div className="actions">
            <button className="primary" onClick={away ? () => setView({ hidden: true }) : toGoogle}>
              {away ? 'Show the hidden columns' : 'Load a copy'}
            </button>
            {rows.length > 0 && <button onClick={() => setSetting({ column: null })}>Add a column</button>}
          </div>
        </div>
        {dialog}
      </div>
    );
  }

  // ---- typing, copying, filling ----
  const canType = (r: TableRow, c: DetailColumn) => r.is === 'month' && !!c.detail;
  const entryIn = (r: TableRow, c: DetailColumn): Entry | null => (c.words ? book.words : book.entered)[r.when]?.[c.key] ?? null;
  const read = (text: string, c: DetailColumn): Entry | null | undefined => (c.words ? text.trim() || null : readDetail(text, c.detail!, called));
  /** Says why when it can't be done. While something is typed, the box itself shows that. */
  const put = (cells: CellEntry[], did: Did, left = 0): string | null => {
    if (!cells.length) {
      if (left) session.tell('What you pasted only goes into cells that are worked out, so nothing changed.');
      return null;
    }
    const what = cells.length > 1 ? plural(cells.length, 'cell') : `${byKey.get(cells[0].key)!.name}, ${monthLabel(cells[0].when)}`;
    const rest = left ? `, and left the ${left === 1 ? 'one that is' : `${left} that are`} worked out` : '';
    const problem = session.enter([...cells, ...goingOn(book, cells)], `${did} ${what}`, cells.length > 1 || rest ? `${DONE[did]} ${what}${rest}.` : undefined);
    if (problem && did !== 'typing') session.tell(problem, { bad: true });
    return problem;
  };
  const entry = (at: Cell): string | null => {
    const [r, c] = [rows[at.row], columns[at.col]];
    if (!canType(r, c)) return null;
    const e = entryIn(r, c);
    return c.words ? String(e ?? '') : writeDetail(e ?? figures.at(r.when, c.key), c.detail!, called);
  };
  const onType = (at: Cell, text: string): string | null => {
    const [r, c] = [rows[at.row], columns[at.col]];
    if (text === entry(at) || !canType(r, c)) return null;
    const e = read(text, c);
    if (e === undefined) return whyNot(text, called, 'Type a number, or a sum with other columns in it: type = and click on their cells.');
    return put([{ when: r.when, key: c.key, entry: e }], 'typing');
  };
  /** What a cell is called in a formula that is typed into another one. */
  const refer = (from: Cell, to: Cell): string | null => {
    const c = columns[to.col];
    const key = c.from ? c.from.formula : c.key;
    return key && rows[to.row].is === 'month' ? calledIn({ when: rows[from.row].when, key: columns[from.col].key }, { when: rows[to.row].when, key }, called) : null;
  };
  const cells: Cells<TableRow, DetailColumn, Entry> = {
    rows, columns, canType,
    kindOf: (r) => r.is,
    read: (text, _, c) => read(text, c),
    contentOf: (r, c) => (canType(r, c) ? entryIn(r, c) : null) ?? (c.words ? null : (detailAt(figures, r, c) ?? null)),
    textOf: (r, c) => {
      if (c.words) return String((r.is === 'month' && entryIn(r, c)) || '').replace(/\s+/g, ' ');
      const n = detailAt(figures, r, c);
      if (c.from) return borrowedCopy(c.from, n);
      return n === undefined ? '' : c.detail?.sign === '%' ? `${Number((n * 100).toFixed(4))}%` : String(Number(n.toFixed(c.detail ? 6 : 2)));
    },
    outside: { every, isWorkedOut: (r, c) => canType(r, c) && isWorkedOut(book, c.key, r.when), misfit: (text, r, c) => misfit(figures, c, r.when, text, called) },
  };
  const does = editing({
    cells, copied,
    hasSome: (r, c) => entryIn(r, c) !== null || figures.at(r.when, c.key) !== undefined,
    put: (filled, did, left) => put(filled.map(({ r, c, entry }) => ({ when: r.when, key: c.key, entry })), did, left),
    tell: (problem) => session.tell(problem, { bad: true }),
  });

  // ---- shaping ----
  const dropPlace = (h: Heading, col: number, right: boolean) => {
    if (col < fixed) return dropFixed(columns, fixed, h.col, col, right, view.kept, (kept) => setView({ kept }));
    if (h.col < fixed || !columns[h.col].detail) return null;
    const { name, block } = columns[h.col];
    const d = dropDetail(plan, blocks, h.col, col, right);
    const to = blocks[columns[col].block];
    return d && { line: d.line, label: `${name}: ${d.label[0].toLowerCase()}${d.label.slice(1)}`, drop: () => d.change && session.shape([d.change], `moving ${name}`, blocks[block] === to ? undefined : `Moved ${name} to ${to.name}.`) };
  };
  const at = { row: rows[chosen.at.row], column: columns[chosen.at.col] };
  /** The column of the plan that the chosen one says more about. */
  const about = at.column.detail ? byKey.get(at.column.key)?.under : at.column.key;
  const more = yearAfter({ book, figures, session, byYear, hint: 'In Planning as well, going on like the year before it', goTo: (row) => goTo({ row }, 'well') });
  const adds = [
    { is: 'column', name: 'Column…', hint: 'A reading, a price, or a part of what you pay', add: () => setSetting({ column: null, ...(about && byKey.has(about) ? { under: about } : {}), ...(at.column.detail ? { after: at.column.key } : {}) }) },
    borrowing('breakdowns', () => setBorrowing(true)),
    more.inMenu,
  ];

  // ---- the line above the table ----
  const said = at.column.from ? { says: '' } : detailSays(book, figures, at.row, at.column);
  const isAhead = at.row.is === 'month' && at.row.ahead;
  const own = canType(at.row, at.column) ? entryIn(at.row, at.column) : null;
  const later = isAhead ? rows.slice(chosen.at.row + 1).filter((r) => r.is === 'month') : [];
  const picked = cellsIn(cells, chosen).flatMap(({ r, c }) => {
    const n = c.words ? undefined : detailAt(figures, r, c);
    return n === undefined ? [] : [{ n, how: howOf(c) }];
  });
  /** Figures of different kinds, such as units and dollars, have no sum. */
  const how = picked.length > 1 && picked.every((p) => p.how.sign === picked[0].how.sign && p.how.sign !== '%') ? { sign: picked[0].how.sign, digits: Math.max(...picked.map((p) => p.how.digits)) } : null;
  /** The chosen cell stays in view when other columns come beside it. */
  const changeView = (v: Partial<View>) => {
    setView(v);
    stay();
  };

  return (
    <div className="screen planning breakdowns">
      <header className="screen-head">
        <h1>Breakdowns</h1>
        <TableTools view={view} onView={changeView} years={years} onNow={goBack} ticks={[yearTick('Year totals', view, changeView)]} hidden={away} hides="Columns with nothing in them for a year" adds={adds}>
          {null}
        </TableTools>
      </header>
      {at.column.from ? (
        <BorrowedBar book={book} figures={figures} row={at.row} column={at.column.from} sum={how ? sumText(picked.map((p) => p.n), (n) => inDigits(n, how)) : undefined} onColumn={() => setBorrowing(true)} go={toTable} />
      ) : (
        <Bar
          ref={bar}
          key={`${at.row.is} ${at.row.when} ${at.column.key}`}
          name={at.column.name}
          onColumn={at.column.detail ? () => setColumn(at.column) : undefined}
          where={at.row.is === 'month' ? `${monthLabel(at.row.when)}${isAhead ? ', forecast' : ''}` : at.row.when}
          text={entry(chosen.at)}
          onType={(text) => onType(chosen.at, text)}
          onDone={() => grid.current?.focus()}
          figure={said.figure}
          says={said.says}
          more={how && sumText(picked.map((p) => p.n), (n) => inDigits(n, how))}
          link={at.column.detail ? undefined : { text: 'Go to it in Planning', go: () => toTable('planning', { when: at.row.when, key: at.column.key }) }}
        >
          {(send) =>
            isAhead && !!at.column.detail && !at.column.words && (
              <span className="ways">
                <button onClick={() => send('=last month')}>Same as last month</button>
                <button onClick={() => send('=last year')}>Same as last year</button>
                {later.length > 0 && own !== null && (
                  <button
                    onClick={() => {
                      put(later.map((r) => ({ when: r.when, key: at.column.key, entry: own })), 'filling');
                      grid.current?.focus();
                    }}
                    title="Fills every later month of this column with what is in this cell"
                  >
                    Same in later months
                  </button>
                )}
              </span>
            )
          }
        </Bar>
      )}
      <Grid
        ref={grid}
        label="Breakdowns"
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
        onOpen={(c) => rows[c.row].is === 'year' && years.turn(rows[c.row].when)}
        canDrag={(h) => h.band === undefined && (h.col < fixed ? fixed > 1 : fixed > 0 || !!columns[h.col].detail)}
        dropPlace={dropPlace}
        onHeading={(h) => h.band === undefined && setColumn(columns[h.col])}
      />
      <footer className="key small muted">
        <span className="swatch past" /> months that are over
        <span className="swatch ahead" /> forecast
        <span className="typed">123</span> typed in
        <span className="worked-out">123</span> worked out
        {isMarked && (
          <>
            <NotYet />
          </>
        )}
        <SizeButtons size={view.size} onSize={(size) => setView({ size })} />
      </footer>
      {dialog}
      {isBorrowing && <BorrowDialog book={book} figures={figures} into="breakdowns" kept={view.kept} onKeep={(kept) => setView({ kept })} onClose={() => (setBorrowing(false), grid.current?.focus())} />}
    </div>
  );
}

/** How a figure is written, to see which ones can be added up. */
const howOf = ({ detail, from }: DetailColumn): Pick<Detail, 'sign' | 'digits'> =>
  detail ?? (from?.as === 'percent' ? { sign: '%', digits: 1 } : from?.as === 'rate' ? { digits: 4 } : from && typeof from.as !== 'string' ? from.as : { sign: '$', digits: 2 });

function textOf(book: Book, f: Figures, r: TableRow, c: DetailColumn): GridText {
  const isOwn = r.is === 'month' && !!c.detail;
  const mark = isOwn && isForGoogle(book, r.when, c.key) ? 'changed' : undefined;
  if (c.words) {
    const text = isOwn ? (book.words[r.when]?.[c.key] ?? '') : '';
    return { text, title: text || undefined, className: mark };
  }
  const n = detailAt(f, r, c);
  if (c.from) return borrowedCell(c.from, n);
  const e = isOwn ? book.entered[r.when]?.[c.key] : undefined;
  const isTyped = e !== undefined && !looksBack(e);
  // Nothing at all stays blank, so that the figures stand out.
  if (n === undefined || (Math.abs(n) < (c.detail ? 1e-7 : 0.005) && !isTyped)) return { text: '', className: mark };
  return { text: detailText(n, c), className: [isTyped && 'typed', mark].filter(Boolean).join(' ') || undefined };
}
