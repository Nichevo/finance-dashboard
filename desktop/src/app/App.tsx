import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { inShort } from '../model/backups';
import { monthOf } from '../model/dates';
import { phoneWaiting } from '../model/fromPhone';
import { leadsOf } from '../model/leads';
import { sessionsIn, stepsWaiting } from '../model/monthly';
import { inBar } from '../model/resets';
import { readyForGoogle, waiting, workingMonth } from '../model/googleSync';
import { KINDS } from '../model/statements';
import { titlesOf } from '../model/workbooks';
import { BackupsButton, inWords } from './Backups';
import { Bills } from './Bills';
import { Breakdowns } from './Breakdowns';
import type { Place } from './chosen';
import { clock, clockOrDay, when } from './format';
import { Google } from './Google';
import { Guard } from './Guard';
import { Holdings } from './Holdings';
import { differing, Monthly } from './Monthly';
import { Planning } from './Planning';
import { Settings } from './Settings';
import type { Session, State, Toast } from './session';
import { Statements } from './Statements';
import { OwnTab, Tabs } from './Tabs';
import { isUndo } from './undoKey';
import { Welcome } from './Welcome';
import { WorkbookScreen } from './Workbook';

type Screen = 'month' | 'statements' | 'planning' | 'breakdowns' | 'holdings' | 'bills' | 'tabs' | 'google' | 'settings' | `tab ${string}` | `workbook ${string}`;
/** The screen of a tab with a button of its own. */
const screenOf = (tab: string): Screen => `tab ${tab}`;

function SaveStatus({ state, session }: { state: State; session: Session }) {
  const { save, past } = state;
  const last = past[past.length - 1];
  return (
    <div className="save">
      <button className="plain undo" disabled={!last} onClick={() => void session.undo()} title={last ? `Undo ${last.label} (Ctrl+Z)` : 'Nothing to undo'}>
        ↶ Undo
      </button>
      <span role="status" title={save.is === 'saved' && save.at ? `Your master file was saved at ${clock(save.at)}` : undefined} className={save.is === 'failed' || save.is === 'elsewhere' ? 'bad' : 'muted'}>
        {save.is === 'saved' ? 'Saved' : save.is === 'failed' || save.is === 'elsewhere' ? 'Not saved' : 'Saving…'}
      </span>
    </div>
  );
}

/** The small pictures at the bottom of the menu. */
const ICONS = {
  settings:
    'M10.3 3h3.4l.5 2.6 1.7 1 2.5-.9 1.7 3-2 1.7v2.2l2 1.7-1.7 3-2.5-.9-1.7 1-.5 2.6h-3.4l-.5-2.6-1.7-1-2.5.9-1.7-3 2-1.7v-2.2l-2-1.7 1.7-3 2.5.9 1.7-1zM15 11.5a3 3 0 1 1-6 0a3 3 0 1 1 6 0z',
  sync: 'M5 13a7 7 0 0 0 12.3 4.2M19 11A7 7 0 0 0 6.7 6.8M6.5 3v4h4M17.5 21v-4h-4',
};
const Icon = ({ of }: { of: keyof typeof ICONS }) => (
  <svg className={`icon ${of}`} viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[of]} />
  </svg>
);

/** Says when everything was last up to date, and brings it up to date again. */
function SyncButton({ state, session }: { state: State; session: Session }) {
  const { sync, save } = state;
  const why = session.notSynced();
  const isBad = why.length > 0 || save.is === 'failed' || save.is === 'elsewhere';
  const does = 'Looks for changes from another PC, new statements and new prices, and brings your spreadsheet, the copy for your app and the spare backup up to date. Google isn’t part of it.';
  return (
    <button className={sync.busy ? 'busy' : undefined} aria-disabled={sync.busy} title={[...why, does].join('\n')} onClick={() => void session.sync()}>
      <Icon of="sync" />
      <span aria-live="polite">{sync.busy ? 'Syncing…' : isBad ? 'Not synced' : sync.at ? `Synced ${clockOrDay(sync.at)}` : 'Sync now'}</span>
      {isBad && !sync.busy && <span className="count hot">!</span>}
    </button>
  );
}

function SaveProblem({ state, session }: { state: State; session: Session }) {
  const { save } = state;
  if (save.is === 'elsewhere') {
    return (
      <div className="notice warn" role="alert">
        <span>
          <strong>Your master file was changed by another PC.</strong> Nothing here is saved until you choose which one to keep. The other one goes into the backups folder.
        </span>
        <button onClick={() => void session.takeTheirs()}>Open the other one</button>
        <button className="primary" onClick={() => void session.save(true)}>
          Keep this one
        </button>
      </div>
    );
  }
  if (save.is === 'failed') {
    return (
      <div className="notice warn" role="alert">
        <span>
          <strong>Your last change isn’t saved.</strong> {save.why}
        </span>
        <button className="primary" onClick={() => void session.save()}>
          Try again
        </button>
      </div>
    );
  }
  return null;
}

/** What was left over when the tool closed, and a master file that lost many of its rows. */
function FoundOnOpening({ state, session }: { state: State; session: Session }) {
  const { unsaved, shrunk, book } = state;
  const [mine, theirs] = [unsaved && inWords(unsaved.has), unsaved && inWords(inShort(book))];
  return (
    <>
      {unsaved && (
        <div className="notice warn" role="alert">
          <span>
            <strong>Your last changes weren’t saved when the tool closed, {when(unsaved.at)}.</strong> They are still on this PC. Which version do you want?
            {mine !== theirs && (
              <>
                <small>With your last changes: {mine}.</small>
                <small>Open now: {theirs}.</small>
              </>
            )}
            <small>The other one goes into the backups folder.</small>
          </span>
          <button onClick={() => void session.leaveUnsaved()}>Stay with the one that is open</button>
          <button className="primary" onClick={() => void session.useUnsaved()}>
            Use my last changes
          </button>
        </div>
      )}
      {shrunk && (
        <div className="notice warn" role="alert">
          <span>
            <strong>Your master file has far fewer bank rows than before.</strong> It had {shrunk.was.toLocaleString('en-NZ')} when this PC last saved it, and {shrunk.now.toLocaleString('en-NZ')} now.
          </span>
          <button onClick={() => void session.acceptRows()}>That is right</button>
          <BackupsButton session={session} className="primary">
            See the earlier versions
          </BackupsButton>
        </div>
      )}
    </>
  );
}

function ToastView({ toast, session }: { toast: Toast; session: Session }) {
  useEffect(() => {
    const t = setTimeout(() => session.dismiss(toast.id), toast.bad ? 12_000 : 6_000);
    return () => clearTimeout(t);
  }, [toast, session]);
  return (
    <div className={toast.bad ? 'toast bad' : 'toast'} role={toast.bad ? 'alert' : 'status'}>
      <span>{toast.text}</span>
      {toast.undo && <button onClick={() => void session.undo()}>Undo</button>}
      <button className="plain" aria-label="Close" onClick={() => session.dismiss(toast.id)}>
        ✕
      </button>
    </div>
  );
}

export function App({ session }: { session: Session }) {
  const state = useSyncExternalStore(session.subscribe, session.get);
  const [screen, setScreen] = useState<Screen>('statements');
  /** The cell that a table opens on, for someone who comes from another one. */
  const [place, setPlace] = useState<Place>();
  const [month, setMonth] = useState<string | null>(null);
  const { book } = state;
  const { part } = state.app;
  const bar = useMemo(() => inBar(book, part), [book, part]);
  const today = session.today();
  const differ = differing(state);
  const steps = useMemo(() => stepsWaiting(sessionsIn(book, monthOf(today), differ), today), [book, today, differ]);

  const phone = useMemo(() => phoneWaiting(book, state.phone.entries), [book, state.phone.entries]);

  useEffect(() => {
    const onFocus = () => void session.refresh();
    const onBlur = () => void session.finish();
    // For a window that stays open for days.
    const timer = setInterval(() => void session.newVersions.lookIfDue(), 3_600_000);
    const onKey = (e: KeyboardEvent) => {
      if (!isUndo(e)) return;
      e.preventDefault();
      void session.undo();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey);
    };
  }, [session]);

  if (state.phase === 'starting') return <main className="welcome muted">Opening your master file…</main>;
  if (state.phase === 'first-use') return <Welcome state={state} session={session} />;
  if (state.phase === 'stuck') {
    return (
      <main className="welcome">
        <h1>Your master file can’t be opened</h1>
        <div className="notice warn" role="alert">
          {state.why}
        </div>
        <p>
          It is in <span className="path">{state.settings?.folder}</span>. Nothing was changed.
        </p>
        <div className="actions">
          <button className="primary" onClick={() => void session.start()}>
            Try again
          </button>
          {state.settings && <BackupsButton session={session} />}
        </div>
        {state.toast && <ToastView key={state.toast.id} toast={state.toast} session={session} />}
      </main>
    );
  }

  const newest = state.versions.known?.ready[0];
  const go = (to: Screen, at?: Place) => {
    setPlace(at);
    setScreen(to);
  };
  const left = waiting(state.book).length;
  const ready = KINDS.reduce((n, k) => n + readyForGoogle(state.book, k).length, 0);
  const own = bar.find((b) => screenOf(b.tab) === screen);
  const titles = titlesOf(book.workbooks, ['This month', 'Statements', 'Planning', 'Breakdowns', 'Holdings', 'Bills', 'Other tabs', 'Google', 'Settings', ...bar.map((b) => b.label)]);
  const workbook = book.workbooks.find((w) => screen === `workbook ${w.key}`);
  /** A tab whose button is gone, such as by an undo, is among the others. */
  const isOther = screen === 'tabs' || (screen.startsWith('tab ') && !own);
  const menu: [Screen, string, number, boolean][] = [
    ['month', 'This month', steps + phone.length, phone.length > 0],
    ['statements', 'Statements', state.news?.fresh ?? left, true],
    ['planning', 'Planning', 0, false],
    ['breakdowns', 'Breakdowns', 0, false],
    ['holdings', 'Holdings', 0, false],
    ['bills', 'Bills', 0, false],
    ...[...titles].map(([key, title]): [Screen, string, number, boolean] => [`workbook ${key}`, title, 0, false]),
    ...bar.map((b): [Screen, string, number, boolean] => [screenOf(b.tab), b.label, 0, false]),
    ['tabs', 'Other tabs', 0, false],
    ...(leadsOf(book) === 'alone' ? [] : [['google', 'Google', ready, false] as [Screen, string, number, boolean]]),
  ];
  return (
    <div className={leadsOf(book) === 'alone' ? 'app alone' : 'app'}>
      <nav className="menu" aria-label="Screens">
        <p className="brand">Finance Tool</p>
        <div className="screens">
          {menu.map(([id, label, n, hot]) => (
            <button key={id} aria-current={screen === id || (id === 'tabs' && isOther) ? 'page' : undefined} onClick={() => go(id)}>
              {label}
              {n > 0 && <span className={hot ? 'count hot' : 'count'}>{n.toLocaleString('en-NZ')}</span>}
            </button>
          ))}
        </div>
        {newest && (
          <button className="newer" title={newest.what} onClick={() => go('settings')}>
            New version {newest.version}
          </button>
        )}
        <SaveStatus state={state} session={session} />
        <div className="bottom">
          <button aria-current={screen === 'settings' ? 'page' : undefined} title="Your files and folders, the copy for your app, and new versions" onClick={() => go('settings')}>
            <Icon of="settings" />
            Settings
            {state.versions.badKey && (
              <span className="count hot" title="GitHub doesn’t take the key for new versions any more">
                !
              </span>
            )}
            {session.isSpareLate() && (
              <span className="count hot" title="There hasn’t been a spare backup for a week">
                !
              </span>
            )}
          </button>
          <SyncButton state={state} session={session} />
        </div>
      </nav>
      <main>
        <SaveProblem state={state} session={session} />
        <FoundOnOpening state={state} session={session} />
        <Guard key={screen} session={session} what="This screen">
          {screen === 'month' && <Monthly state={state} session={session} go={go} phone={phone} />}
          {screen === 'statements' && (
            <Statements state={state} session={session} month={month ?? (workingMonth(state.book) || session.today().slice(0, 7))} setMonth={setMonth} toGoogle={() => go('google')} />
          )}
          {screen === 'planning' && <Planning state={state} session={session} toGoogle={() => go('google')} first={place} toBreakdowns={(at) => go('breakdowns', at)} />}
          {screen === 'breakdowns' && <Breakdowns state={state} session={session} toGoogle={() => go('google')} first={place} toPlanning={(at) => go('planning', at)} />}
          {screen === 'holdings' && <Holdings state={state} session={session} toGoogle={() => go('google')} toWorkbook={(key) => go(`workbook ${key}`)} />}
          {screen === 'bills' && <Bills state={state} session={session} />}
          {workbook && <WorkbookScreen key={workbook.key} state={state} session={session} id={workbook.key} title={titles.get(workbook.key)!} />}
          {own && <OwnTab key={own.tab} state={state} session={session} own={own} onOpen={(tab) => go(tab ? screenOf(tab) : 'tabs')} />}
          {isOther && <Tabs state={state} session={session} bar={bar} first={screen === 'tabs' ? undefined : screen.slice(4)} toGoogle={() => go('google')} toOwn={(tab) => go(screenOf(tab))} />}
          {screen === 'google' && <Google state={state} session={session} toStatements={() => go('statements')} toSettings={() => go('settings')} />}
          {screen === 'settings' && <Settings state={state} session={session} toGoogle={() => go('google')} toAppSettings={() => go(screenOf(CONFIG_TAB))} />}
        </Guard>
      </main>
      {state.toast && <ToastView key={state.toast.id} toast={state.toast} session={session} />}
    </div>
  );
}
