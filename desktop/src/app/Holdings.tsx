import { useCallback, useMemo, useRef, useState } from 'react';
import type { Book } from '../model/book';
import { borrowedIn, type Table } from '../model/borrowed';
import { addMonths, dateLabel, monthOf, monthShort } from '../model/dates';
import { writeEntry, type Entry } from '../model/entry';
import { figuresOf } from '../model/figures';
import { canType, GROWTH, hiddenHoldings, isHolding, isMissed, readGrowth, withHoldingShown, worthAt, writeGrowth, type WorthCell } from '../model/holdingEdit';
import { isCounted, worthsOf, type Holding, type Worths } from '../model/holdings';
import { columnId, holdingBlocks, holdingColour, keyIn, SHOWS, spanOf, WEALTH, type HoldingColumn, type Show, type Summary } from '../model/holdingsTable';
import { isWorthForGoogle } from '../model/holdingsToGoogle';
import { KEPT, rowsFrom, timeOf } from '../model/planTable';
import { isPriced, pricedAt } from '../model/priced';
import { catKey } from '../model/text';
import { readWorth } from '../model/worthEntry';
import { yearAfter } from './addYear';
import { Bar, sumText } from './Bar';
import { BorrowDialog, borrowedTitle, BorrowedBar, borrowing, FromTable, roomFor } from './Borrowed';
import { borrowedCell, borrowedCopy } from './borrowedWords';
import { cellsIn, DONE, editing, type Cells, type Copied, type Did } from './blockEdit';
import { useChosen, type Place } from './chosen';
import { dropFixed, FIXED_HINT, pinFor } from './fixed';
import { list, money, plural } from './format';
import { Beside, HistoryGraph, OnTrackGraph, ReturnGraph, useGraphs, useOnTrack } from './Graphs';
import { Grid, type Cell, type GridColumn, type GridGroup, type GridHandle, type GridText } from './Grid';
import { hidingIt, HoldingDialog, whyAway } from './HoldingDialog';
import { BOTTOM, figureOf, figureText, holdingSays, isBottom, THIN, timeText, type Row } from './holdingWords';
import type { Session, State } from './session';
import { SharesDialog } from './SharesDialog';
import { Choices, HeadTools, shortMonth, SizeButtons, TableTools, YearHead, yearTick } from './TableTools';
import { breakable, readOver, showing, USUAL, useSaved, useYears, widthFor, widthOfText, type TableView } from './tableView';
import { NotYet } from './parts';

const SHOW: Record<Show, string> = { worth: 'Value', paid: 'Paid in', gain: 'Gain', rate: 'Return' };

interface View extends TableView {
  /** The figures that stand side by side. Before 0.13.0 it was a single one. */
  show: Show[];
  /** The blocks that are folded to their total. */
  folded: string[];
  /** What stays beside the months, by key. */
  kept: string[];
}

const read = readOver<View>({ ...USUAL, show: ['worth'], folded: [], kept: [] });
const readView = (saved: string | null): View => {
  const view = read(saved);
  const show = SHOWS.filter((s) => [view.show].flat().includes(s));
  return { ...view, show: show.length ? show : ['worth'] };
};
/** What a column says about a holding, when more than one does. What only a kind as a whole has says it in its name. */
const figureName = (c: HoldingColumn) => (c.is !== 'one' && c.is !== 'total' ? '' : c.show === 'rate' && c.earns === 'costs' ? 'Cost' : SHOW[c.show]);

const HEAD = 158;
const FOOT = (Object.keys(BOTTOM) as Summary[]).map((is) => ({ is, when: is === 'expected' ? GROWTH : '' }));

interface Props {
  state: State;
  session: Session;
  toGoogle: () => void;
  toWorkbook: (key: string) => void;
  /** The cell to open on, when you come from another table. Its key is a column's own id. */
  first?: Place;
  /** Goes to a cell of another table. */
  toTable: (table: Table, at: Place) => void;
}

/** The view with this cell in it as well. */
function withPlace(view: View, { when, key }: Place, book: Book, over: string): View {
  const [show, its] = [key.slice(0, key.indexOf(' ')) as Show, keyIn(key)];
  const block = book.holdings.find((h) => h.key === its)?.is;
  return { ...showing(view, when, over), show: SHOWS.filter((s) => s === show || view.show.includes(s)), folded: view.folded.filter((k) => k !== block) };
}

export function Holdings({ state, session, toGoogle, toWorkbook, first, toTable }: Props) {
  const { book } = state;
  const figures = useMemo(() => figuresOf(book), [book]);
  const w = useMemo(() => worthsOf(book, figures), [book, figures]);
  const [view, setView] = useSaved('holdings view', readView, first && ((v) => withPlace(v, first, book, w.last)));
  const graphs = useGraphs();
  const track = useOnTrack(book, state.app.part, session.clock, graphs.isOn);
  const grid = useRef<GridHandle>(null);
  const copied = useRef<Copied<Entry> | null>(null);
  /** The one whose window is open, or null for a new one. */
  const [setting, setSetting] = useState<{ holding: Holding | null } | null>(null);
  const [hasShares, setHasShares] = useState(false);
  const [isBorrowing, setBorrowing] = useState(false);
  const today = session.today();
  const thisMonth = monthOf(today);

  // ---- what is in view ----
  const time = useMemo(() => ({ months: w.months, over: w.last }), [w]);
  const years = useYears(time, view, setView);
  const { from, folded: foldedYears, haveRows: totals } = years;
  const byYear = view.rows === 'years';
  const rows = useMemo(() => rowsFrom(book, time, { from, folded: foldedYears, totals, budgets: false }), [book, time, from, foldedYears, totals]);
  const all = useMemo((): Row[] => [...rows, ...FOOT], [rows]);
  const hidden = useMemo(() => hiddenHoldings(book, w), [book, w]);
  /** The fixed columns that come from another table. */
  const borrowed = useMemo(() => borrowedIn(view.kept, book, figures), [view.kept, book, figures]);
  const blocks = useMemo(() => holdingBlocks(book, w, { shows: view.show, folded: new Set(view.folded), months: w.months.filter((m) => m >= from), hidden, all: view.hidden, kept: view.kept, borrowed }), [book, w, view.show, view.folded, view.hidden, view.kept, from, hidden, borrowed]);
  const fixed = blocks[0]?.key === KEPT ? blocks[0].columns.length : 0;
  const columns = useMemo(() => blocks.flatMap((b) => b.columns), [blocks]);
  /** Then the names stand over the figures, in a line of their own. */
  const isWide = view.show.length > 1;
  const texts = useMemo(() => all.map((r) => columns.map((c) => textOf(book, w, r, c))), [all, columns, book, w]);
  const cell = useCallback((r: number, i: number) => texts[r][i], [texts]);
  const footCell = useCallback((r: number, i: number) => texts[rows.length + r][i], [texts, rows.length]);

  const toggle = (key: string) => setView({ folded: view.folded.includes(key) ? view.folded.filter((k) => k !== key) : [...view.folded, key] });
  const showColumn = (c: HoldingColumn, isShown: boolean) => session.plan((b) => withHoldingShown(b, worthsOf(b), c.key, isShown), ...hidingIt(c.name, isShown));
  const { gridColumns, groups } = useMemo(() => {
    const gridColumns: GridColumn[] = [];
    const groups: GridGroup[] = [];
    for (const b of blocks) {
      for (const c of b.columns.filter((c) => c.leads)) {
        const own = b.columns.filter((x) => x.key === c.key);
        const also = c.also && b.open ? `+${c.also.length} hidden` : '';
        const says = [c.hidden && whyAway(w, c.key, c.hidden), c.also && `It also counts ${list(c.also)}, which ${c.also.length > 1 ? 'are' : 'is'} hidden.`].filter(Boolean);
        const title = c.from ? borrowedTitle(c.from) : `${c.name}${says.length ? `. ${says.join(' ')}` : ''}`;
        const head = (
          <>
            {c.folds && (
              <button className="turn" aria-expanded={c.folds.open} aria-label={`${c.folds.open ? 'Fold' : 'Open'} ${c.name}`} onClick={(e) => (e.stopPropagation(), toggle(c.folds!.key))}>
                {c.folds.open ? '▾' : '▸'}
              </button>
            )}
            <span>
              {breakable(c.heading)}
              {also && <small> {also}</small>}
              {c.from && <FromTable of={c.from} />}
            </span>
            <HeadTools
              name={c.name}
              isHidden={!!c.hidden}
              keeping={pinFor(view.kept, c.key, (kept) => setView({ kept }))}
              onShow={c.is === 'one' ? (isShown) => showColumn(c, isShown) : undefined}
              onChange={c.from ? () => setBorrowing(true) : c.is === 'one' ? () => setSetting({ holding: c.of[0] }) : undefined}
              changeHint={c.from ? 'Choose columns from other tables' : 'Change what it is, or what goes into it'}
            />
          </>
        );
        const isFirst = c === b.columns[0];
        const look = ['cell', c.colour ?? holdingColour(b), c.is === 'one' || (c.from && !c.from.total) ? '' : c.is === 'total' || c.from ? 'total' : 'subtotal', c.hidden ? 'away' : ''].filter(Boolean).join(' ');
        const bold = c.from ? c.from.total : c.is !== 'one';
        const least = Math.max(roomFor(c.from).least, b.columns.length === own.length && !b.folds ? widthOfText(b.name, true) + 20 : 0, widthOfText(also, false) + 14, isWide ? widthFor(c.heading, { bold, lines: c.from ? 1 : 2, folds: !!c.folds }, []) : 0);
        const widths = own.map((x) => widthFor(isWide ? figureName(x) : c.heading, { bold, folds: !isWide && !!c.folds, lines: isWide ? undefined : roomFor(c.from).lines }, texts.map((line) => line[columns.indexOf(x)].text)));
        const more = Math.max(0, least - widths.reduce((n, width) => n + width, 0)) / own.length;
        own.forEach((x, i) =>
          gridColumns.push({
            key: x.id,
            width: Math.ceil((widths[i] + more) * view.size),
            className: `${look}${i ? '' : isFirst ? ' first' : isWide ? ' apart' : ''}`,
            title: isWide && figureName(x) ? `${c.name}, ${figureName(x).toLowerCase()}` : title,
            head: isWide ? <span>{figureName(x)}</span> : head,
          }),
        );
        groups.push({ key: c.key, columns: own.length, className: `${look} ${isFirst ? 'first' : 'apart'}`, title, head });
      }
    }
    return { gridColumns, groups };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, columns, texts, isWide, view.size, view.folded, view.kept]);
  const bands = blocks.map((b) => ({
    key: b.key,
    columns: b.columns.length,
    className: `band ${holdingColour(b)}`,
    head: b.folds ? (
      <button aria-expanded={b.open} title={`${b.open ? 'Fold' : 'Open'} ${b.name}`} onClick={() => toggle(b.key)}>
        <span aria-hidden="true">{b.open ? '▾' : '▸'}</span> {b.name}
      </button>
    ) : (
      <span title={b.key === KEPT ? FIXED_HINT : undefined}>{b.name}</span>
    ),
  }));

  /** What counts, had a value the month before the last one, and has none in it. */
  const missing = useMemo(() => book.holdings.filter((h) => isCounted(h) && worthAt(book, w.last, h.key) === null && worthAt(book, addMonths(w.last, -1), h.key) !== null).map((h) => h.name), [book, w.last]);
  const gridRows = useMemo(
    () =>
      rows.map((r) => {
        if (r.is === 'now') return { key: 'now', className: 'now', line: true, head: 'Forecasts from here on' };
        const isFolded = foldedYears.has(r.when);
        const isShort = r.is === 'month' && r.when === w.last && missing.length > 0;
        return {
          key: `${r.is} ${r.when}`,
          className: `${r.is} ${timeOf(time, r)}`,
          head:
            r.is === 'month' ? (
              <>
                {shortMonth(r.when)}
                {isShort ? <span className="warn-dot">!</span> : r.when === thisMonth && <span className="now-mark">now</span>}
              </>
            ) : (
              <YearHead year={r.when} isFolded={isFolded} onTurn={() => years.turn(r.when)} />
            ),
          title: isShort ? `Not typed in yet for this month: ${list(missing)}.` : r.is === 'year' ? `What it was worth at the end of ${r.when}` : undefined,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, foldedYears, view.turned, time, missing, thisMonth],
  );
  const foot = FOOT.map(({ is }) => ({ key: is, className: is === 'expected' ? 'sum ahead' : 'sum', head: BOTTOM[is] }));

  // It opens on this month, whose values are the next ones to type in.
  const now = rows.findIndex((r) => (r.is === 'month' ? r.when === thisMonth : r.is === 'year' && r.when === thisMonth.slice(0, 4)));
  const spots = useMemo(() => columns.map((c) => ({ key: c.id })), [columns]);
  const { chosen, choose, stay, goTo, goBack } = useChosen({
    grid,
    columns: spots,
    rows: all,
    start: { row: now < 0 ? Math.max(0, rows.length - 1) : now, col: Math.max(0, columns.findIndex((c, i) => i >= fixed && c.is === 'one')) },
    again: [from, view.rows, view.size],
    first,
    // Another figure of the same, or else the total for its kind when it folded away.
    headOf: (id) => {
      const key = keyIn(id);
      const is = book.holdings.find((h) => h.key === key)?.is;
      const next = [key, `${is} total`, WEALTH].flatMap((k) => columns.find((c) => c.key === k && c.leads)?.id ?? []);
      return next[next.indexOf(id) + 1];
    },
  });
  const isMarked = useMemo(() => Object.entries(book.changed).some(([when, cells]) => Object.keys(cells).some((key) => isHolding(key) && isWorthForGoogle(book, when, key))), [book]);
  const isGuessed = texts.some((line) => line.some((t) => t.className?.includes('missed')));

  const dialog = setting && (
    <HoldingDialog
      book={book}
      w={w}
      hidden={hidden}
      holding={setting.holding}
      today={today}
      onDo={(how, label, toast, key) => {
        session.plan(how, label, toast);
        if (key) goTo({ key: columnId(key, 'worth') });
      }}
      onClose={() => {
        setSetting(null);
        grid.current?.focus();
      }}
    />
  );
  const sharesDialog = hasShares && (
    <SharesDialog
      state={state}
      session={session}
      toWorkbook={toWorkbook}
      onClose={() => {
        setHasShares(false);
        grid.current?.focus();
      }}
    />
  );

  if (!rows.length || !columns.length) {
    return (
      <div className="screen">
        <header className="screen-head">
          <h1>Holdings</h1>
        </header>
        <div className="card empty">
          <p>What you own and owe goes here: what each of them is worth every month, what you paid in, and what it returned.</p>
          <p>Your Google sheet has most of it already, so load a fresh copy of it first.</p>
          <div className="actions">
            <button className="primary" onClick={toGoogle}>
              Load a copy
            </button>
            <button onClick={() => setSetting({ holding: null })}>Start without it</button>
          </div>
        </div>
        {dialog}
      </div>
    );
  }

  // ---- typing, copying, filling ----
  /** The holding that a cell is about, when something can be typed there. */
  const openTo = (r: Row | undefined, c: HoldingColumn | undefined): Holding | null => {
    if (!r || c?.is !== 'one' || !((r.is === 'expected' && c.leads) || (r.is === 'month' && c.show === 'worth'))) return null;
    return canType(c.of[0], r.when, today) ? c.of[0] : null;
  };
  const rates = new Set(book.holdings.filter((h) => h.is === 'rate').map((h) => catKey(h.name)));
  const read = (text: string, r: Row): Entry | null | undefined => (r.is === 'expected' ? readGrowth(text) : readWorth(text, rates));
  const put = (cells: WorthCell[], did: Did) => {
    if (!cells.length) return;
    const [{ when, key, entry }] = cells;
    const h = book.holdings.find((x) => x.key === key)!;
    const what = cells.length > 1 ? plural(cells.length, 'cell') : `${h.name}, ${when === GROWTH ? 'expected growth' : monthShort(when)}`;
    session.worth(cells, `${did} ${what}`, cells.length > 1 ? `${DONE[did]} ${what}.` : undefined);
    // Money that is owed has a minus in front, and that is easy to forget.
    if (did === 'typing' && h.is === 'loan' && typeof entry === 'number' && entry > 0 && (w.at(addMonths(when, -1), key) ?? 0) < 0) {
      session.tell(`${h.name} is above zero now, so it counts as money that you have. Type a minus in front of what you owe.`, { undo: true });
    }
  };
  const entry = (at: Cell): string | null => {
    const [r, c] = [all[at.row], columns[at.col]];
    if (!openTo(r, c)) return null;
    const e = worthAt(book, r.when, c.key);
    if (r.is === 'expected') return writeGrowth(typeof e === 'number' ? e : null);
    const v = r.is === 'month' && r.ahead ? w.at(r.when, c.key) : undefined;
    return e !== null ? writeEntry(e) : v === undefined ? '' : writeEntry(Math.round(v * 100) / 100);
  };
  const onType = (at: Cell, text: string): string | null => {
    const [r, c] = [all[at.row], columns[at.col]];
    if (text === entry(at) || !openTo(r, c)) return null;
    const e = read(text, r);
    if (e === undefined) return r.is === 'expected' ? 'Type what it grows in a year, such as 5%.' : `Type a number, or a sum such as =1200+350${rates.size ? ` or =849/${[...rates][0].toUpperCase()}` : ''}.`;
    put([{ when: r.when, key: c.key, entry: e }], 'typing');
    return null;
  };
  const cells: Cells<Row, HoldingColumn, Entry> = {
    rows: all,
    columns,
    read,
    kindOf: (r) => r.is,
    canType: (r, c) => !!openTo(r, c),
    contentOf: (r, c) => {
      const { n, as } = figureOf(w, r, c);
      const e = c.is === 'one' && openTo(r, c) ? worthAt(book, r.when, c.key) : null;
      return e ?? (n === undefined ? null : as === 'money' ? Math.round(n * 100) / 100 : n);
    },
    textOf: (r, c) => {
      if (c.from) return isBottom(r) ? '' : borrowedCopy(c.from, c.from.at(r));
      const { n, as } = figureOf(w, r, c);
      return n === undefined ? '' : as === 'percent' ? writeGrowth(Math.round(n * 1000) / 1000) : String(as === 'rate' ? n : Math.round(n * 100) / 100);
    },
    // Values from another sheet stand right beside each other there, without the other figures between them.
    ...(isWide ? { outside: { every: columns, isWorkedOut: () => false, misfit: (text, r, c) => (text.trim() && !openTo(r, c) ? 1 : 0) } } : {}),
  };
  const does = editing({
    cells, copied,
    hasSome: (r, c) => worthAt(book, r.when, c.key) !== null,
    put: (filled, did) => put(filled.map(({ r, c, entry }) => ({ when: r.when, key: c.key, entry })), did),
    tell: (problem) => session.tell(problem, { bad: true }),
  });

  const at = { row: all[chosen.at.row], column: columns[chosen.at.col] };
  /** The month that the graphs are at. */
  const inMonth = isBottom(at.row) || at.row.is === 'now' ? w.last : spanOf(w, at.row)[1];
  const said = at.column.from ? { figure: '', says: '', more: '' } : holdingSays(book, w, figures, at.row, at.column);
  const picked = cellsIn(cells, chosen).flatMap(({ r, c }) => {
    const { n, as } = figureOf(w, r, c);
    return n === undefined || as !== 'money' ? [] : [{ n, show: c.show }];
  });
  /** A value and what was paid in for it don't add up to anything. */
  const isSummed = picked.length > 1 && picked.every((p) => p.show === picked[0].show);
  /** What the prices say about the chosen cell, when that isn't what it has. */
  const byPrices = (() => {
    const h = openTo(at.row, at.column);
    if (!state.prices || !h || at.row.is !== 'month' || !isPriced(book, h)) return undefined;
    const n = pricedAt(book, state.prices, h, at.row.when, today);
    return n === undefined || Math.abs(n - (worthAt(book, at.row.when, h.key) === null ? NaN : w.at(at.row.when, h.key)!)) < 0.00005 ? undefined : { h, n };
  })();
  const isExpected = at.row.is === 'month' && at.row.ahead && at.column.is === 'one' && worthAt(book, at.row.when, at.column.key) !== null;
  /** The chosen cell stays in view when other columns come beside it. */
  const changeView = (v: Partial<View>) => {
    setView(v);
    stay();
  };
  const more = yearAfter({ book, figures, session, byYear, hint: 'In Planning as well, going on like the year before it', goTo: (row) => goTo({ row }, 'well') });
  const adds = [
    { is: 'holding', name: 'Investment, loan or account…', hint: 'Anything that you own or owe', add: () => setSetting({ holding: null }) },
    borrowing('holdings', () => setBorrowing(true)),
    more.inMenu,
  ];

  return (
    <div className="screen planning holdings">
      <header className="screen-head">
        <h1>Holdings</h1>
        <TableTools view={view} onView={changeView} years={years} onNow={goBack} ticks={[yearTick('Year rows', view, changeView), graphs.tick]} hidden={hidden.size} hides="Ones with nothing in them for a year" adds={adds} more={<button onClick={() => setHasShares(true)}>Shares…</button>}>
          <Choices label="Figures" all={SHOW} chosen={view.show} onChoose={(show) => changeView({ show })} />
        </TableTools>
      </header>
      {at.column.from ? (
        <BorrowedBar book={book} figures={figures} row={at.row} column={at.column.from} sum={isSummed ? sumText(picked.map((p) => p.n), money) : undefined} onColumn={() => setBorrowing(true)} go={toTable} />
      ) : (
        <Bar
          key={`${at.row.is} ${at.row.when} ${at.column.id}`}
          name={at.column.name}
          onColumn={at.column.is === 'one' ? () => setSetting({ holding: at.column.of[0] }) : undefined}
          where={`${isWide && figureName(at.column) && !isBottom(at.row) ? `${figureName(at.column)}, ` : ''}${timeText(book, w, at.row)}`}
          text={entry(chosen.at)}
          onType={(text) => onType(chosen.at, text)}
          onDone={() => grid.current?.focus()}
          figure={said.figure}
          says={said.says}
          more={isSummed ? sumText(picked.map((p) => p.n), money) : said.more}
        >
          {(send) =>
            isExpected ? (
              <span className="ways">
                <button onClick={() => send('')}>Back to its forecast</button>
              </span>
            ) : (
              byPrices && (
                <span className="ways">
                  <button title="What it comes to with the prices of that day" onClick={() => session.usePrices(at.row.when, byPrices.h.key, `using the price of ${byPrices.h.name}`)}>
                    Use the prices: {figureText({ n: byPrices.n, as: byPrices.h.is === 'rate' ? 'rate' : 'money' }, true)}
                  </button>
                </span>
              )
            )
          }
        </Bar>
      )}
      <Beside
        onHide={graphs.hide}
        graphs={
          graphs.isOn && (
            <>
              {track !== null && <OnTrackGraph track={track} />}
              <ReturnGraph book={book} w={w} when={inMonth} one={at.column.is === 'one' ? at.column.of[0] : undefined} />
              <HistoryGraph book={book} w={w} when={inMonth} />
            </>
          )
        }
      >
        <Grid
          ref={grid}
          label="Holdings"
          size={view.size}
          headWidth={Math.round(HEAD * view.size)}
          bands={bands}
          groups={isWide ? groups : undefined}
          columns={gridColumns}
          fixed={fixed}
          rows={gridRows}
          after={more.below}
          foot={foot}
          openFoot
          cell={cell}
          footCell={footCell}
          selection={chosen}
          onSelect={choose}
          entry={entry}
          onType={onType}
          {...does}
          onOpen={(c) => all[c.row].is === 'year' && all[c.row].when && years.turn(all[c.row].when)}
          canDrag={(h) => h.band === undefined && (h.col < fixed ? columns.slice(0, fixed).some((c) => c.key !== columns[h.col].key) : fixed > 0)}
          dropPlace={(h, col, right) => (col < fixed ? dropFixed(columns, fixed, h.col, col, right, view.kept, (kept) => setView({ kept })) : null)}
          onHeading={(h) => h.band === undefined && (columns[h.col].from ? setBorrowing(true) : columns[h.col].is === 'one' && setSetting({ holding: columns[h.col].of[0] }))}
        />
      </Beside>
      <footer className="key small muted">
        <span className="swatch past" /> what it was worth
        <span className="swatch ahead" /> forecast
        <span className="typed">123</span> what you expect
        {isGuessed && (
          <>
            <span className="missed">123</span> no value typed in
          </>
        )}
        {isMarked && (
          <>
            <NotYet />
          </>
        )}
        <SizeButtons size={view.size} onSize={(size) => setView({ size })} />
      </footer>
      {dialog}
      {sharesDialog}
      {isBorrowing && <BorrowDialog book={book} figures={figures} into="holdings" kept={view.kept} onKeep={(kept) => setView({ kept })} onClose={() => (setBorrowing(false), grid.current?.focus())} />}
    </div>
  );
}

function textOf(book: Book, w: Worths, r: Row, c: HoldingColumn): GridText {
  if (c.from) return isBottom(r) ? { text: '' } : borrowedCell(c.from, c.from.at(r));
  const its = figureOf(w, r, c);
  const isMonth = r.is === 'month';
  const isAhead = r.is === 'month' && r.ahead;
  const isValue = c.show === 'worth' && c.is === 'one';
  const isGrowth = r.is === 'expected' && c.is === 'one' && c.leads;
  /** Whether what was typed in is what the cell shows. */
  const isTyped = isGrowth || (isMonth && isValue);
  const entry = isTyped ? worthAt(book, r.when, c.key) : null;
  const mark = isTyped && isWorthForGoogle(book, r.when, c.key) ? 'changed' : undefined;
  const { n, as } = its;
  if (its.isThin) return { text: '–', className: 'part', title: THIN };
  // Nothing at all stays blank, so that the figures stand out.
  if (n === undefined || (as === 'money' && Math.abs(n) < 0.005 && entry === null)) return { text: '', className: mark };
  const isCost = c.earns === 'costs';
  /** Whether it is about a gain, so that green is good and red is bad. */
  const isGain = !isBottom(r) ? c.is === 'growth' || c.is === 'return' || c.show === 'gain' || c.show === 'rate' : r.is !== 'paid' && r.is !== 'expected';
  const small = as === 'percent' ? 0.0005 : 0.5;
  const className = [
    isGain && !isCost && (n < -small ? 'minus' : n > small && !isAhead ? 'plus' : ''),
    entry !== null && (isGrowth || isAhead) && 'typed',
    isMonth && isValue && !isAhead && isMissed(book, r.when, c.key) && 'missed',
    its.since && 'part',
    mark,
  ].filter(Boolean).join(' ');
  const text = `${isCost && isBottom(r) ? 'costs ' : ''}${figureText(its)}`;
  return { text, ...(className ? { className } : {}), ...(its.since ? { title: `Since ${dateLabel(its.since)}, so less than a year` } : {}) };
}
