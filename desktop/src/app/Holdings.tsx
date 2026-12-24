import { useCallback, useMemo, useRef, useState } from 'react';
import type { Book } from '../model/book';
import { addMonths, dateLabel, monthOf, monthShort } from '../model/dates';
import { writeEntry, type Entry } from '../model/entry';
import { figuresOf } from '../model/figures';
import { canType, GROWTH, hiddenHoldings, isHolding, readGrowth, withHoldingShown, worthAt, writeGrowth, type WorthCell } from '../model/holdingEdit';
import { isCounted, worthsOf, type Holding, type Worths } from '../model/holdings';
import { holdingBlocks, WEALTH, type HoldingBlock, type HoldingColumn, type Show, type Summary } from '../model/holdingsTable';
import { isWorthForGoogle } from '../model/holdingsToGoogle';
import { rowsFrom, timeOf } from '../model/planTable';
import { addYear, dropYear, lastAdded, nextYear } from '../model/planYears';
import { catKey } from '../model/text';
import { readWorth } from '../model/worthEntry';
import { Bar, sumText } from './Bar';
import { cellsIn, copyBlock, fillBlock, pasteBlock, type Cells, type Copied, type Filled } from './blockEdit';
import { useChosen } from './chosen';
import { list, money, plural } from './format';
import { Grid, type Cell, type GridHandle, type GridText, type Selection } from './Grid';
import { hidingIt, HoldingDialog, whyAway } from './HoldingDialog';
import { BOTTOM, figureOf, figureText, holdingSays, isBottom, timeText, type Row } from './holdingWords';
import type { Session, State } from './session';
import { Choice, HeadTools, shortMonth, SizeButtons, TableTools, YearHead, yearTick } from './TableTools';
import { breakable, USUAL, useSaved, useYears, widthFor, widthOfText, type TableView } from './tableView';

const SHOW: Record<Show, string> = { worth: 'Value', paid: 'Paid in', gain: 'Gain', rate: 'Return' };

interface View extends TableView {
  show: Show;
  /** The blocks that are folded to their total. */
  folded: string[];
}

function readView(saved: string | null): View {
  const usual: View = { ...USUAL, show: 'worth', folded: [] };
  try {
    return { ...usual, ...(JSON.parse(saved ?? '{}') as Partial<View>) };
  } catch {
    return usual;
  }
}

const HEAD = 158;
/** What was done to some cells, for the step in Undo and for the message about it. */
const DONE = { typing: 'Changed', filling: 'Filled', pasting: 'Pasted', clearing: 'Emptied' };
const FOOT = (Object.keys(BOTTOM) as Summary[]).map((is) => ({ is, when: is === 'expected' ? GROWTH : '' }));

const COLOURS: Record<string, string> = { [WEALTH]: 'grey', investment: 'c0', loan: 'c4', account: 'c3' };
const APART = ['c2', 'c5', 'c8', 'c6'];
/** What stands apart takes turns in the colours that the others don't have. */
const colourOf = (blocks: HoldingBlock[], b: HoldingBlock) => COLOURS[b.key] ?? (b.key.startsWith('rate') ? 'grey' : APART[blocks.filter((x) => x.key.startsWith('apart')).indexOf(b) % APART.length]);

export function Holdings({ state, session, toGoogle }: { state: State; session: Session; toGoogle: () => void }) {
  const { book } = state;
  const figures = useMemo(() => figuresOf(book), [book]);
  const w = useMemo(() => worthsOf(book, figures), [book, figures]);
  const [view, setView] = useSaved('holdings view', readView);
  const grid = useRef<GridHandle>(null);
  const copied = useRef<Copied<Entry> | null>(null);
  /** The one whose window is open, or null for a new one. */
  const [setting, setSetting] = useState<{ holding: Holding | null } | null>(null);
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
  const blocks = useMemo(() => holdingBlocks(book, w, { show: view.show, folded: new Set(view.folded), months: w.months.filter((m) => m >= from), hidden, all: view.hidden }), [book, w, view.show, view.folded, view.hidden, from, hidden]);
  const columns = useMemo(() => blocks.flatMap((b) => b.columns), [blocks]);
  const texts = useMemo(() => all.map((r) => columns.map((c) => textOf(book, w, view.show, r, c))), [all, columns, book, w, view.show]);
  const cell = useCallback((r: number, i: number) => texts[r][i], [texts]);
  const footCell = useCallback((r: number, i: number) => texts[rows.length + r][i], [texts, rows.length]);

  const toggle = (key: string) => setView({ folded: view.folded.includes(key) ? view.folded.filter((k) => k !== key) : [...view.folded, key] });
  const showColumn = (c: HoldingColumn, isShown: boolean) => session.plan((b) => withHoldingShown(b, worthsOf(b), c.key, isShown), ...hidingIt(c.name, isShown));
  const gridColumns = useMemo(
    () =>
      blocks.flatMap((b) =>
        b.columns.map((c, i) => {
          const n = columns.indexOf(c);
          const alone = b.columns.length === 1 && !b.folds ? widthOfText(b.name, true) + 20 : 0;
          const also = c.also && b.open ? `+${c.also.length} hidden` : '';
          const says = [c.hidden && whyAway(w, c.key, c.hidden), c.also && `It also counts ${list(c.also)}, which ${c.also.length > 1 ? 'are' : 'is'} hidden.`].filter(Boolean);
          return {
            key: c.key,
            width: Math.ceil(Math.max(alone, widthOfText(also, false) + 14, widthFor(c.heading, { bold: c.is !== 'one' }, texts.map((line) => line[n].text))) * view.size),
            className: ['cell', colourOf(blocks, b), c.is === 'one' ? '' : c.is === 'total' ? 'total' : 'subtotal', c.hidden ? 'away' : '', i ? '' : 'first'].filter(Boolean).join(' '),
            title: `${c.name}${says.length ? `. ${says.join(' ')}` : ''}`,
            head: (
              <>
                <span>
                  {breakable(c.heading)}
                  {also && <small> {also}</small>}
                </span>
                {c.is === 'one' && <HeadTools name={c.name} isHidden={!!c.hidden} onShow={(isShown) => showColumn(c, isShown)} onChange={() => setSetting({ holding: c.of[0] })} changeHint="Change what it is, or what goes into it" />}
              </>
            ),
          };
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blocks, columns, texts, view.size],
  );
  const bands = blocks.map((b) => ({
    key: b.key,
    columns: b.columns.length,
    className: `band ${colourOf(blocks, b)}`,
    head: b.folds ? (
      <button aria-expanded={b.open} title={`${b.open ? 'Fold' : 'Open'} ${b.name}`} onClick={() => toggle(b.key)}>
        <span aria-hidden="true">{b.open ? '▾' : '▸'}</span> {b.name}
      </button>
    ) : (
      <span>{b.name}</span>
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
  const { chosen, choose, stay, goTo, goBack } = useChosen<Row>({
    grid, columns,
    rows: all,
    start: { row: now < 0 ? Math.max(0, rows.length - 1) : now, col: Math.max(0, columns.findIndex((c) => c.is === 'one')) },
    again: [from, view.rows, view.size],
    // What folded away is in the total for its kind.
    headOf: (key) => {
      const is = book.holdings.find((h) => h.key === key)?.is;
      return is ? `${is} total` : key === WEALTH ? undefined : WEALTH;
    },
  });
  const isMarked = useMemo(() => Object.entries(book.changed).some(([when, cells]) => Object.keys(cells).some((key) => isHolding(key) && isWorthForGoogle(book, when, key))), [book]);
  const isGuessed = texts.some((line) => line.some((t) => t.className?.includes('missed')));

  const next = nextYear(figures);
  const added = lastAdded(book, figures);
  const addNext = () => {
    session.plan(addYear, `adding ${next}`, `Added ${next}. Its forecasts go on like those of the year before.`);
    goTo({ row: byYear ? { is: 'year', when: next } : { is: 'month', when: `${next}-01`, ahead: true } }, 'well');
  };
  const dialog = setting && (
    <HoldingDialog
      book={book}
      w={w}
      hidden={hidden}
      holding={setting.holding}
      today={today}
      onDo={(how, label, toast, key) => {
        session.plan(how, label, toast);
        if (key) goTo({ key });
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
    if (!r || c?.is !== 'one' || !(r.is === 'expected' || (r.is === 'month' && view.show === 'worth'))) return null;
    return canType(c.of[0], r.when, today) ? c.of[0] : null;
  };
  const rates = new Set(book.holdings.filter((h) => h.is === 'rate').map((h) => catKey(h.name)));
  const read = (text: string, r: Row): Entry | null | undefined => (r.is === 'expected' ? readGrowth(text) : readWorth(text, rates));
  const put = (cells: WorthCell[], did: keyof typeof DONE) => {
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
  const onType = (at: Cell, text: string): boolean => {
    const [r, c] = [all[at.row], columns[at.col]];
    if (text === entry(at) || !openTo(r, c)) return true;
    const e = read(text, r);
    if (e === undefined) return false;
    put([{ when: r.when, key: c.key, entry: e }], 'typing');
    return true;
  };
  const cells: Cells<Row, HoldingColumn, Entry> = {
    rows: all,
    columns,
    read,
    kindOf: (r) => r.is,
    canType: (r, c) => !!openTo(r, c),
    contentOf: (r, c) => {
      const { n, as } = figureOf(w, view.show, r, c);
      const e = c.is === 'one' && openTo(r, c) ? worthAt(book, r.when, c.key) : null;
      return e ?? (n === undefined ? null : as === 'money' ? Math.round(n * 100) / 100 : n);
    },
    textOf: (r, c) => {
      const { n, as } = figureOf(w, view.show, r, c);
      return n === undefined ? '' : as === 'percent' ? writeGrowth(Math.round(n * 1000) / 1000) : String(as === 'rate' ? n : Math.round(n * 100) / 100);
    },
  };
  const entries = (filled: Filled<Row, HoldingColumn, Entry>[]) => filled.map(({ r, c, entry }): WorthCell => ({ when: r.when, key: c.key, entry }));
  const copy = (s: Selection) => (copied.current = copyBlock(cells, s)).text;
  const onPaste = (s: Selection, text: string) => {
    const { cells: filled, bad } = pasteBlock(cells, s, text, copied.current);
    put(entries(filled), 'pasting');
    if (bad) session.tell(`${plural(bad, 'cell')} couldn’t be read as a number, so ${bad === 1 ? 'it' : 'they'} stayed as before.`, { bad: true });
  };
  const onFill = (source: Selection, top: number, bottom: number) => put(entries(fillBlock(cells, source, top, bottom)), 'filling');
  const onClear = (s: Selection) => put(cellsIn(cells, s).flatMap(({ r, c }) => (openTo(r, c) && worthAt(book, r.when, c.key) !== null ? [{ when: r.when, key: c.key, entry: null }] : [])), 'clearing');

  const at = { row: all[chosen.at.row], column: columns[chosen.at.col] };
  const said = holdingSays(book, w, figures, view.show, at.row, at.column);
  const picked = cellsIn(cells, chosen).flatMap(({ r, c }) => {
    const { n, as } = figureOf(w, view.show, r, c);
    return n === undefined || as !== 'money' ? [] : [n];
  });
  const isExpected = at.row.is === 'month' && at.row.ahead && at.column.is === 'one' && worthAt(book, at.row.when, at.column.key) !== null;
  /** The chosen cell stays in view when other columns come beside it. */
  const changeView = (v: Partial<View>) => {
    setView(v);
    stay();
  };
  const adds = [
    { is: 'holding', name: 'Investment, loan or account…', hint: 'Anything that you own or owe', add: () => setSetting({ holding: null }) },
    { is: 'year', name: `The year ${next}`, hint: 'In Planning as well, going on like the year before it', add: addNext },
  ];

  return (
    <div className="screen planning holdings">
      <header className="screen-head">
        <h1>Holdings</h1>
        <TableTools view={view} onView={changeView} years={years} onNow={goBack} ticks={[yearTick('Year rows', view, changeView)]} hidden={hidden.size} hides="Ones with nothing in them for a year" adds={adds}>
          <Choice label="Figures" all={SHOW} value={view.show} onChoose={(show) => changeView({ show })} />
        </TableTools>
      </header>
      <Bar
        key={`${at.row.is} ${at.row.when} ${at.column.key}`}
        name={at.column.name}
        onColumn={at.column.is === 'one' ? () => setSetting({ holding: at.column.of[0] }) : undefined}
        where={timeText(book, w, at.row)}
        text={entry(chosen.at)}
        help={at.row.is === 'expected' ? 'Type what it grows in a year, such as 5%.' : `Type a number, or a sum such as =1200+350${rates.size ? ` or =849/${[...rates][0].toUpperCase()}` : ''}.`}
        onType={(text) => onType(chosen.at, text)}
        onDone={() => grid.current?.focus()}
        figure={said.figure}
        says={said.says}
        more={picked.length > 1 ? sumText(picked, money) : said.more}
      >
        {(send) =>
          isExpected && (
            <span className="ways">
              <button onClick={() => send('')}>Back to its forecast</button>
            </span>
          )
        }
      </Bar>
      <Grid
        ref={grid}
        label="Holdings"
        size={view.size}
        headWidth={Math.round(HEAD * view.size)}
        bands={bands}
        columns={gridColumns}
        rows={gridRows}
        after={
          <>
            <button onClick={addNext} title="In Planning as well, going on like the year before it">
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
        openFoot
        cell={cell}
        footCell={footCell}
        selection={chosen}
        onSelect={choose}
        entry={entry}
        onType={onType}
        onClear={onClear}
        copy={copy}
        onPaste={onPaste}
        onFill={onFill}
        onOpen={(c) => all[c.row].is === 'year' && all[c.row].when && years.turn(all[c.row].when)}
        canDrag={() => false}
        dropPlace={() => null}
        onHeading={(h) => h.band === undefined && columns[h.col].is === 'one' && setSetting({ holding: columns[h.col].of[0] })}
      />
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
            <span className="swatch changed" /> not in Google yet
          </>
        )}
        <SizeButtons size={view.size} onSize={(size) => setView({ size })} />
      </footer>
      {dialog}
    </div>
  );
}

function textOf(book: Book, w: Worths, show: Show, r: Row, c: HoldingColumn): GridText {
  const its = figureOf(w, show, r, c);
  const isMonth = r.is === 'month';
  const isAhead = r.is === 'month' && r.ahead;
  const isValue = show === 'worth' && c.is === 'one';
  const isGrowth = r.is === 'expected' && c.is === 'one';
  const entry = isGrowth || (isMonth && isValue) ? worthAt(book, r.when, c.key) : null;
  const { n, as } = its;
  // Nothing at all stays blank, so that the figures stand out.
  if (n === undefined || (as === 'money' && Math.abs(n) < 0.005 && entry === null)) return { text: '', className: isGrowth || isMonth ? markOf(book, r, c) : undefined };
  const isCost = c.earns === 'costs';
  /** Whether it is about a gain, so that green is good and red is bad. */
  const isGain = !isBottom(r) ? c.is === 'growth' || c.is === 'return' || ((show === 'gain' || show === 'rate') && c.key !== WEALTH) : r.is !== 'paid' && r.is !== 'expected';
  const small = as === 'percent' ? 0.0005 : 0.5;
  const className = [
    isGain && !isCost && (n < -small ? 'minus' : n > small && !isAhead ? 'plus' : ''),
    entry !== null && (isGrowth || isAhead) && 'typed',
    isMonth && isValue && !isAhead && entry === null && 'missed',
    its.since && 'part',
    markOf(book, r, c),
  ].filter(Boolean).join(' ');
  const text = `${isCost && isBottom(r) ? 'costs ' : ''}${figureText(its)}`;
  return { text, ...(className ? { className } : {}), ...(its.since ? { title: `Since ${dateLabel(its.since)}, so less than a year` } : {}) };
}

/** Set when a cell was changed here and Google doesn't have that yet. */
const markOf = (book: Book, r: Row, c: HoldingColumn) => (c.is === 'one' && r.when && isWorthForGoogle(book, r.when, c.key) ? 'changed' : undefined);
