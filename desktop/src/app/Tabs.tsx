/** The other tabs of the workbook: plans for later and what-ifs, with the formulas that they have in the sheet. */
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import type { AssetRow } from '../../../src/model/extras';
import { asShown } from '../model/asShown';
import { planHeadersIn, planTabIn, thingsTabIn } from '../model/forApp';
import { asksForPast, needsPrices } from '../model/googlePrices';
import { fillsTable, tableOf } from '../model/priceTables';
import { planByAge, planIn } from '../model/graphs';
import { awayIn, cellId, putAway, putInBar, type BarTab } from '../model/resets';
import type { Book } from '../model/book';
import { calcOf } from '../model/tabCalc';
import { clipAfter, copyArea, fillArea, pasteArea, pasteInto, pasteLooks, type TabArea, type TabClip } from '../model/tabClip';
import { enterCells, formatOf, isBlankThere, kindOf, readTyped, typedText, type TabEntry } from '../model/tabEdit';
import { newLines, type LineStep } from '../model/rowSteps';
import { areTogether, columnName, kindOfColumn, listsIn, runsOf, shownWith, type ListView } from '../model/lists';
import { OVER, PRICE, type Calc } from '../model/sheetCalc';
import { cellName, Fault, NotAFormula } from '../model/sheetFormula';
import { headingOf, insertColumns, insertRows, removeColumns, removeRuns, setWidths, wordsIn } from '../model/tabRows';
import { usedBy } from '../model/tabList';
import { coloursIn, dressCells, keepInView, withDigits, type Dress } from '../model/tabLooks';
import { cellIn, inView, lookIn, sameTyped, sizeOf, unknownIn, valueOf, widthOf, type Tab, type Typed } from '../model/tabs';
import { colLetters, type Look } from '../model/xlsx';
import { addThing, thingsIn, WHOLE, type NewThing } from '../model/things';
import { differencesIn, spendingIn, spendingRows, withSpending } from '../model/tryOut';
import { cellNames, isAtTop, setVariable, variablesIn, withNames, withoutNames, withOwnWays, type CellNames, type Variable } from '../model/variables';
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { AppSettings, useAppSettings } from './AppSettings';
import { Bar, sumText } from './Bar';
import { DONE, type Did } from './blockEdit';
import type { EntryBoxHandle } from './EntryBox';
import { list, plural, when } from './format';
import { AgeGraph, Beside, useGraphs } from './Graphs';
import { blockOf, type Cell, type Selection } from './Grid';
import { RiskCards } from './PlanRisks';
import { ResetDialog } from './ResetDialog';
import { LineMenu, type LineMenuHandle, type Lines, type Picked } from './LineMenu';
import { ListMenu, type ListMenuHandle } from './ListMenu';
import { useListView } from './listView';
import { viewWords } from './listWords';
import { LookMenu, PLAIN } from './LookMenu';
import type { Choice } from './Menu';
import type { Keeper, Session, State } from './session';
import { NewTab, TabMenu } from './TabMenu';
import { TabGrid, widthInTab, type Listing, type TabCellView, type TabGridHandle } from './TabGrid';
import type { LookKey } from './tableKeys';
import { SizeButtons, Ticks } from './TableTools';
import { readOver, useSaved } from './tableView';
import { PurchaseDialog, ThingsPanel, ThingsTools, useNarrowed } from './Things';
import { ageMarks, type Mark } from './thingWords';
import { TrialBand, useTrial } from './TryOut';
import { useCounting, VariableDialog, Variables } from './Variables';

/** Empty rows and columns behind the last ones, to go on in. A small tab has as many as it takes to look like a sheet. */
const [MORE_ROWS, MORE_COLS, LEAST_ROWS, LEAST_COLS] = [20, 3, 40, 16];
/** How wide a column can get to fit what is in it. */
const [FIT_LEAST, FIT_MOST] = [30, 600];
/** A text up to this width counts for that, also when the cell beside it is empty. Longer ones are notes that go on over the cells there. */
const HEADING = 160;
const NOT_NOW = 'Go back to your plan first. What cells look like can’t change while you try things out.';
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
  const { part } = state.app;
  const away = useMemo(() => awayIn(book, part), [book, part]);
  // One that is put away is only there with the others that are.
  const [view, setView] = useSaved('other-tabs', readView, (v) => (first ? { ...v, tab: first, away: v.away || away.has(first) } : v));
  const others = book.tabs.filter((t) => !bar.some((b) => b.tab === t.name));
  const listed = others.filter((t) => !away.has(t.name));
  /** Where in the list it was. When it is gone, or got another name, the one that is there now is the next to look at. */
  const nth = useRef(0);
  const tab = others.find((t) => t.name === view.tab && (view.away || !away.has(t.name))) ?? listed[Math.min(nth.current, listed.length - 1)] ?? others[0];
  useLayoutEffect(() => {
    nth.current = Math.max(0, listed.indexOf(tab));
  });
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
  const toMenu: Choice = {
    name: 'Move it to the menu',
    hint: 'It gets a button of its own there',
    go: () => {
      session.plan((b) => putInBar(b, tab.name, true), `giving ${tab.name} its own button`);
      toOwn(tab.name);
    },
  };
  return (
    <TabScreen
      key={tab.name}
      state={state}
      session={session}
      tab={tab}
      title="Other tabs"
      view={view}
      onView={setView}
      names={(menu) => <TabNames all={others} away={away} open={tab} isWhole={view.away} onOpen={setView} menu={menu} add={menu && <NewTab book={book} session={session} after={tab.name} onOpen={(name) => setView({ tab: name })} />} />}
      onOpen={(name) => setView({ tab: name ?? '' })}
      isAway={isAway}
      choices={isAway ? [] : [toMenu]}
      about={isAway && <Away tab={tab} book={book} onBack={() => session.plan((b) => putAway(b, tab.name, false), `bringing back ${tab.name}`, `${tab.name} is back in the list.`)} />}
    />
  );
}

interface NamesProps {
  all: Tab[];
  away: ReadonlySet<string>;
  open: Tab;
  isWhole: boolean;
  onOpen: (to: { tab?: string; away?: boolean }) => void;
  /** Behind the name of the one that is open, and behind all of them. */
  menu: ReactNode;
  add: ReactNode;
}

/** The names of the tabs, to choose one. Those that are put away come after the others, once you ask for them. */
export function TabNames({ all, away, open, isWhole, onOpen, menu, add }: NamesProps) {
  const nameOf = (t: Tab) => (
    <span key={t.name} className="tab-name">
      <button className={away.has(t.name) ? 'away' : undefined} aria-current={t === open ? 'page' : undefined} onClick={() => onOpen({ tab: t.name })}>
        {t.name}
        {(t.changed || t.steps || t.was || (t.made && !t.made.isThere)) && <i className="swatch changed" title="Something in it isn’t in Google yet" />}
      </button>
      {t === open && menu}
    </span>
  );
  return (
    <nav className="tab-names" aria-label="Tabs">
      {all.filter((t) => !away.has(t.name)).map(nameOf)}
      {add}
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
export function OwnTab({ state, session, own, onOpen }: { state: State; session: Session; own: BarTab; onOpen: (tab?: string) => void }) {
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
      onOpen={onOpen}
      isAway={false}
      choices={[{ name: 'Move it to Other tabs', go: () => (session.plan((b) => putInBar(b, own.tab, false), `moving ${own.tab} to Other tabs`), onOpen(own.tab)) }]}
    />
  );
}

interface ScreenProps {
  state: State;
  session: Session;
  tab: Tab;
  title: string;
  /** The tabs to choose from, with the menu of the one that is open. */
  names?: (menu: ReactNode) => ReactNode;
  view: View;
  onView: (to: Partial<View>) => void;
  /** Goes to another tab, or to the next one when it has no name. */
  onOpen: (tab?: string) => void;
  isAway: boolean;
  /** What else can be done with the tab here. */
  choices: Choice[];
  /** What goes below the table, about the tab itself. */
  about?: ReactNode;
}

function TabScreen({ state, session, tab, title, names, view, onView, onOpen, isAway, choices, about }: ScreenProps) {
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
  // ---- the settings of the app ----
  const settings = useAppSettings(book, part, tab);
  // While something is tried out, the tab stays what it is.
  const menu = !trial && <TabMenu book={book} session={session} tab={tab} onOpen={onOpen} isAway={isAway} more={choices} />;
  return (
    <div className={trial ? 'screen planning other-tabs is-trying' : 'screen planning other-tabs'}>
      <header className="screen-head">
        <h1>{title}</h1>
        {names ? names(menu) : menu && <span className="tab-names own">{menu}</span>}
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
        marks={settings?.marks ?? marks}
        graphs={(at) => (settings ? <AppSettings book={book} view={settings.view} troubles={settings.troubles} calc={calc} session={session} row={at.row} onGo={(row) => one.current?.go(row, settings.view.at.key || 1)} /> : graphs.isOn && (things ? <ThingsPanel things={things} tab={tab} calc={calc} clock={session.clock} onGo={goTo} onNarrow={setNarrow} onBought={(from) => setAdding({ from })} /> : place && (
          <>
            <AgeGraph book={tried} tab={shown} place={place} headers={headers} resets={isMain ? book.resets : []} calc={triedCalc} at={at} clock={session.clock} itself={tried === book ? undefined : { tab, calc }} />
            {isMain && part && <RiskCards book={tried} part={part} clock={session.clock} isTrying={tried !== book} more={more} />}
          </>
        )))}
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

/** What goes below a tab that is out of the list. */
export function Away({ tab, book, onBack }: { tab: Tab; book: Book; onBack: () => void }) {
  const users = useMemo(() => usedBy(book, tab.name), [book, tab.name]);
  return (
    <>
      <span>{users.length ? `This tab is put away. ${list(users)} still ${users.length === 1 ? 'looks' : 'look'} at it.` : 'This tab is put away, and no other tab looks at it.'}</span>
      <button className="link small" onClick={onBack}>
        Bring it back
      </button>
    </>
  );
}

/** Where someone was in each tab, for as long as the tool is open. Rows and columns have their numbers in the sheet, because some of them can be out of view. */
const places = new Map<string, Selection>();
/** What was copied last, and the workbook that it is from. In another workbook only its text can be pasted. */
let copied: { in: string; clip: TabClip | null } = { in: '', clip: null };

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
  const workbook = within?.key ?? '';
  const menu = useRef<LineMenuHandle>(null);
  const lister = useRef<ListMenuHandle>(null);
  const [head, asked] = [only?.head, only?.rows];
  const from = above?.from ?? 1;
  const all = useMemo(() => shownIn(tab, size, asked ? (row) => row <= head! || asked.has(row) : (row) => row >= from), [tab, size, head, asked, from]);
  const { columns } = all;
  const key = within ? `${within.key} ${tab.name}` : tab.name;
  const { view, isOld, setView, follow: followList } = useListView(key, tab, calc);
  const rows = useMemo(() => (view ? shownWith(all.rows, view) : all.rows), [all, view]);
  // All of a tab that Google doesn't have is new, so nothing has to say so there.
  const isNew = useMemo(() => {
    const steps = isBlankThere(tab) ? [] : tab.steps;
    return { rows: newLines(steps), columns: newLines(steps, true) };
  }, [tab]);
  const { selection, setSelection, setPlace } = useSelection(key, rows, columns);
  /** Set when the selected cell has to be gone to, once it is there. */
  const follow = useRef(true);
  /** The row that someone wants to see, wherever it is. */
  const wanted = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!follow.current) return;
    const row = wanted.current;
    wanted.current = null;
    // When it isn't among the rows that are asked for, the others are there again too.
    if (view && row !== null && row >= view.list.first && row <= view.list.last && !view.rows.includes(row)) return void setView({ ...view, rules: [] });
    follow.current = false;
    grid.current!.focus();
    grid.current!.reveal(selection.to);
  });
  // Someone who is choosing what to show goes on with that, so this doesn't take the focus.
  useLayoutEffect(() => grid.current!.reveal(selection.to), [asked, view]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => ({
    go(row, col = 1) {
      follow.current = true;
      wanted.current = row;
      setPlace({ at: { row, col }, to: { row, col } });
    },
    back() {
      follow.current = true;
    },
    take: (name) => !!bar.current?.take(name) || !!grid.current?.take(name),
  }));

  const lookOf = (row: number, col: number) => lookIn(tab, row, col);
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
      const isKept = has.f !== undefined && ![undefined, OVER].includes(calc.kept(tab.name, row, col));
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
  const hasKept = useMemo(() => tab.cells.some((line, r) => line.some((c, i) => c?.f !== undefined && c.v !== '' && unknownIn(c.f)?.length !== 0 && ![undefined, OVER].includes(calc.kept(tab.name, r + 1, i + 1)))), [tab, calc]);

  // ---- typing, copying, filling ----
  const placeAt = (c: Cell) => ({ row: rows[c.row], col: columns[c.col].col });
  const areaOf = (s: Selection): TabArea => {
    const b = blockOf(s);
    return { rows: rows.slice(b.top, b.bottom + 1), cols: columns.slice(b.left, b.right + 1).map((c) => c.col) };
  };
  const put = (all: TabEntry[], did: Did, how = (b: Book, entries: TabEntry[]) => enterCells(b, tab.name, entries)) => {
    // A table goes with its formula, and otherwise stays the way that the formula fills it.
    const stays = (e: TabEntry) => {
      const table = tableOf(tab, e.row, e.col);
      return !!table && !all.some((x) => x.row === table.row && x.col === table.col);
    };
    const entries = all.filter((e) => !stays(e));
    const n = all.length - entries.length;
    const left = n ? `${plural(n, 'cell')} ${n === 1 ? 'is' : 'are'} in a table that fills itself in, so ${n === 1 ? 'it' : 'they'} stayed as before.` : '';
    if (!entries.length) return left && session.tell(left);
    const what = entries.length === 1 ? cellName(entries[0].row, entries[0].col) : plural(entries.length, 'cell');
    session.plan((b) => how(b, entries), `${did} ${what} in ${tab.name}`, entries.length > 1 || left ? `${DONE[did]} ${what}. ${left}`.trim() : undefined);
  };
  /** What is in a cell, the way that it would be typed. Formulas have the names of the variables. */
  const written = (has: Typed | undefined, row: number, col: number) => (has?.f === undefined ? typedText(has ?? undefined, lookOf(row, col)) : `=${withNames(has.f, called)}`);
  const entry = (c: Cell) => {
    const { row, col } = placeAt(c);
    const has = cellIn(tab, row, col);
    // A day in a table has a time as well, which would come out as a long number.
    return tableOf(tab, row, col) ? asShown(has?.v, lookOf(row, col)?.format) : written(has, row, col);
  };
  const onType = (c: Cell, text: string): string | null => {
    if (text === entry(c)) return null;
    const { row, col } = placeAt(c);
    const table = tableOf(tab, row, col);
    if (table) return `This is in the table of ${cellName(table.row, table.col)}, which fills itself in.`;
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
    // Rows that aren't next to each other in the sheet, and those between them that aren't shown, are no range.
    const runs = view || only ? runsOf(areaOf({ at, to }).rows) : [[top, bottom]];
    return runs.map(([first, last]) => (first === last && left === right ? cellName(first, left) : `${cellName(first, left)}:${cellName(last, right)}`)).join(',');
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
    const pasted = pasteArea(tab, from, { rows: b.bottom - b.top + 1, cols: b.right - b.left + 1 }, withCells(text), copied.in === workbook ? copied.clip : null);
    // What was cut out has moved now. Pasting it again makes a copy of it.
    if (copied.clip?.isCut) copied.clip = { ...copied.clip, isCut: false };
    const { entries, bad } = pasted;
    put(entries, 'pasting', (b, fits) => pasteInto(b, tab.name, { ...pasted, entries: fits }));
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

  // ---- putting rows and columns in and taking them out ----
  const chosen = blockOf(selection);
  /** Null when all of them are selected, such as all rows with a click on the letter of a column. */
  const pickedIn = (from: number, to: number, all: number[], words: (line: number) => string): Picked | null => (plan || (from === 0 && to === all.length - 1) ? null : { first: all[from], last: all[to], about: words(all[from]) });
  /** In a sorted list the first row that is selected can be the last one in the sheet, and with only some rows there can be others between them. */
  const pickedInList = (): Picked | null => {
    const some = rows.slice(chosen.top, chosen.bottom + 1);
    if (plan || some.length === rows.length) return null;
    const [first, last] = [Math.min(...some), Math.max(...some)];
    return { first, last, about: wordsIn(tab, some[0]), ...(areTogether(some) ? {} : { apart: some.length }), ...(some.some((r) => r >= view!.list.first && r <= view!.list.last) ? { isListed: true } : {}) };
  };
  const picks: Record<Lines, Picked | null> = {
    // Some of them can be out of view, and then nobody can tell what is around a row.
    rows: only ? null : view ? pickedInList() : pickedIn(chosen.top, chosen.bottom, rows, (row) => wordsIn(tab, row)),
    columns: pickedIn(chosen.left, chosen.right, columns.map((c) => c.col), (col) => headingOf(tab, col)),
  };
  /** Does it, and selects these rows or columns after it. A new row in a list is shown `beside` the one that it was put next to. */
  const step = (how: (b: Book) => Book, steps: LineStep[], label: string, says?: string, beside?: { row: number; isBehind: boolean }) => {
    let now: Book | undefined;
    session.plan((b) => (now = how(b)), `${label} ${tab.name}`, says);
    const next = now?.tabs.find((t) => t.name === tab.name);
    if (!next || next === tab) return session.tell('There is nothing from here on, so you can type here straight away.');
    if (copied.in === workbook) copied.clip = steps.reduce((clip, s) => clip && clipAfter(clip, next, s), copied.clip);
    if (view) followList(next, steps, beside);
    // Of several, the last one is the highest up.
    const s = steps.at(-1)!;
    const [first, last] = [s.at, s.isOut ? s.at : s.at + s.n - 1];
    setPlace(s.cols ? { at: { row: rows[chosen.top], col: first }, to: { row: rows[chosen.bottom], col: last } } : { at: { row: first, col: columns[chosen.left].col }, to: { row: last, col: columns[chosen.right].col } });
    grid.current?.focus();
  };
  /** Says so when rows or columns can't come and go now. */
  const canStep = (what: Lines) => {
    if (only && what === 'rows') session.tell('Show all things first, because you can’t see here what is around a row.');
    if (plan) session.tell('Go back to your plan first. Rows and columns can’t come and go while you try things out.');
    return !!picks[what];
  };
  const onInsert = (what: Lines, isBehind: boolean) => {
    const picked = picks[what];
    if (!canStep(what) || !picked) return;
    if (picked.apart) return session.tell('These rows aren’t next to each other in the sheet. Select one of them to put a row beside it.');
    const [at, n, like] = [isBehind ? picked.last + 1 : picked.first, picked.last - picked.first + 1, isBehind ? picked.last : picked.first];
    const [insert, one] = what === 'rows' ? [insertRows, 'row'] : [insertColumns, 'column'];
    step((b) => insert(b, tab.name, at, n, like), [{ at, n, ...(what === 'columns' ? { cols: true } : {}) }], `putting ${n === 1 ? `a ${one}` : plural(n, one)} into`, undefined, { row: like, isBehind });
  };
  const onRemove = (what: Lines) => {
    const picked = picks[what];
    if (!canStep(what) || !picked) return;
    const isRow = what === 'rows';
    const runs = isRow && picked.apart ? runsOf(areaOf(selection).rows) : [[picked.first, picked.last] as [number, number]];
    const n = picked.apart ?? picked.last - picked.first + 1;
    const { book } = session.get();
    const { book: next, lost } = isRow ? removeRuns(book, tab.name, runs) : removeColumns(book, tab.name, picked.first, n);
    const name = isRow ? String : colLetters;
    const which = picked.apart ? plural(n, 'row') : n === 1 ? `${isRow ? 'row' : 'column'} ${name(picked.first)}` : `${what} ${name(picked.first)} to ${name(picked.last)}`;
    const had = n === 1 && picked.about ? ` (${picked.about})` : '';
    const about = lost.length ? ` ${plural(lost.length, 'formula')} looked at ${n === 1 ? 'it' : 'them'} and can’t be worked out now: ${list(lost.length > 4 ? [...lost.slice(0, 3), `${lost.length - 3} more`] : lost)}.` : '';
    const steps = runs.toReversed().map(([first, last]): LineStep => ({ at: first, n: last - first + 1, isOut: true, ...(isRow ? {} : { cols: true }) }));
    step(() => next, steps, `removing ${which} from`, `Removed ${which}${had}.${about}`);
  };

  // ---- how wide columns are ----
  /** What it takes for a column to show what is in it. */
  const fitOf = (col: number) => {
    const [own, over]: number[][] = [[], []];
    for (const row of rows) {
      const has = cellIn(tab, row, col);
      if (!has) continue;
      const [v, look, beside] = [valueAt(row, col), lookOf(row, col), cellIn(tab, row, col + 1)];
      const text = asShown(valueOf(v), look?.format);
      if (text) (typeof v !== 'string' || beside?.v !== undefined || beside?.f !== undefined ? own : over).push(Math.ceil(widthInTab(text, look?.bold)) + 11);
    }
    const most = Math.max(0, ...own);
    const fits = Math.max(most, ...over.filter((w) => !most || w <= Math.max(most * 1.5, HEADING)));
    return fits ? Math.max(FIT_LEAST, Math.min(FIT_MOST, fits)) : null;
  };
  const onWidth = (cols: number[], width: number | null) => {
    const widths = Object.fromEntries(cols.flatMap((col) => {
      const next = width ?? fitOf(col);
      return next === null || next === widthOf(tab, col) ? [] : [[col, next]];
    }));
    if (!Object.keys(widths).length) return;
    session.plan((b) => setWidths(b, tab.name, widths), `the width of ${cols.length === 1 ? `column ${colLetters(cols[0])}` : plural(cols.length, 'column')} in ${tab.name}`);
  };

  /** Keeps the first rows or columns in view, up to this one. */
  const onStay = (what: Lines, upTo: number) => {
    const name = what === 'rows' ? String : colLetters;
    session.plan((b) => keepInView(b, tab.name, what === 'rows' ? { rows: upTo } : { cols: upTo }), `what stays in view in ${tab.name}`);
    const isTooMuch = upTo > 0 && !grid.current!.holds(what === 'rows' ? { row: leading(rows, upTo), col: 0 } : { row: 0, col: columns.filter((c) => c.col <= upTo).length });
    if (isTooMuch) session.tell(`${what === 'rows' ? 'Rows 1' : 'Columns A'} to ${name(upTo)} take up most of this window, so they only stay in view once it is bigger.`);
    grid.current?.focus();
  };

  // ---- what cells look like ----
  /** The cells to change. What is selected as a whole goes no further than what is in the tab. */
  const looked = (): TabArea => {
    const { rows: down, cols } = areaOf(selection);
    const size = sizeOf(tab.cells);
    const [allRows, allCols] = [down.length === rows.length, cols.length === columns.length];
    return { rows: allRows ? down.filter((r) => r <= size.rows) : down, cols: allCols ? cols.filter((c) => c <= size.cols) : cols };
  };
  const areaName = ({ rows: down, cols }: TabArea) => {
    if (view && down.length && !areTogether(down)) return plural(down.length * cols.length, 'cell');
    const [first, last] = [cellName(down.length ? Math.min(...down) : 1, cols[0] ?? 1), cellName(down.length ? Math.max(...down) : 1, cols.at(-1) ?? 1)];
    return first === last ? first : `${first} to ${last}`;
  };
  const onDress = (how: Dress | ((look: Look, row: number, col: number) => Dress)) => {
    const area = looked();
    session.plan((b) => dressCells(b, tab.name, area, how), `the look of ${areaName(area)} in ${tab.name}`);
  };
  const onDigits = (by: 1 | -1) => onDress((look, r, c) => ({ format: withDigits(look.format, by, valueOf(valueAt(r, c))) }));
  const like = copied.in === workbook ? copied.clip : null;
  const onLike = () => {
    if (!like) return session.tell('Copy a cell first, and then this gives others the same look.');
    const { rows: down, cols } = looked();
    const from: TabArea = { rows: rows.slice(chosen.top), cols: columns.slice(chosen.left).map((c) => c.col) };
    session.plan((b) => enterCells(b, tab.name, pasteLooks(tab, from, { rows: down.length, cols: cols.length }, like)), `the look of ${areaName({ rows: down, cols })} in ${tab.name}`);
  };
  const onLook = (what: LookKey) => {
    if (plan) return session.tell(NOT_NOW);
    const look = lookOf(rows[selection.at.row], columns[selection.at.col].col);
    if (what === 'like') onLike();
    else if (what === 'plain') onDress(PLAIN);
    else onDress({ [what]: look[what] ? null : true });
  };
  const own = useMemo(() => ({ fill: coloursIn(tab, 'fill'), ink: coloursIn(tab, 'ink') }), [tab]);

  // ---- sorting a list, or showing only some of it ----
  /** With all of a column selected it is about its longest list, and else about the one around the selected cell. */
  const openList = (x: number, y: number, c: number) => {
    const isWhole = chosen.top === 0 && chosen.bottom === rows.length - 1;
    lister.current!.openAt(x, y, columns[c].col, isWhole ? null : rows[selection.at.row]);
  };
  const onView = (to: ListView | null) => {
    const now = setView(to);
    const { row, col } = placeAt(selection.at);
    // Rows that were selected together can be anywhere now, so one cell stays selected. In another order, that is the one that comes first.
    const isWhole = chosen.top === 0 && chosen.bottom === rows.length - 1;
    const isSorted = JSON.stringify(now?.sorts ?? []) !== JSON.stringify(view?.sorts ?? []) && !!now?.sorts.length;
    const isGone = !!now && row >= now.list.first && row <= now.list.last && !now.rows.includes(row);
    const at = { row: (isWhole || isSorted || isGone ? now?.rows[0] : undefined) ?? row, col };
    setPlace({ at, to: at });
  };
  const listed = useMemo(() => {
    if (!view) return null;
    const by = new Map<number, Listing>(view.rules.map((r) => [r.col, { isPart: true }]));
    if (view.sorts.length) by.set(view.sorts[0].col, { ...by.get(view.sorts[0].col), sort: view.sorts[0].isDown ? 'down' : 'up' });
    return { ...view.list, by };
  }, [view]);
  const inWords = useMemo(() => {
    if (!view) return null;
    const lists = listsIn(tab, calc);
    return viewWords(view, (c) => ({ name: columnName(tab, calc, lists, view.list, c), ...kindOfColumn(tab, calc, view.list, c) }));
  }, [view, tab, calc]);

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
  const table = tableOf(tab, row, col);
  const isPast = asksForPast(has?.f);
  const says = table ? (has?.grown ? `Filled in by the formula in ${cellName(table.row, table.col)}, with MarketMonitor’s prices` : `Filled in by the formula in ${cellName(table.row, table.col)}, in Google`)
    : within && fillsTable(has?.f) && !(v instanceof Fault) ? 'Fills in this table. What Google had stays, and MarketMonitor’s prices go on from there.'
    : kept === OVER ? 'From your last copy. Those days are over, so it stays like that.'
    : kept !== undefined && v instanceof Fault ? 'MarketMonitor hasn’t found a price for this yet.'
    : kept !== undefined && within && isPast ? 'From your last copy, until MarketMonitor has the prices of those days.'
    : kept !== undefined && within && needsPrices(has!.f!) ? 'The price is from your last copy, until MarketMonitor has a newer one.'
    : kept !== undefined ? unknownIn(has!.f!)?.length ? 'Only Google can fetch this, so it is what your last copy had.' : `The tool doesn’t have ${kept}, so this is what your last copy had.`
    : v instanceof Fault ? (FAULTS[v.name] ?? 'It can’t be worked out.')
    : hasPrice && isPast ? 'With MarketMonitor’s prices of those days'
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
        {() => (
          <>
            <LookMenu
              cells={areaName(looked())}
              look={lookOf(row, col)}
              own={own}
              whyNot={plan ? NOT_NOW : undefined}
              onDress={onDress}
              onDigits={onDigits}
              onLike={like ? onLike : undefined}
              onDone={() => grid.current?.focus()}
            />
            <button
              className={view ? 'sorts on' : 'sorts'}
              aria-label="Sort and filter"
              title="Sort the list around the selected cell, or show only some of its rows. The arrow beside the letter of a column does that too."
              onClick={(e) => {
                const { left, bottom } = e.currentTarget.getBoundingClientRect();
                openList(left, bottom + 4, selection.at.col);
              }}
            >
              Sort<span className="more"> and filter</span> <span aria-hidden="true">▾</span>
            </button>
            <LineMenu
              ref={menu}
              {...picks}
              stays={{ rows: inView(tab).rows, columns: inView(tab).cols }}
              whyNot={only ? 'Show the whole list to put rows in or take them out' : undefined}
              onInsert={onInsert}
              onRemove={onRemove}
              onStay={onStay}
              onFit={() => onWidth(columns.slice(chosen.left, chosen.right + 1).map((c) => c.col), null)}
              at={columns[selection.at.col].col}
              onList={(x, y) => openList(x, y, selection.at.col)}
            />
          </>
        )}
      </Bar>
      <ListMenu ref={lister} tab={tab} calc={calc} view={view} onView={onView} onDone={() => grid.current?.focus()} />
      <Beside graphs={graphs({ row, col })} name={tab.name === CONFIG_TAB ? 'About the settings' : undefined}>
        <TabGrid
          ref={grid}
          label={tab.name}
          size={size}
          rows={rows}
          columns={columns}
          isNew={isNew}
          frozen={{ row: leading(rows, Math.max(inView(tab).rows, above?.head ?? 0)), col: columns.filter((c) => c.col <= inView(tab).cols).length }}
          listed={listed}
          onList={(c, x, y) => openList(x, y, c)}
          cell={cell}
          selection={selection}
          onSelect={setSelection}
          entry={entry}
          onType={onType}
          refer={refer}
          onPoint={(s) => !!bar.current?.take(refer(s))}
          onClear={onClear}
          copy={(s, isCut) => {
            const clip = copyArea(tab, areaOf(s), (r, c) => asShown(valueOf(valueAt(r, c)), lookOf(r, c)?.format), isCut);
            copied = { in: workbook, clip };
            return clip.text;
          }}
          onPaste={onPaste}
          onFill={(from, to) => {
            const [a, b] = [blockOf(from), blockOf(to)];
            put(fillArea(tab, areaOf(from), areaOf(to), b.top < a.top || b.left < a.left), 'filling');
          }}
          onLines={(what, isOut) => (isOut ? onRemove(what) : onInsert(what, false))}
          onLook={onLook}
          onMenu={(x, y, what) => menu.current!.openAt(x, y, what) || canStep(what[0])}
          onWidth={plan ? undefined : onWidth}
        />
      </Beside>
      <footer className="key small muted">
        {plan && plan !== tab && (
          <>
            <span className="swatch tried" /> tried, and not in your plan
          </>
        )}
        {(tab.changed || isNew.rows.size > 0 || isNew.columns.size > 0) && !plan && (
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
        {view && inWords && (
          <span className="listed">
            {inWords.shown && (
              <>
                <strong>{inWords.shown}</strong> {inWords.by}{' '}
                <button className="link small" onClick={() => (onView({ ...view, rules: [] }), grid.current?.focus())}>
                  Show all
                </button>{' '}
              </>
            )}
            {inWords.sorted && (
              <>
                {inWords.sorted}{' '}
                <button className="link small" onClick={() => (onView({ ...view, sorts: [] }), grid.current?.focus())}>
                  The sheet’s order
                </button>{' '}
              </>
            )}
            {isOld && (
              <button className="link small" title="Something changed since, so other rows would be shown now, or in another order" onClick={() => (onView(view), grid.current?.focus())}>
                {inWords.shown && inWords.sorted ? 'Sort and filter' : inWords.sorted ? 'Sort' : 'Filter'} again
              </button>
            )}
          </span>
        )}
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
      const next = Math.min(...all.filter((x) => x >= n));
      return next === Infinity ? all.length - 1 : all.indexOf(next);
    };
    const shown = (c: Cell): Cell => ({ row: near(rows, c.row), col: near(columns.map((x) => x.col), c.col) });
    return { at: shown(place.at), to: shown(place.to) };
  }, [place, rows, columns]);
  const inSheet = (c: Cell): Cell => ({ row: rows[c.row], col: columns[c.col].col });
  return { selection, setSelection: (s: Selection) => setPlace({ at: inSheet(s.at), to: inSheet(s.to) }), setPlace };
}

/** How many of the first rows that are shown are no further down in the sheet than this one. */
const leading = (rows: number[], upTo: number) => {
  const n = rows.findIndex((r) => r > upTo);
  return n < 0 ? rows.length : n;
};

/** The rows and columns that aren't hidden, with a few more to go on in, or only the rows that are asked for. */
function shownIn(tab: Tab, size: number, isAsked: (row: number) => boolean = () => true) {
  const { rows, cols } = sizeOf(tab.cells);
  const [noRows, noCols] = [new Set(tab.hidden.rows), new Set(tab.hidden.cols)];
  const count = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  return {
    rows: count(Math.max(rows + MORE_ROWS, LEAST_ROWS)).filter((r) => !noRows.has(r) && isAsked(r)),
    columns: count(Math.max(cols + MORE_COLS, LEAST_COLS)).filter((c) => !noCols.has(c)).map((col) => ({ col, width: Math.round(widthOf(tab, col) * size) })),
  };
}
