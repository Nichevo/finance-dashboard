import { useEffect, useState } from 'react';
import { openKey } from '../data/locked';
import type { Settings } from '../settings';
import { appKey } from '../sync/dropbox';
import { forgetKey, readKey, saveKey } from '../sync/toolKey';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  /** Whether this device is connected to Dropbox. */
  connected: boolean;
  /** Reads the figures again. */
  onRead: () => void;
}

/** More → Finance Tool on your PC: put its key in once per device, then switch between its figures and the Google sheet. */
export function ToolPanel({ settings, onChange, connected, onRead }: Props) {
  /** Null until this device's storage has answered. */
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const showing = settings.source === 'tool';
  useEffect(() => void readKey().then((k) => setHasKey(!!k)), []);

  const save = async () => {
    try {
      await saveKey(await openKey(typed));
      setTyped('');
      setNote('');
      setHasKey(true);
      if (showing) onRead();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    }
  };
  const forget = async () => {
    await forgetKey();
    setHasKey(false);
  };

  return (
    <section className="card">
      <h2>Finance Tool on your PC</h2>
      <p className="muted">
        The Finance Tool can put a locked copy of your figures in this app's own Dropbox folder. With its key, this device shows those instead of the Google sheet, and needs no Google sign-in. You can then also type things in here, which wait in the tool until you say yes.
      </p>
      {showing && <p className="small">Now showing the figures from your Finance Tool.</p>}
      {!appKey() ? (
        <p className="muted small">It needs Dropbox, which isn't set up in this version of the app yet. See Sync between devices above.</p>
      ) : (
        <>
          {!connected && <p className="small">First connect Dropbox, under Sync between devices.</p>}
          {hasKey === false && (
            <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <label className="field">
                <span>Key, from Settings → The copy for your app in the tool</span>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="7 groups of 4 letters and digits" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              </label>
              <div className="row"><button disabled={!typed.trim()}>Save the key</button></div>
            </form>
          )}
        </>
      )}
      {note && <p className="warn">{note}</p>}
      <div className="row">
        {showing ? (
          <button onClick={() => onChange({ ...settings, source: settings.spreadsheetId ? 'google' : 'sample' })}>{settings.spreadsheetId ? 'Go back to the Google sheet' : 'Stop using it'}</button>
        ) : (
          <button disabled={!connected || !hasKey} onClick={() => onChange({ ...settings, source: 'tool' })}>Show the tool's figures</button>
        )}
        {hasKey && <button className="ghost danger" onClick={() => void forget()}>Forget the key on this device</button>}
      </div>
    </section>
  );
}
