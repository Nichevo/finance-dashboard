import { useState } from 'react';
import { applyUpdate, lookForUpdate, useUpdateReady } from '../appUpdate';

declare const __BUILT_AT__: string;
declare const __COMMIT__: string;

/** More → This version: when it was published, and a button to look for a newer one. */
export function VersionPanel() {
  const ready = useUpdateReady();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const look = async () => {
    setBusy(true);
    setNote('');
    try {
      setNote((await lookForUpdate()) ? 'There is a new version. The Update button comes up here once it is downloaded.' : 'This is the newest version.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h2>This version of the app</h2>
      <p className="small">
        Published {new Date(__BUILT_AT__).toLocaleString('en-NZ', { dateStyle: 'medium', timeStyle: 'short' })}
        {__COMMIT__ && <>, version <code>{__COMMIT__}</code></>}.
      </p>
      <div className="row">
        {ready ? <button onClick={applyUpdate}>Update to the new version</button> : <button disabled={busy} onClick={() => void look()}>{busy ? 'Looking…' : 'Look for a new version'}</button>}
      </div>
      {note && !ready && <p className="muted small">{note}</p>}
    </section>
  );
}
