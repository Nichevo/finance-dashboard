import { useState } from 'react';
import { appKey, disconnect, finishConnect, lastSync, startConnect } from '../sync/dropbox';

/** More → Sync between devices: connect Dropbox once per device, then saved scenarios and ticks follow you. */
export function SyncPanel({ onSync, connected, setConnected }: { onSync: () => Promise<void>; connected: boolean; setConnected: (on: boolean) => void }) {
  const [waiting, setWaiting] = useState(false);
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const last = lastSync();

  if (!appKey()) {
    return (
      <section className="card">
        <h2>Sync between devices</h2>
        <p className="muted small">
          This version of the app was published without a Dropbox key. If you added the key after that, publish the site again, then look for a new version at the bottom of this page. To keep saved scenarios, ticks and what-if settings the same on every device, create a Dropbox app
          with App folder access and add its app key as <code>VITE_DROPBOX_APP_KEY</code> (see the setup notes).
        </p>
      </section>
    );
  }

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setNote('');
    try {
      await f();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>Sync between devices</h2>
      <p className="muted small">
        Keeps saved scenarios, Status ticks and what-if settings the same on every device, through a folder of their own in your Dropbox.
        Sheet data, the sheet link and your Google sign-in never go there.
      </p>
      {connected ? (
        <>
          <p className="small">Connected. {last ? `Last synced ${new Date(last).toLocaleString()}.` : 'Not synced yet.'}</p>
          <div className="row">
            <button disabled={busy} onClick={() => void run(async () => { await onSync(); setNote('Synced.'); })}>Sync now</button>
            <button className="ghost danger" disabled={busy} onClick={() => void run(async () => { await disconnect(); setConnected(false); })}>Disconnect</button>
          </div>
        </>
      ) : waiting ? (
        <>
          <p className="small">Allow access in the Dropbox page that opened, then paste the code it shows here.</p>
          <div className="row">
            <input aria-label="Dropbox code" placeholder="Code from Dropbox" value={code} onChange={(e) => setCode(e.target.value)} />
            <button disabled={busy || !code.trim()} onClick={() => void run(async () => {
              await finishConnect(code);
              setConnected(true);
              setWaiting(false);
              setCode('');
              await onSync();
              setNote('Connected and synced.');
            })}>Connect</button>
            <button className="ghost" onClick={() => setWaiting(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="row">
          <button disabled={busy} onClick={() => void run(async () => {
            const w = window.open('about:blank', '_blank');
            const url = await startConnect();
            if (w) w.location.href = url;
            else window.open(url, '_blank');
            setWaiting(true);
          })}>Connect Dropbox</button>
        </div>
      )}
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}
