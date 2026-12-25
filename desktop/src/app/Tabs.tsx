/** The other tabs of the workbook: plans for later and what-ifs, with the formulas that they have in the sheet. */
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import type { AssetRow } from '../../../src/model/extras';
import { asShown } from '../model/asShown';
import { planHeadersIn, planTabIn, thingsTabIn } from '../model/forApp';
import { needsPrices } from '../model/googlePrices';
import { planByAge, planIn } from '../model/graphs';
import { awayIn, cellId, putAway, putInBar, usedBy, type BarTab } from '../model/resets';
import type { Book } from '../model/book';
import { calcOf } from '../model/tabCalc';
import { clipAfter, copyArea, fillArea, pasteArea, pasteInto, type TabArea, type TabClip } from '../model/tabClip';
import { enterCells, formatOf, kindOf, readTyped, typedText, type TabEntry } from '../model/tabEdit';
import { newRows, type RowStep } from '../model/rowSteps';
import { PRICE, type Calc } from '../model/sheetCalc';
import { cellName, Fault, NotAFormula } from '../model/sheetFormula';
import { insertRows, removeRows, wordsIn } from '../model/tabRows';
import { cellIn, sameTyped, sizeOf, unknownIn, USUAL_WIDTH, valueOf, type Tab, type Typed } from '../model/tabs';
import { addThing, thingsIn, WHOLE, type NewThing } from '../model/things';
import { differencesIn, spendingIn, spendingRows, withSpending } from '../model/tryOut';
import { cellNames, isAtTop, setVariable, variablesIn, withNames, withoutNames, withOwnWays, type CellNames, type Variable } from '../model/variables';
import { Bar, sumText } from './Bar';
import { DONE, type Did } from './blockEdit';
import type { EntryBoxHandle } from './EntryBox';
import { list, plural, when } from './format';
import { AgeGraph, Beside, useGraphs } from './Graphs';
import { blockOf, type Cell, type Selection } from './Grid';
import { RiskCards } from './PlanRisks';
import { ResetDialog } from './ResetDialog';
import { RowMenu, type RowMenuHandle } from './RowMenu';
import type { Keeper, Session, State } from './session';
import { TabGrid, widthInTab, type TabCellView, type TabGridHandle } from './TabGrid';
import { SizeButtons, Ticks } from './TableTools';
import { readOver, useSaved } from './tableView';
import { PurchaseDialog, ThingsPanel, ThingsTools, useNarrowed } from './Things';
import { ageMarks, type Mark } from './thingWords';
import { TrialBand, useTrial } from './TryOut';
import { useCounting, VariableDialog, Variables } from './Variables';

/** Empty rows and columns behind the last ones, to go on in. A small tab has as many as it takes to look like a sheet. */
const [MORE_ROWS, MORE_COLS, LEAST_ROWS, LEAST_COLS] = [20, 3, 40, 16];
/** How small the letters of a number can get to fit in its column. */
const SMALLEST = 0.64;
const FAULTS: Record<string, string> = {
  '#DIV/0!': 'It divides by nothing.',
  '#N/A': 'What it looks for isn’t there.',
  '#NAME?': 'It has a name in it that isn’t one.',
  '#NUM!': 'No number can be the answer.',
  '#REF!': 'It looks at a cell or a tab that isn’t there, or at itself.',
  '#VALUE!': 'It needs a number, and gets a text.',
};

interface View {
  tab: string;
  size: number;
  /** Whether the tabs that were put away are in the list as well. */
  away: boolean;
  /** Whether the table of a plan by age has the rows above it too, which the variables are in. */
  above: boolean;
}
const readView = readOver<View>({ tab: '', size: 1, away: false, above: false });

interface Props {
  state: State;
  session: Session;
  /** The tabs with a button of their own in the menu, which aren't in the list here. */
  bar: BarTab[];
  /** The tab to open, for someone who comes from its own screen. */
  first?: string;
  toGoogle: () => void;
  toOwn: (tab: string) => void;
}

export function Tabs({ state, session, bar, first, toGoogle, toOwn }: Props) {
  const { book } = state;
  const [view, setView] = useSaved('other-tabs', readView, (v) => (first ? { ...v, tab: first } : v));
  const { part } = state.app;
  const away = useMemo(() => awayIn(book, part), [book, part]);
  const others = book.tabs.filter((t) => !bar.some((b) => b.tab === t.name));
  const listed = others.filter((t) => !away.has(t.name));
  const tab = others.find((t) => t.name === view.tab && (view.away || !away.has(t.name))) ?? listed[0] ?? others[0];
  if (!tab) {
    return (
      <div className="screen">
        <header className="screen-head">
          <h1>Other tabs</h1>
        </header>
        <div className="card empty">
          {book.tabs.length ? (
            <p>All tabs of your sheet have a button of their own in the menu.</p>
          ) : (
            <>
              <p>The other tabs of your sheet go here, such as your plans for later, your loans and your what-ifs, with the formulas that they have there.</p>
              <p>Load a fresh copy of your Google sheet to bring them in.</p>
              <div className="actions">
                <button className="primary" onClick={toGoogle}>
                  Load a copy
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }
  const isAway = away.has(tab.name);
  const put = (isOut: boolean) => session.plan((b) => putAway(b, tab.name, isOut), `${isOut ? 'putting away' : 'bringing back'} ${tab.name}`, isOut ? `Put ${tab.name} away. Formulas that look at it keep working.` : `${tab.name} is back in the list.`);
  return (
    <TabScreen
      key={tab.name}
      state={state}
      session={session}
      tab={tab}
      title="Other tabs"
      view={view}
      onView={setView}
      names={<TabNames all={others} away={away} open={tab} isWhole={view.away} onOpen={setView} />}
      about={
        <>
          {!isAway && (
            <button
              className="link small"
              title="It gets a button of its own there"
              onClick={() => {
                session.plan((b) => putInBar(b, tab.name, true), `giving ${tab.name} its own button`);
                toOwn(tab.name);
              }}
            >
              Move it to the menu
            </button>
          )}
          <Away tab={tab} book={book} isAway={isAway} onPut={put} />
        </>
      }
    />
  );
}

/** The names of the tabs, to choose one. Those that are put away come after the others, once you ask for them. */
export function TabNames({ all, away, open, isWhole, onOpen }: { all: Tab[]; away: ReadonlySet<string>; open: Tab; isWhole: boolean; onOpen: (to: { tab?: string; away?: boolean }) => void }) {
  const nameOf = (t: Tab) => (
    <button key={t.name} className={away.has(t.name) ? 'away' : undefined} aria-current={t === open ? 'page' : undefined} onClick={() => onOpen({ tab: t.name })}>
      {t.name}
      {(t.changed || t.steps) && <i className="swatch changed" title="Something in it isn’t in Google yet" />}
    </button>
  );
  return (
    <nav className="tab-names" aria-label="Tabs">
      {all.filter((t) => !away.has(t.name)).map(nameOf)}
      {away.size > 0 && (
        <button className="more" aria-expanded={isWhole} onClick={() => onOpen({ away: !isWhole })} title="Tabs that are out of the list. Formulas that look at them keep working.">
          {isWhole ? 'Put away:' : `Put away (${away.size})`} <span aria-hidden="true">{isWhole ? '◂' : '▸'}</span>
        </button>
      )}
      {isWhole && all.filter((t) => away.has(t.name)).map(nameOf)}
    </nav>
  );
}

/** A tab with a button of its own in the menu. */
export function OwnTab({ state, session, own, onMove }: { state: State; session: Session; own: BarTab; onMove: () => void }) {
  // The size of the letters is the same as for the other tabs.
  const [view, setView] = useSaved('other-tabs', readView);
  return (
    <TabScreen
      state={state}
      session={session}
      tab={state.book.tabs.find((t) => t.name === own.tab)!}
      title={own.label}
      view={view}
      onView={setView}
      about={
        <button
          className="link small"
          onClick={() => {
            session.plan((b) => putInBar(b, own.tab, false), `moving ${own.tab} to Other tabs`);
            onMove();
          }}
        >
          Move it to Other tabs
        </button>
      }
    />
  );
}

interface ScreenProps {
  state: State;
  session: Session;
  tab: Tab;
  title: string;
  /** The tabs to choose from. */
  names?: ReactNode;
  view: View;
  onView: (to: Partial<View>) => void;
  /** What goes below the table, about the tab itself. */
  about: ReactNode;
}

function TabScreen({ state, session, tab, title, names, view, onView, about }: ScreenProps) {
  const { book } = state;
  const { part } = state.app;
  const [isResetting, setResetting] = useState(false);
  const calc = useMemo(() => calcOf(book, session.time()), [book, session]);
  const graphs = useGraphs();
  const headers = useMemo(() => planHeadersIn(part), [part]);
  const place = useMemo(() => planIn(tab, headers), [tab, headers]);
  const isMain = useMemo(() => tab.name === planTabIn(part), [tab.name, part]);

  // ---- trying things out ----
  const trying = useTrial(session, book, tab);
  const { now: trial, book: typed } = trying;
  const plan = useMemo(() => place && planByAge(tab, place, calc, null, { row: 0, col: place.worth[0].col }, session.clock().getFullYear()), [tab, place, calc, session]);
  const spending = useMemo(() => {
    const col = place && plan ? spendingIn(tab, place, headers) : 0;
    return { col, rows: plan ? spendingRows(tab, plan, col) : [] };
  }, [tab, place, plan, headers]);
  const more = trial?.more ?? 0;
  const tried = useMemo(() => withSpending(typed, tab.name, spending.col, spending.rows, more), [typed, tab.name, spending, more]);
  const triedCalc = useMemo(() => (tried === book ? calc : calcOf(tried, session.time())), [tried, book, calc, session]);
  const shown = typed.tabs.find((t) => t.name === tab.name)!;
  const triedPlan = useMemo(() => trial && place && planByAge(shown, place, triedCalc, null, { row: 0, col: place.worth[0].col }, session.clock().getFullYear()), [trial, place, shown, triedCalc, session]);
  const changed = useMemo(() => (shown === tab ? 0 : differencesIn(tab, shown)), [shown, tab]);
  const keep = () => {
    session.plan((b) => trial!.steps.reduce((x, step) => step(x), b), `what you tried out in ${tab.name}`, `${tab.name} has ${changed === 1 ? 'the change' : `the ${changed} changes`} that you tried.${more ? ' What you spend is as before, because the plan has no cell for more or less of it.' : ''}`);
    trying.stop();
  };

  // ---- the variables ----
  const one = useRef<OneTabHandle>(null);
  const given = useMemo(() => (place && plan ? variablesIn(shown, place, triedPlan || plan, triedCalc) : []), [shown, place, plan, triedPlan, triedCalc]);
  const variables = useMemo(() => withOwnWays(given, book.variables[tab.name]), [given, book.variables, tab.name]);
  const called = useMemo(() => cellNames(variables), [variables]);
  const counting = useCounting(given, tried, shown, headers, trial ? triedPlan || null : plan, session.clock);
  const [open, setOpen] = useState<Variable | null>(null);
  const above = useMemo(() => (place && given.length && !view.above ? aboveIn(shown, place.head, variables) : null), [place, given, view.above, shown, variables]);

  // ---- the list of what you bought ----
  const isList = useMemo(() => tab.name === thingsTabIn(part), [tab.name, part]);
  const things = useMemo(() => (isList && part ? thingsIn(tab, calc, part, session.clock()) : null), [isList, tab, calc, part, session]);
  const marks = useMemo(() => things && { col: things.columns.age, by: ageMarks(things) }, [things]);
  const { narrow, setNarrow, only } = useNarrowed(things, tab, calc);
  const [adding, setAdding] = useState<{ from?: AssetRow } | null>(null);
  const goTo = (row: number) => {
    if (only && !only.has(row)) setNarrow(WHOLE);
    one.current?.go(row, things?.columns.item);
  };
  const add = (its: NonNullable<typeof things>, typed: NewThing, name: string) => {
    const { book: next, row } = addThing(session.get().book, tab, its, typed, adding?.from);
    session.plan(() => next, `adding ${name} to ${tab.name}`, `${name} is in row ${row} now.`);
    setAdding(null);
    setNarrow(WHOLE);
    one.current?.go(row, its.columns.item);
  };
  return (
    <div className={trial ? 'screen planning other-tabs is-trying' : 'screen planning other-tabs'}>
      <header className="screen-head">
        <h1>{title}</h1>
        {names}
        {(place || things) && (
          <div className="actions">
            {isMain && part && !trial && <button onClick={() => setResetting(true)}>Reset the plan…</button>}
            {plan && !trial && (
              <button onClick={trying.begin} title="Change anything, and see what becomes of your plan, without changing it">
                Try things out
              </button>
            )}
            {things && <ThingsTools things={things} narrow={narrow} onNarrow={setNarrow} onFirst={() => only?.size && goTo(Math.min(...only))} onAdd={() => setAdding({})} />}
            <Ticks all={[graphs.tick]} />
          </div>
        )}
      </header>
      {given.length > 0 && (
        <Variables
          all={variables}
          counting={counting}
          tab={shown}
          plan={tab}
          trying={trying}
          tell={(text, more) => session.tell(text, more)}
          canSpend={spending.rows.length > 0}
          onPoint={(v) => !!one.current?.take(called.at.has(v.cell) ? `[${called.at.get(v.cell)}]` : v.cell.replace(/^[A-Z]+/, '$$$&$$'))}
          onOpen={setOpen}
          isInTable={view.above}
          onInTable={(above) => onView({ above })}
        />
      )}
      <OneTab
        ref={one}
        tab={shown}
        plan={trial ? tab : null}
        tabs={typed.tabs}
        calc={triedCalc}
        session={trying.keeper}
        size={view.size}
        onSize={(size) => onView({ size })}
        above={above}
        called={called}
        only={things && only && { head: things.head, rows: only }}
        marks={marks}
        graphs={(at) => graphs.isOn && (things ? <ThingsPanel things={things} tab={tab} calc={calc} clock={session.clock} onGo={goTo} onNarrow={setNarrow} onBought={(from) => setAdding({ from })} /> : place && (
          <>
            <AgeGraph book={tried} tab={shown} place={place} headers={headers} resets={isMain ? book.resets : []} calc={triedCalc} at={at} clock={session.clock} itself={tried === book ? undefined : { tab, calc }} />
            {isMain && part && <RiskCards book={tried} part={part} clock={session.clock} isTrying={tried !== book} more={more} />}
          </>
        ))}
        about={
          <>
            {things && only && (
              <strong>
                {only.size} of {plural(things.all.length, 'thing')} shown.{' '}
                <button className="link small" onClick={() => (setNarrow(WHOLE), one.current?.back())}>
                  Show all
                </button>
              </strong>
            )}
            {about}
          </>
        }
      />
      {trial && plan && <TrialBand trying={trying} changed={changed} plan={plan} tried={triedPlan} onKeep={keep} />}
      {adding && things && <PurchaseDialog things={things} tab={tab} from={adding.from} today={session.today()} onAdd={(typed, name) => add(things, typed, name)} onClose={() => setAdding(null)} />}
      {open && place && (
        <VariableDialog
          variable={open}
          all={variables}
          tab={shown}
          head={place.head}
          isAtTop={isAtTop(open, counting)}
          onSave={(to) => session.plan((b) => setVariable(b, tab.name, open.label, to), `changing ${open.name} in ${tab.name}`)}
          onGo={() => (onView({ above: true }), one.current?.go(open.row, open.col))}
          onClose={() => setOpen(null)}
        />
      )}
      {isResetting && part && <ResetDialog state={state} part={part} session={session} onClose={() => setResetting(false)} />}
    </div>
  );
}

/** Takes a tab out of the list, or brings it back. */
export function Away({ tab, book, isAway, onPut }: { tab: Tab; book: Book; isAway: boolean; onPut: (isAway: boolean) => void }) {
  const users = useMemo(() => (isAway ? usedBy(book, tab.name) : []), [book, tab.name, isAway]);
  return (
    <>
      {isAway && <span>{users.length ? `This tab is put away. ${list(users)} still ${users.length === 1 ? 'looks' : 'look'} at it.` : 'This tab is put away, and no other tab looks at it.'}</span>}
      <button className="link small" onClick={() => onPut(!isAway)}>
        {isAway ? 'Bring it back' : 'Put this tab away'}
      </button>
    </>
  );
}

/** Where someone was in each tab, for as long as the tool is open. Rows and columns have their numbers in the sheet, because some of them can be out of view. */
const places = new Map<string, Selection>();

interface OneTabHandle {
  /** Selects a cell in this row, and brings it into view. The row can be one that comes with the next change. */
  go(row: number, col?: number): void;
  /** Back to the cell that is selected. */
  back(): void;
  /** Puts this name into the formula that is being typed. False when none is. */
  take(name: string): boolean;
}

/** The rows of a plan by age that its table starts with, once the variables stand above it. */
interface Above {
  /** The first one that is shown, and the one with the headings. */
  from: number;
  head: number;
  /** What stands above the table already, by cell, with what it is called there. */
  moved: ReadonlyMap<number, string>;
}

/** Only the row with the headings, and the one above it when that says what the columns below have in common. */
function aboveIn(tab: Tab, head: number, variables: Variable[]): Above {
  const moved = new Map(variables.flatMap((v) => [[cellId(v.row, v.col), v.name], ...(v.words ? [[cellId(v.words.row, v.words.col), v.name] as const] : [])] as [number, string][]));
  const hasWords = head > 1 && Array.from(tab.cells[head - 2] ?? [], (c, i) => typeof c?.v === 'string' && c.f === undefined && !!c.v.trim() && !moved.has(cellId(head - 1, i + 1))).some(Boolean);
  return { from: hasWords ? head - 1 : head, head, moved };
}

interface TabProps {
  ref?: Ref<OneTabHandle>;
  tab: Tab;
  /** The tab as it is in the plan, while someone is trying things out. */
  plan: Tab | null;
  tabs: Tab[];
  calc: Calc;
  session: Keeper;
  size: number;
  onSize: (size: number) => void;
  /** What goes beside the table, for someone in this cell. */
  graphs: (at: { row: number; col: number }) => ReactNode;
  /** What goes below it, about the tab itself. */
  about: ReactNode;
  /** Set when the rows above a plan by age aren't shown. */
  above: Above | null;
  /** The names that formulas have for cells. */
  called: CellNames;
  /** The rows of a list that are asked for. What is above the list, up to its headings, stays. */
  only: { head: number; rows: ReadonlySet<number> } | null;
  /** What there is to say about cells in this column, by row. */
  marks: { col: number | undefined; by: Map<number, Mark> } | null;
  /** Set for a tab of another workbook: which one, and when the prices in it were saved. Missing when they are Google's own. */
  within?: { key: string; prices?: string };
}

export function OneTab({ ref, tab, plan, tabs, calc, session, size, onSize, graphs, about, above, called, only, marks, within }: TabProps) {
  const grid = useRef<TabGridHandle>(null);
  const bar = useRef<EntryBoxHandle>(null);
  const copied = useRef<TabClip>(null);
  const menu = useRef<RowMenuHandle>(null);
  const [head, asked] = [only?.head, only?.rows];
  const from = above?.from ?? 1;
  const { rows, columns } = useMemo(() => shownIn(tab, size, asked ? (row) => row <= head! || asked.has(row) : (row) => row >= from), [tab, size, head, asked, from]);
  const isNew = useMemo(() => newRows(tab.steps), [tab.steps]);
  const { selection, setSelection, setPlace } = useSelection(within ? `${within.key} ${tab.name}` : tab.name, rows, columns);
  /** Set when the selected cell has to be gone to, once it is there. */
  const follow = useRef(true);
  useLayoutEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    grid.current!.focus();
    grid.current!.reveal(selection.to);
  });
  // Someone who is choosing what to show goes on with that, so this doesn't take the focus.
  useLayoutEffect(() => grid.current!.reveal(selection.to), [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => ({
    go(row, col = 1) {
      follow.current = true;
      setPlace({ at: { row, col }, to: { row, col } });
    },
    back() {
      follow.current = true;
    },
    take: (name) => !!bar.current?.take(name) || !!grid.current?.take(name),
  }));

  const lookOf = (row: number, col: number) => tab.looks[cellIn(tab, row, col)?.s ?? 0];
  const valueAt = useCallback((row: number, col: number) => (cellIn(tab, row, col)?.f === undefined ? (cellIn(tab, row, col)?.v ?? null) : calc.value(tab.name, row, col)), [tab, calc]);
  const cell = useMemo(() => {
    const done = new Map<number, TabCellView>();
    const draw = (r: number, c: number): TabCellView => {
      const [row, { col, width }] = [rows[r], columns[c]];
      const has = cellIn(tab, row, col);
      const isTried = !!plan && plan !== tab && !sameTyped(has, cellIn(plan, row, col));
      const isChanged = !isTried && !!tab.changed && cellName(row, col) in tab.changed;
      if (!has) return isTried || isChanged ? { text: '', className: isTried ? 'tried' : 'changed' } : NOTHING;
      const look = tab.looks[has.s ?? 0];
      const v = valueAt(row, col);
      const text = asShown(valueOf(v), look?.format);
      const side = look?.side ?? (v instanceof Fault || typeof v === 'boolean' ? 'center' : typeof v === 'number' ? 'right' : undefined);
      const style: CSSProperties = {
        ...(look?.fill ? { background: `#${look.fill}` } : {}),
        ...(look?.ink ? { color: `#${look.ink}` } : {}),
        ...(look?.bold ? { fontWeight: 700 } : {}),
        ...(look?.italic ? { fontStyle: 'italic' } : {}),
        ...(side ? { textAlign: side } : {}),
      };
      const isKept = has.f !== undefined && calc.kept(tab.name, row, col) !== undefined;
      const mark = col === marks?.col ? marks.by.get(row) : undefined;
      const isAbove = above && row < above.head ? above.moved.get(cellId(row, col)) : undefined;
      const classes = [isTried && 'tried', isChanged && 'changed', isAbove !== undefined && 'moved', isKept && 'kept', v instanceof Fault && 'fault', mark?.className].filter(Boolean).join(' ');
      const needs = text ? Math.ceil(widthInTab(text, look?.bold) * size) + 9 : 0;
      if (needs > width && typeof v === 'number') {
        // A number without its last digits would be another number, so it gets smaller letters, or none.
        const fits = (width - 9) / (needs - 9);
        return { ...(fits < SMALLEST ? { text: '###', style } : { text, style: { ...style, fontSize: `${fits * 100}%` } }), className: classes, title: text };
      }
      let over = width;
      if (needs > width && side !== 'right' && side !== 'center') {
        // A long text goes on over the cells beside it, for as long as there is nothing in them.
        for (let next = c + 1; next < columns.length && over < needs; next++) {
          const beside = cellIn(tab, row, columns[next].col);
          if (beside && (beside.f !== undefined || beside.v !== undefined)) break;
          over += columns[next].width;
        }
      }
      return {
        text,
        ...(Object.keys(style).length ? { style } : {}),
        ...(classes ? { className: classes } : {}),
        ...(mark ? { title: mark.title } : isAbove !== undefined ? { title: `Above the table: ${isAbove}` } : needs > over ? { title: text } : {}),
        ...(over > width ? { over: Math.min(over, needs) } : {}),
      };
    };
    return (r: number, c: number) => {
      const id = r * 1000 + c;
      if (!done.has(id)) done.set(id, draw(r, c));
      return done.get(id)!;
    };
  }, [tab, plan, calc, rows, columns, size, valueAt, marks, above]);
  const hasKept = useMemo(() => tab.cells.some((line, r) => line.some((c, i) => c?.f !== undefined && unknownIn(c.f)?.length !== 0 && calc.kept(tab.name, r + 1, i + 1) !== undefined)), [tab, calc]);

  // ---- typing, copying, filling ----
  const placeAt = (c: Cell) => ({ row: rows[c.row], col: columns[c.col].col });
  const areaOf = (s: Selection): TabArea => {
    const b = blockOf(s);
    return { rows: rows.slice(b.top, b.bottom + 1), cols: columns.slice(b.left, b.right + 1).map((c) => c.col) };
  };
  const put = (entries: TabEntry[], did: Did, how = (b: Book) => enterCells(b, tab.name, entries)) => {
    const what = entries.length === 1 ? cellName(entries[0].row, entries[0].col) : plural(entries.length, 'cell');
    session.plan(how, `${did} ${what} in ${tab.name}`, entries.length > 1 ? `${DONE[did]} ${what}.` : undefined);
  };
  /** What is in a cell, the way that it would be typed. Formulas have the names of the variables. */
  const written = (has: Typed | undefined, row: number, col: number) => (has?.f === undefined ? typedText(has ?? undefined, lookOf(row, col)) : `=${withNames(has.f, called)}`);
  const entry = (c: Cell) => {
    const { row, col } = placeAt(c);
    return written(cellIn(tab, row, col), row, col);
  };
  const onType = (c: Cell, text: string): string | null => {
    if (text === entry(c)) return null;
    const { row, col } = placeAt(c);
    try {
      const had = lookOf(row, col);
      const { look, ...to } = readTyped(withoutNames(text, called, cellIn(tab, row, col)?.f), had, !!within);
      const format = to.f === undefined || had?.format ? undefined : formatOf(to.f, tabs, tab.name);
      const next = format ? { ...had, format } : look;
      put([{ row, col, to: Object.keys(to).length ? to : null, ...(next ? { look: next } : {}) }], 'typing');
      return null;
    } catch (e) {
      if (e instanceof NotAFormula) return e.message;
      throw e;
    }
  };
  /** One cell, or all from the first one to the last. */
  const refer = ({ at, to }: Selection) => {
    const [a, b] = [placeAt(at), placeAt(to)];
    const [top, left, bottom, right] = [Math.min(a.row, b.row), Math.min(a.col, b.col), Math.max(a.row, b.row), Math.max(a.col, b.col)];
    const name = called.at.get(cellName(top, left));
    if (top === bottom && left === right) return name ? `[${name}]` : cellName(top, left);
    return `${cellName(top, left)}:${cellName(bottom, right)}`;
  };
  /** A formula that was copied out of the line above the table has names in it. */
  const withCells = (text: string) => {
    try {
      return withoutNames(text, called);
    } catch {
      return text;
    }
  };
  const onPaste = (s: Selection, text: string) => {
    const b = blockOf(s);
    const from: TabArea = { rows: rows.slice(b.top), cols: columns.slice(b.left).map((c) => c.col) };
    const pasted = pasteArea(tab, from, { rows: b.bottom - b.top + 1, cols: b.right - b.left + 1 }, withCells(text), copied.current);
    // What was cut out has moved now. Pasting it again makes a copy of it.
    if (copied.current?.isCut) copied.current = { ...copied.current, isCut: false };
    const { entries, bad } = pasted;
    put(entries, 'pasting', (b) => pasteInto(b, tab.name, pasted));
    if (bad) session.tell(`${plural(bad, 'cell')} had a formula that the tool can’t read, so ${bad === 1 ? 'it' : 'they'} stayed as before.`, { bad: true });
  };
  const onClear = (s: Selection) => {
    const { rows: down, cols } = areaOf(s);
    const entries = down.flatMap((row) => cols.flatMap((col): TabEntry[] => {
      const c = cellIn(tab, row, col);
      return c?.f !== undefined || c?.v !== undefined ? [{ row, col, to: null }] : [];
    }));
    if (entries.length) put(entries, 'clearing');
  };

  // ---- putting rows in and taking them out ----
  const chosen = blockOf(selection);
  /** Null when all of them are selected, such as with a click on the letter of a column, and when some are out of view. */
  const picks = only || plan || (chosen.top === 0 && chosen.bottom === rows.length - 1) ? null : { first: rows[chosen.top], last: rows[chosen.bottom] };
  /** Does it, and selects these rows after it. */
  const step = (how: (b: Book) => Book, s: RowStep, label: string, says?: string) => {
    let now: Book | undefined;
    session.plan((b) => (now = how(b)), `${label} ${tab.name}`, says);
    const next = now?.tabs.find((t) => t.name === tab.name);
    if (!next || next === tab) return session.tell('There is nothing from here on, so you can type here straight away.');
    copied.current = copied.current && clipAfter(copied.current, next, s);
    setPlace({ at: { row: s.at, col: columns[chosen.left].col }, to: { row: s.isOut ? s.at : s.at + s.n - 1, col: columns[chosen.right].col } });
    grid.current?.focus();
  };
  /** Whether rows can come and go here. */
  const canStep = () => {
    if (only) session.tell('Show all things first, because you can’t see here what is around a row.');
    if (plan) session.tell('Go back to your plan first. Rows can’t come and go while you try things out.');
    return !!picks;
  };
  const onInsert = (isBelow: boolean) => {
    if (!canStep() || !picks) return;
    const [at, n, like] = [isBelow ? picks.last + 1 : picks.first, picks.last - picks.first + 1, isBelow ? picks.last : picks.first];
    step((b) => insertRows(b, tab.name, at, n, like), { at, n }, `putting ${n === 1 ? 'a row' : plural(n, 'row')} into`);
  };
  const onRemove = () => {
    if (!canStep() || !picks) return;
    const [at, n] = [picks.first, picks.last - picks.first + 1];
    const { book: next, lost } = removeRows(session.get().book, tab.name, at, n);
    const what = n === 1 ? `row ${at}` : `rows ${at} to ${picks.last}`;
    const had = n === 1 && wordsIn(tab, at) ? ` (${wordsIn(tab, at)})` : '';
    const about = lost.length ? ` ${plural(lost.length, 'formula')} looked at ${n === 1 ? 'it' : 'them'} and can’t be worked out now: ${list(lost.length > 4 ? [...lost.slice(0, 3), `${lost.length - 3} more`] : lost)}.` : '';
    step(() => next, { at, n, isOut: true }, `removing ${what} from`, `Removed ${what}${had}.${about}`);
  };

  // ---- the line above the table ----
  const { row, col } = placeAt(selection.at);
  const has = cellIn(tab, row, col);
  const v = valueAt(row, col);
  const kept = has?.f !== undefined ? calc.kept(tab.name, row, col) : undefined;
  const was = tab.changed?.[cellName(row, col)];
  const before = plan && cellIn(plan, row, col);
  const picked = useMemo(() => {
    const b = blockOf(selection);
    if (b.top === b.bottom && b.left === b.right) return [];
    const { rows: end, cols } = sizeOf(tab.cells);
    return rows.slice(b.top, b.bottom + 1).flatMap((r) => (r > end ? [] : columns.slice(b.left, b.right + 1).flatMap((c) => {
      const n = c.col > cols ? null : valueAt(r, c.col);
      return typeof n === 'number' ? [{ n, format: tab.looks[cellIn(tab, r, c.col)?.s ?? 0]?.format }] : [];
    })));
  }, [selection, rows, columns, tab, valueAt]);
  const format = lookOf(row, col)?.format;
  const hasPrice = has?.f !== undefined && has.f.toUpperCase().includes(PRICE);
  const says = kept !== undefined && v instanceof Fault ? 'MarketMonitor hasn’t found a price for this yet.'
    : kept !== undefined && within && needsPrices(has!.f!) ? 'The price is from your last copy, until MarketMonitor has a newer one.'
    : kept !== undefined ? unknownIn(has!.f!)?.length ? 'Only Google can fetch this, so it is what your last copy had.' : `The tool doesn’t have ${kept}, so this is what your last copy had.`
    : v instanceof Fault ? (FAULTS[v.name] ?? 'It can’t be worked out.')
    : hasPrice && within?.prices ? `With MarketMonitor’s prices, saved ${when(Date.parse(within.prices))}`
    : has?.f !== undefined ? 'Worked out by this formula'
    : v === null ? 'Empty' : 'Typed in';
  const kinds = new Set(picked.map((p) => kindOf(p.format)));
  const more = picked.length > 1 && (kinds.size > 1 || kinds.has('date')) ? `${picked.length} cells with a number or a date`
    : picked.length > 1 ? sumText(picked.map((p) => p.n), (n) => asShown(Number(n.toPrecision(12)), picked[0].format))
    : plan && !sameTyped(has, before!) ? `Your plan has ${before ? written(before, row, col) : 'nothing'} here.`
    : was !== undefined ? `Google still has ${was ? written(was, row, col) : 'nothing'} here.` : undefined;
  return (
    <>
      <Bar
        ref={bar}
        key={`${row} ${col}`}
        name={cellName(row, col)}
        where={tab.name}
        text={entry(selection.at)}
        onType={(text) => onType(selection.at, text)}
        onDone={() => grid.current?.focus()}
        figure={v === null ? undefined : asShown(valueOf(v), format)}
        says={says}
        more={more}
      >
        {() => <RowMenu ref={menu} rows={picks} about={picks ? wordsIn(tab, picks.first) : ''} isPart={!!only || !!plan} onInsert={onInsert} onRemove={onRemove} />}
      </Bar>
      <Beside graphs={graphs({ row, col })}>
        <TabGrid
          ref={grid}
          label={tab.name}
          size={size}
          rows={rows}
          columns={columns}
          isNew={isNew}
          frozen={{ row: rows.filter((r) => r <= Math.max(tab.frozen.rows, above?.head ?? 0)).length, col: columns.filter((c) => c.col <= tab.frozen.cols).length }}
          cell={cell}
          selection={selection}
          onSelect={setSelection}
          entry={entry}
          onType={onType}
          refer={refer}
          onPoint={(s) => !!bar.current?.take(refer(s))}
          onClear={onClear}
          copy={(s, isCut) => {
            copied.current = copyArea(tab, areaOf(s), (r, c) => asShown(valueOf(valueAt(r, c)), lookOf(r, c)?.format), isCut);
            return copied.current.text;
          }}
          onPaste={onPaste}
          onFill={(from, to) => put(fillArea(tab, areaOf(from), areaOf(to)), 'filling')}
          onRows={(isOut) => (isOut ? onRemove() : onInsert(false))}
          onMenu={(x, y) => canStep() && menu.current?.openAt(x, y)}
        />
      </Beside>
      <footer className="key small muted">
        {plan && plan !== tab && (
          <>
            <span className="swatch tried" /> tried, and not in your plan
          </>
        )}
        {(tab.changed || tab.steps) && !plan && (
          <>
            <span className="swatch changed" /> not in Google yet
          </>
        )}
        {hasKept && (
          <>
            <span className="kept">123</span> {within ? 'from your last copy' : 'only Google can fetch it, so it is from your last copy'}
          </>
        )}
        {about}
        <SizeButtons size={size} onSize={onSize} />
      </footer>
    </>
  );
}

const NOTHING: TabCellView = { text: '' };

/** What is selected, by what is shown. A cell that isn't there now, such as after a fresh copy with fewer rows, has the next one in its place. */
function useSelection(tab: string, rows: number[], columns: { col: number }[]) {
  const [place, set] = useState<Selection>(() => places.get(tab) ?? { at: { row: 1, col: 1 }, to: { row: 1, col: 1 } });
  const setPlace = (s: Selection) => (places.set(tab, s), set(s));
  const selection = useMemo((): Selection => {
    const near = (all: number[], n: number) => {
      const i = all.findIndex((x) => x >= n);
      return i < 0 ? all.length - 1 : i;
    };
    const shown = (c: Cell): Cell => ({ row: near(rows, c.row), col: near(columns.map((x) => x.col), c.col) });
    return { at: shown(place.at), to: shown(place.to) };
  }, [place, rows, columns]);
  const inSheet = (c: Cell): Cell => ({ row: rows[c.row], col: columns[c.col].col });
  return { selection, setSelection: (s: Selection) => setPlace({ at: inSheet(s.at), to: inSheet(s.to) }), setPlace };
}

/** The rows and columns that aren't hidden, with a few more to go on in, or only the rows that are asked for. */
function shownIn(tab: Tab, size: number, isAsked: (row: number) => boolean = () => true) {
  const { rows, cols } = sizeOf(tab.cells);
  const [noRows, noCols] = [new Set(tab.hidden.rows), new Set(tab.hidden.cols)];
  const count = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  return {
    rows: count(Math.max(rows + MORE_ROWS, LEAST_ROWS)).filter((r) => !noRows.has(r) && isAsked(r)),
    columns: count(Math.max(cols + MORE_COLS, LEAST_COLS)).filter((c) => !noCols.has(c)).map((col) => ({ col, width: Math.round((tab.widths[col] ?? USUAL_WIDTH) * size) })),
  };
}
