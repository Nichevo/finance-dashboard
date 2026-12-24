import { useState } from 'react';
import { clientId } from '../google/auth';
import { parseSpreadsheetId } from '../google/sheets';
import type { Settings } from '../settings';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onForget: () => void;
}

export function SettingsPanel({ settings, onChange, onForget }: Props) {
  const [sheet, setSheet] = useState(settings.spreadsheetId);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const configured = clientId() !== '';

  const useGoogle = () => {
    const id = parseSpreadsheetId(sheet);
    if (!id) {
      setError('Paste the sheet link or its ID.');
      return;
    }
    setError('');
    setSaved(true);
    onChange({ ...settings, source: 'google', spreadsheetId: id });
  };

  return (
    <section className="card">
      <h2>Settings</h2>
      <p className="muted">These settings are stored on this device only.</p>
      <p className="muted small">Now showing: {settings.source === 'tool' ? 'the figures from your Finance Tool' : settings.source === 'google' && settings.spreadsheetId ? 'your sheet' : 'made-up sample data'}.</p>
      <label className="field">
        <span>Google Sheet link or ID</span>
        <input value={sheet} onChange={(e) => { setSheet(e.target.value); setSaved(false); }} placeholder="https://docs.google.com/spreadsheets/d/…" autoComplete="off" />
      </label>
      {!configured && <p className="warn">Google sign-in isn't configured for this build yet, so only sample data is available.</p>}
      {error && <p className="warn">{error}</p>}
      {saved && <p className="muted small">Saved. Go to Home to load it.</p>}
      <div className="row">
        <button onClick={useGoogle} disabled={!configured}>Use my sheet</button>
        <button className="ghost" onClick={() => onChange({ ...settings, source: 'sample' })}>Use sample data</button>
      </div>
      <p className="muted small">
        The sheet needs a tab called AppConfig that tells the app which columns to read. See docs/appconfig.md in the code.
      </p>
      <div className="row">
        <button className="ghost danger" onClick={onForget}>Sign out and forget this device's settings</button>
      </div>
    </section>
  );
}
