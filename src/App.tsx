import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clearCache, readCache, TOOL_COPY, writeCache } from './cache';
import { Home } from './components/Home';
import { Future } from './components/Future';
import { Investments } from './components/Investments';
import { Spending } from './components/Spending';
import { Enter, EnterCard, useTyped } from './components/Enter';
import { Status } from './components/Status';
import { More } from './components/More';
import { Nav, type Tab } from './components/Nav';
import { buildLedger } from './data/ledger';
import { loadFromTool, NotSetUp } from './data/fromTool';
import type { SheetData } from './data/load';
import { loadSheet } from './data/load';
import { gridSource } from './data/source';
import { LOCKED_NAME } from './data/toolCopy';
import { makeFmt } from './format';
import { usePrivacyMask } from './privacy';
import { disconnect, isConnected, readFile, syncNow } from './sync/dropbox';
import { clearTyped } from './sync/entries';
import { forgetKey, readKey } from './sync/toolKey';
import { dropToken, getAccessToken, hasValidToken, isPopupDismissed, signOut } from './google/auth';
import { applyUpdate, logIn, useLoggedOut, useUpdateReady } from './appUpdate';
import { ageText, planRefresh } from './data/freshness';
import { googleSource } from './google/sheets';
import { sampleHoldings } from './sample/sampleHoldings';
import { sampleSheet } from './sample/sampleSheet';
import type { Settings } from './settings';
import { clearSettings, loadSettings, saveSettings } from './settings';

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  /** No copy on this device yet: Google sign-in is needed to show anything. */
  | { kind: 'signin' }
  /** The copy is old and there's no Google token: offer (never force) an update. */
  | { kind: 'stale' }
  /** Google turned the token down while reading: sign in again. */
  | { kind: 'expired' }
  /** Something has to be done in More before the Finance Tool's copy can be read. */
  | { kind: 'setup'; message: string }
  | { kind: 'offline' }
  | { kind: 'error'; message: string };

/** "Last read took 1.2 s (quick check)." for More, so slow reads are easy to spot. */
function readNote(d: SheetData): string {
  if (!d.stats) return '';
  const secs = (d.stats.ms / 1000).toFixed(1);
  return `Last read took ${secs} s${d.stats.quick ? ' (quick check: sheet layout unchanged)' : ' (full read)'}.`;
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [data, setData] = useState<SheetData | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [tab, setTab] = useState<Tab>('home');
  const [offlineNote, setOfflineNote] = useState('');
  const usingTool = settings.source === 'tool';
  const usingSample = settings.source === 'sample' || (!usingTool && !settings.spreadsheetId);
  const sheetId = usingSample ? '' : usingTool ? TOOL_COPY : settings.spreadsheetId;
  const generation = useRef(0);
  /** The copy on screen was saved by an earlier version of the app. */
  const olderCopy = useRef(false);
  /** The data on screen, for callbacks that shouldn't re-run when it changes. */
  const dataRef = useRef<SheetData | null>(null);
  dataRef.current = data;
  const updateReady = useUpdateReady();
  const loggedOut = useLoggedOut();
  // Re-render every minute so "saved 5 min ago" stays true.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  const update = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const refresh = useCallback(async (interactive: boolean) => {
    const gen = ++generation.current;
    if (!sheetId) {
      setData(await loadSheet(gridSource(sampleSheet()), undefined, () => gridSource(sampleHoldings())));
      setStatus({ kind: 'idle' });
      return;
    }
    setStatus({ kind: 'loading' });
    try {
      const previous = dataRef.current;
      let fresh: SheetData;
      if (usingTool) fresh = await loadFromTool({ connected: isConnected(), key: await readKey(), download: () => readFile(LOCKED_NAME) });
      else {
        const token = await getAccessToken(interactive);
        fresh = await loadSheet(googleSource(sheetId, token), undefined, (id) => googleSource(id, token), previous);
      }
      if (gen !== generation.current) return;
      // Nothing changed in the sheet: keep what's on screen (same charts, same
      // scroll and choices) and only note the time it was checked.
      const unchanged = !!previous?.signature && previous.signature === fresh.signature;
      const shown = unchanged ? { ...previous, loadedAt: fresh.loadedAt, stats: fresh.stats, can: fresh.can } : fresh;
      setData(shown);
      setStatus({ kind: 'idle' });
      olderCopy.current = false;
      await writeCache(sheetId, shown);
      setOfflineNote(`Copy ${usingTool ? 'made' : 'saved'} ${new Date(shown.loadedAt).toLocaleString()}. ${readNote(shown)}`);
    } catch (e) {
      if (gen !== generation.current) return;
      const hasCopy = !!dataRef.current;
      if (e instanceof NotSetUp) setStatus({ kind: 'setup', message: e.message });
      else if (isPopupDismissed(e)) {
        // Closing Google's window just leaves things as they were.
        setStatus(hasCopy ? { kind: 'idle' } : { kind: 'signin' });
      } else if ((e as { status?: number }).status === 401) {
        dropToken();
        setStatus(hasCopy ? { kind: 'expired' } : { kind: 'signin' });
      } else if (navigator.onLine === false) {
        setStatus({ kind: 'offline' });
      } else {
        setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    }
  }, [sheetId, usingTool]);

  /** Reads the sheet again only when the copy is old enough, and never opens Google's window. */
  const refreshIfDue = useCallback(() => {
    // The tool's copy is one small file that needs no sign-in, so this always looks for a newer one.
    if (usingTool) return void refresh(false);
    const copy = dataRef.current;
    const plan = planRefresh({
      hasCopy: !!copy,
      ageMs: copy ? Date.now() - Date.parse(copy.loadedAt) : 0,
      tokenValid: hasValidToken(),
      olderVersion: olderCopy.current,
    });
    if (plan === 'refresh') void refresh(false);
    else if (plan === 'needs-signin') setStatus({ kind: 'signin' });
    else if (plan === 'stale') setStatus((s) => (s.kind === 'idle' ? { kind: 'stale' } : s));
  }, [refresh, usingTool]);

  // On launch or when the sheet changes: show the offline copy at once, then refresh.
  useEffect(() => {
    let live = true;
    void (async () => {
      setData(null);
      dataRef.current = null;
      setStatus({ kind: 'idle' });
      if (!sheetId) {
        setOfflineNote('Sample data is never saved.');
        void refresh(false);
        return;
      }
      const copy = await readCache(sheetId);
      if (!live) return;
      if (copy) {
        setData(copy.data);
        dataRef.current = copy.data;
        olderCopy.current = copy.olderVersion;
        setOfflineNote(`Copy ${usingTool ? 'made' : 'saved'} ${new Date(copy.data.loadedAt).toLocaleString()}. ${readNote(copy.data)}`);
      } else setOfflineNote('No copy saved on this device yet.');
      // Show the saved copy and only read the sheet if it's due. Google's
      // sign-in window only ever opens from a tap: opening it on launch shows
      // a blank white window on some phones and installed apps.
      refreshIfDue();
    })();
    return () => { live = false; };
  }, [sheetId, refresh, refreshIfDue]);

  // When the app comes back to the screen, read the sheet again only if the
  // copy is old enough and the Google token is still valid (no popup).
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && sheetId && refreshIfDue();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshIfDue, sheetId]);

  // Sync saved scenarios and ticks through Dropbox (when connected): on launch,
  // when the app comes back, and when it goes to the background.
  const [syncGen, setSyncGen] = useState(0);
  const sync = useCallback(async () => {
    if (!isConnected()) return;
    if (await syncNow()) setSyncGen((g) => g + 1);
  }, []);
  useEffect(() => {
    const quiet = () => void sync().catch(() => undefined);
    quiet();
    const onVis = () => quiet();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [sync]);

  // Rebuilt only when the sheet's content changes, not when it was merely re-checked.
  const contentKey = data ? (data.signature ?? data.loadedAt) : '';
  const ledger = useMemo(() => (data ? buildLedger(data) : null), [contentKey, data?.config]);
  const hidden = !!settings.hidden;
  const fmt = useMemo(() => (data ? makeFmt(data.config, { hidden }) : null), [data, hidden]);
  usePrivacyMask('main', hidden);

  // What you type here for the Finance Tool goes out as soon as there is a connection, whatever is on the screen.
  const typing = useTyped(usingTool ? data?.can : undefined);

  const forget = async () => {
    signOut();
    await disconnect();
    clearSettings();
    await forgetKey();
    clearTyped();
    await clearCache();
    setSettings(loadSettings());
    setTab('home');
  };
  const clearOffline = async () => {
    await clearCache();
    setOfflineNote('Offline copy cleared. A new one is saved the next time the sheet is read.');
  };

  const tokenValid = hasValidToken();
  const age = data && sheetId ? ageText(Date.now() - Date.parse(data.loadedAt)) : '';
  const showAge = !!age && status.kind !== 'loading' && status.kind !== 'stale' && status.kind !== 'expired';
  const signIn = () => void refresh(true);

  return (
    <div className="shell">
      <Nav tab={tab} onTab={setTab} />
      <main className={`main${hidden ? ' private' : ''}`} id="main">
        <div className="statusbar">
          {usingSample && <span className="banner">Made-up sample data. Connect your sheet in More.</span>}
          {loggedOut && (
            <span className="banner update">Your login to this site has run out, so new versions don't arrive. <button className="small" onClick={logIn}>Log in again</button></span>
          )}
          {updateReady && (
            <span className="banner update">A new version of the app is ready. <button className="small" onClick={applyUpdate}>Update</button></span>
          )}
          {status.kind === 'loading' && <span className="muted small">{usingTool ? 'Looking for a newer copy from your Finance Tool…' : 'Reading the sheet…'}</span>}
          {showAge && <span className="muted small">{usingTool ? `Your Finance Tool made this copy ${age}.` : `Saved copy from ${age}.`}</span>}
          {status.kind === 'setup' && (
            <span className="warn small">{status.message} <button className="small" onClick={() => setTab('more')}>Open More</button></span>
          )}
          {status.kind === 'signin' && (
            <span className="small">Sign in with Google to read your sheet on this device. <button className="small" onClick={signIn}>Sign in with Google</button></span>
          )}
          {status.kind === 'stale' && (
            <span className="small">Showing the copy from {age}. <button className="small" onClick={signIn}>Sign in to get the latest</button></span>
          )}
          {status.kind === 'expired' && (
            <span className="small">Google sign-in has expired. Showing the copy from {age}. <button className="small" onClick={signIn}>Sign in again</button></span>
          )}
          {status.kind === 'offline' && <span className="muted small">You're offline.</span>}
          {status.kind === 'error' && (
            <span className="warn small">Couldn't read {usingTool ? 'the copy from your Finance Tool' : 'the sheet'}: {status.message} <button className="ghost small" onClick={signIn}>Try again</button></span>
          )}
          <button
            className={`ghost small privacy${hidden ? ' on' : ''}`}
            onClick={() => update({ ...settings, hidden: !hidden })}
            aria-pressed={hidden}
            title={hidden ? 'Show amounts' : 'Hide amounts (privacy mode)'}
          >
            {hidden ? 'Amounts hidden' : 'Hide amounts'}
          </button>
          {!usingSample && (status.kind === 'idle' || status.kind === 'offline' || status.kind === 'setup') && (
            <button
              className="ghost small refresh"
              onClick={signIn}
              aria-label={usingTool ? 'Look for a newer copy' : 'Read the latest from the sheet'}
              title={usingTool ? 'Look for a newer copy from your Finance Tool' : tokenValid ? 'Read the latest from the sheet' : 'Opens Google sign-in, then reads the latest from the sheet'}
            >
              {tokenValid || usingTool ? 'Refresh' : 'Sign in & refresh'}
            </button>
          )}
        </div>

        {tab === 'more' && (
          <More settings={settings} onChange={update} onForget={() => void forget()} onClearOffline={() => void clearOffline()} offlineNote={offlineNote} onStatus={() => { setTab('status'); window.scrollTo(0, 0); }} onSync={sync} onRead={() => void refresh(false)} ledger={ledger} fmt={fmt} />
        )}
        {tab !== 'more' && !ledger && status.kind !== 'error' && status.kind !== 'signin' && status.kind !== 'offline' && status.kind !== 'setup' && <p className="muted pad">Loading…</p>}
        {tab !== 'more' && !ledger && (status.kind === 'error' || status.kind === 'signin' || status.kind === 'offline' || status.kind === 'setup') && <p className="muted pad">{usingTool ? 'Nothing from your Finance Tool on this device yet.' : 'Nothing saved on this device yet. Sign in with Google to read your sheet, or switch to sample data in More.'}</p>}
        {ledger && fmt && data && tab === 'home' && usingTool && data.can && <EnterCard typed={typing.typed} onOpen={() => { setTab('enter'); window.scrollTo(0, 0); }} />}
        {fmt && data?.can && usingTool && tab === 'enter' && <Enter can={data.can} fmt={fmt} {...typing} />}
        {ledger && fmt && data && tab === 'home' && <Home key={syncGen} ledger={ledger} fmt={fmt} loadedAt={data.loadedAt} onOpen={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {ledger && fmt && tab === 'spending' && <Spending key={contentKey + sheetId + syncGen} ledger={ledger} fmt={fmt} />}
        {ledger && tab === 'status' && <Status key={syncGen} ledger={ledger} />}
        {data && ledger && fmt && tab === 'future' && <Future key={contentKey + sheetId + syncGen} data={data} ledger={ledger} fmt={fmt} />}
        {data && ledger && fmt && tab === 'investments' && <Investments key={contentKey + sheetId + syncGen} data={data} ledger={ledger} fmt={fmt} />}
      </main>
    </div>
  );
}
