import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { inBar } from '../model/resets';
import { readyForGoogle, waiting, workingMonth } from '../model/googleSync';
import { KINDS } from '../model/statements';
import { titlesOf } from '../model/workbooks';
import { Breakdowns } from './Breakdowns';
import type { Place } from './chosen';
import { clock } from './format';
import { Google } from './Google';
import { Holdings } from './Holdings';
import { Planning } from './Planning';
import { Settings } from './Settings';
import type { Session, State, Toast } from './session';
import { Statements } from './Statements';
import { OwnTab, Tabs } from './Tabs';
import { isUndo } from './undoKey';
import { Welcome } from './Welcome';
import { WorkbookScreen } from './Workbook';

type Screen = 'statements' | 'planning' | 'breakdowns' | 'holdings' | 'tabs' | 'google' | 'settings' | `tab ${string}` | `workbook ${string}`;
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
      <span role="status" className={save.is === 'failed' || save.is === 'elsewhere' ? 'bad' : 'muted'}>
        {save.is === 'saved' ? (save.at ? `Saved ${clock(save.at)}` : 'Saved') : save.is === 'failed' || save.is === 'elsewhere' ? 'Not saved' : 'Saving…'}
      </span>
    </div>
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
        <button className="primary" onClick={() => void session.start()}>
          Try again
        </button>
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
  const titles = titlesOf(book.workbooks, ['Statements', 'Planning', 'Breakdowns', 'Holdings', 'Other tabs', 'Google', ...bar.map((b) => b.label)]);
  const workbook = book.workbooks.find((w) => screen === `workbook ${w.key}`);
  /** A tab whose button is gone, such as by an undo, is among the others. */
  const isOther = screen === 'tabs' || (screen.startsWith('tab ') && !own);
  const menu: [Screen, string, number, boolean][] = [
    ['statements', 'Statements', state.news?.fresh ?? left, true],
    ['planning', 'Planning', 0, false],
    ['breakdowns', 'Breakdowns', 0, false],
    ['holdings', 'Holdings', 0, false],
    ...[...titles].map(([key, title]): [Screen, string, number, boolean] => [`workbook ${key}`, title, 0, false]),
    ...bar.map((b): [Screen, string, number, boolean] => [screenOf(b.tab), b.label, 0, false]),
    ['tabs', 'Other tabs', 0, false],
    ['google', 'Google', ready, false],
  ];
  return (
    <div className="app">
      <nav className="menu" aria-label="Screens">
        <p className="brand">Finance Tool</p>
        {menu.map(([id, label, n, hot]) => (
          <button key={id} aria-current={screen === id || (id === 'tabs' && isOther) ? 'page' : undefined} onClick={() => go(id)}>
            {label}
            {n > 0 && <span className={hot ? 'count hot' : 'count'}>{n.toLocaleString('en-NZ')}</span>}
          </button>
        ))}
        <span className="grow" />
        {newest && (
          <button className="newer" title={newest.what} onClick={() => go('settings')}>
            New version {newest.version}
          </button>
        )}
        <SaveStatus state={state} session={session} />
        <button aria-current={screen === 'settings' ? 'page' : undefined} onClick={() => go('settings')}>
          Files and folders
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
      </nav>
      <main>
        <SaveProblem state={state} session={session} />
        {screen === 'statements' && (
          <Statements state={state} session={session} month={month ?? workingMonth(state.book)} setMonth={setMonth} toGoogle={() => go('google')} />
        )}
        {screen === 'planning' && <Planning state={state} session={session} toGoogle={() => go('google')} first={place} toBreakdowns={(at) => go('breakdowns', at)} />}
        {screen === 'breakdowns' && <Breakdowns state={state} session={session} toGoogle={() => go('google')} first={place} toPlanning={(at) => go('planning', at)} />}
        {screen === 'holdings' && <Holdings state={state} session={session} toGoogle={() => go('google')} toWorkbook={(key) => go(`workbook ${key}`)} />}
        {workbook && <WorkbookScreen key={workbook.key} state={state} session={session} id={workbook.key} title={titles.get(workbook.key)!} />}
        {own && <OwnTab key={own.tab} state={state} session={session} own={own} onOpen={(tab) => go(tab ? screenOf(tab) : 'tabs')} />}
        {isOther && <Tabs state={state} session={session} bar={bar} first={screen === 'tabs' ? undefined : screen.slice(4)} toGoogle={() => go('google')} toOwn={(tab) => go(screenOf(tab))} />}
        {screen === 'google' && <Google state={state} session={session} toStatements={() => go('statements')} />}
        {screen === 'settings' && <Settings state={state} session={session} toAppSettings={() => go(screenOf(CONFIG_TAB))} />}
      </main>
      {state.toast && <ToastView key={state.toast.id} toast={state.toast} session={session} />}
    </div>
  );
}
