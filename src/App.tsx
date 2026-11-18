import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clearCache, readCache, writeCache } from './cache';
import { Home } from './components/Home';
import { Future } from './components/Future';
import { Investments } from './components/Investments';
import { Spending } from './components/Spending';
import { Status } from './components/Status';
import { More } from './components/More';
import { Nav, type Tab } from './components/Nav';
import { buildLedger } from './data/ledger';
import type { SheetData } from './data/load';
import { loadSheet } from './data/load';
import { gridSource } from './data/source';
import { makeFmt } from './format';
import { usePrivacyMask } from './privacy';
import { disconnect, isConnected, syncNow } from './sync/dropbox';
import { dropToken, getAccessToken, hasValidToken, signOut } from './google/auth';
import { googleSource } from './google/sheets';
import { sampleHoldings } from './sample/sampleHoldings';
import { sampleSheet } from './sample/sampleSheet';
import type { Settings } from './settings';
import { clearSettings, loadSettings, saveSettings } from './settings';

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'signin' }
  | { kind: 'offline'; message: string }
  | { kind: 'error'; message: string };

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [data, setData] = useState<SheetData | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [tab, setTab] = useState<Tab>('home');
  const [offlineNote, setOfflineNote] = useState('');
  const usingSample = settings.source === 'sample' || !settings.spreadsheetId;
  const sheetId = usingSample ? '' : settings.spreadsheetId;
  const generation = useRef(0);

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
      const token = await getAccessToken(interactive);
      const fresh = await loadSheet(googleSource(sheetId, token), undefined, (id) => googleSource(id, token));
      if (gen !== generation.current) return;
      setData(fresh);
      setStatus({ kind: 'idle' });
      await writeCache(sheetId, fresh);
      setOfflineNote(`Copy saved ${new Date(fresh.loadedAt).toLocaleString()}.`);
    } catch (e) {
      if (gen !== generation.current) return;
      if ((e as { status?: number }).status === 401) dropToken();
      const message = e instanceof Error ? e.message : String(e);
      setStatus(navigator.onLine === false ? { kind: 'offline', message: 'You are offline.' } : { kind: 'error', message });
    }
  }, [sheetId]);

  // On launch or when the sheet changes: show the offline copy at once, then refresh.
  useEffect(() => {
    let live = true;
    void (async () => {
      setData(null);
      if (sheetId) {
        const cached = await readCache(sheetId);
        if (!live) return;
        if (cached) {
          setData(cached);
          setOfflineNote(`Copy saved ${new Date(cached.loadedAt).toLocaleString()}.`);
        } else setOfflineNote('No copy saved on this device yet.');
      } else setOfflineNote('Sample data is never saved.');
      // Google's sign-in window only opens from a tap. Opening it on launch
      // shows a blank white window on some phones and installed apps.
      if (sheetId && !hasValidToken()) setStatus({ kind: 'signin' });
      else void refresh(false);
    })();
    return () => { live = false; };
  }, [sheetId, refresh]);

  // Refresh when the app comes back to the foreground, but only while the
  // Google token is still valid, so switching apps never flashes a popup.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && sheetId && hasValidToken() && void refresh(false);
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh, sheetId]);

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

  const ledger = useMemo(() => (data ? buildLedger(data) : null), [data]);
  const hidden = !!settings.hidden;
  const fmt = useMemo(() => (data ? makeFmt(data.config, { hidden }) : null), [data, hidden]);
  usePrivacyMask('main', hidden);

  const forget = async () => {
    signOut();
    await disconnect();
    clearSettings();
    await clearCache();
    setSettings(loadSettings());
    setTab('home');
  };
  const clearOffline = async () => {
    await clearCache();
    setOfflineNote('Offline copy cleared. A new one is saved the next time the sheet is read.');
  };

  const cached = status.kind !== 'idle' && status.kind !== 'loading' && data && sheetId;

  return (
    <div className="shell">
      <Nav tab={tab} onTab={setTab} />
      <main className={`main${hidden ? ' private' : ''}`} id="main">
        <div className="statusbar">
          {usingSample && <span className="banner">Made-up sample data. Connect your sheet in More.</span>}
          {status.kind === 'loading' && <span className="muted small">Reading the sheet…</span>}
          {cached && <span className="muted small">Showing the copy saved on this device.</span>}
          {status.kind === 'signin' && (
            <span className="small">Sign in to read the latest from your sheet. <button className="small" onClick={() => void refresh(true)}>Sign in with Google</button></span>
          )}
          {status.kind === 'error' && (
            <span className="warn small">{status.message} <button className="ghost small" onClick={() => void refresh(true)}>Sign in and retry</button></span>
          )}
          <button
            className={`ghost small privacy${hidden ? ' on' : ''}`}
            onClick={() => update({ ...settings, hidden: !hidden })}
            aria-pressed={hidden}
            title={hidden ? 'Show amounts' : 'Hide amounts (privacy mode)'}
          >
            {hidden ? 'Amounts hidden' : 'Hide amounts'}
          </button>
          {!usingSample && status.kind !== 'loading' && status.kind !== 'signin' && (
            <button className="ghost small refresh" onClick={() => void refresh(true)} aria-label="Refresh from the sheet">Refresh</button>
          )}
        </div>

        {tab === 'more' && (
          <More settings={settings} onChange={update} onForget={() => void forget()} onClearOffline={() => void clearOffline()} offlineNote={offlineNote} onStatus={() => { setTab('status'); window.scrollTo(0, 0); }} onSync={sync} ledger={ledger} fmt={fmt} />
        )}
        {tab !== 'more' && !ledger && status.kind !== 'error' && status.kind !== 'signin' && <p className="muted pad">Loading…</p>}
        {tab !== 'more' && !ledger && (status.kind === 'error' || status.kind === 'signin') && <p className="muted pad">Nothing to show yet. Sign in to read your sheet, or switch to sample data in More.</p>}
        {ledger && fmt && data && tab === 'home' && <Home key={syncGen} ledger={ledger} fmt={fmt} loadedAt={data.loadedAt} onOpen={(t) => { setTab(t); window.scrollTo(0, 0); }} />}
        {ledger && fmt && tab === 'spending' && <Spending key={data!.loadedAt + sheetId + syncGen} ledger={ledger} fmt={fmt} />}
        {ledger && tab === 'status' && <Status key={syncGen} ledger={ledger} />}
        {data && ledger && fmt && tab === 'future' && <Future key={data.loadedAt + sheetId + syncGen} data={data} ledger={ledger} fmt={fmt} />}
        {data && ledger && fmt && tab === 'investments' && <Investments key={data.loadedAt + sheetId + syncGen} data={data} ledger={ledger} fmt={fmt} />}
      </main>
    </div>
  );
}
