import { useCallback, useEffect, useState } from 'react';
import { NetWorthChart } from './components/NetWorthChart';
import { SettingsPanel } from './components/SettingsPanel';
import type { Workbook } from './data/types';
import { getAccessToken, signOut } from './google/auth';
import { fetchWorkbook } from './google/sheets';
import { sampleWorkbook } from './sample/sampleData';
import type { Scenario } from './model/scenario';
import type { Settings } from './settings';
import { clearSettings, loadSettings, saveSettings } from './settings';

type Status = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; message: string };

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [workbook, setWorkbook] = useState<Workbook | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [showSettings, setShowSettings] = useState(false);

  const update = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const load = useCallback(async (interactive: boolean) => {
    if (settings.source === 'sample' || !settings.spreadsheetId) {
      setWorkbook(sampleWorkbook());
      setStatus({ kind: 'idle' });
      return;
    }
    setStatus({ kind: 'loading' });
    try {
      const token = await getAccessToken(interactive);
      setWorkbook(await fetchWorkbook(settings.spreadsheetId, token));
      setStatus({ kind: 'idle' });
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, [settings.source, settings.spreadsheetId]);

  useEffect(() => {
    // Silent attempt on launch; the Refresh button can prompt for sign-in.
    void load(false);
  }, [load]);

  const saveScenario = (s: Scenario) =>
    update({ ...settings, scenarios: [...settings.scenarios.filter((x) => x.name !== s.name), s] });
  const deleteScenario = (name: string) =>
    update({ ...settings, scenarios: settings.scenarios.filter((x) => x.name !== name) });

  const forget = () => {
    signOut();
    clearSettings();
    setSettings(loadSettings());
    setWorkbook(sampleWorkbook());
    setShowSettings(false);
  };

  const usingSample = settings.source === 'sample' || !settings.spreadsheetId;

  return (
    <div className="app">
      <header className="top">
        <h1>Dashboard</h1>
        <div className="row">
          {!usingSample && <button className="ghost" onClick={() => void load(true)}>Refresh</button>}
          <button className="ghost" onClick={() => setShowSettings(!showSettings)}>{showSettings ? 'Close' : 'Settings'}</button>
        </div>
      </header>

      {usingSample && <p className="banner">Showing made-up sample data. Open Settings to connect your sheet.</p>}
      {status.kind === 'loading' && <p className="muted">Loading from Google…</p>}
      {status.kind === 'error' && (
        <p className="warn">
          {status.message} <button className="ghost" onClick={() => void load(true)}>Sign in and retry</button>
        </p>
      )}

      {showSettings && (
        <SettingsPanel settings={settings} onChange={update} onForget={forget} onClose={() => setShowSettings(false)} />
      )}

      {workbook && (
        <>
          <NetWorthChart
            key={`${settings.source}:${settings.spreadsheetId}`}
            accounts={workbook['Accounts']}
            assumptionsTab={workbook['Assumptions']}
            saved={settings.scenarios}
            onSave={saveScenario}
            onDelete={deleteScenario}
          />
          <section className="card">
            <h2>Tabs found</h2>
            <ul className="tabs">
              {Object.values(workbook).map((t) => (
                <li key={t.name}>
                  <strong>{t.name}</strong> <span className="muted">{t.rows.length} rows · {t.columns.join(', ')}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
