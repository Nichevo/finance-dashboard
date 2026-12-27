import { useState } from 'react';
import type { NewVersion } from '../files/computer';
import { when } from './format';
import { Mark } from './parts';
import type { Session, State } from './session';

const day = (at: string | number) => new Date(at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });

function News({ of }: { of: NewVersion[] }) {
  return (
    <ul className="news-of">
      {of.slice(0, 12).map((v) => (
        <li key={v.version}>
          {v.what || `Version ${v.version}`}{' '}
          <span className="muted">
            {v.version}, {day(v.at)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The box for the key that lets the tool see its own versions. */
function KeyBox({ session, busy, onDone }: { session: Session; busy: boolean; onDone?: () => void }) {
  const [typed, setTyped] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void session.newVersions.useKey(typed.trim()).then((ok) => ok && onDone?.());
      }}
    >
      <ol className="key-steps">
        <li>
          <button type="button" className="link inline" onClick={() => void session.computer.openPage('key').catch((e: Error) => session.tell(e.message, { bad: true }))}>
            Make a key on GitHub
          </button>
          . The page is filled in for the most part.
        </li>
        <li>
          Under <strong>Repository access</strong>, choose <strong>Only select repositories</strong> and then <strong>finance-dashboard</strong>. Then choose <strong>Generate token</strong>.
        </li>
        <li>Copy the key and paste it here.</li>
      </ol>
      <div className="actions">
        <input className="key" type="password" aria-label="Key for GitHub" placeholder="github_pat_…" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button className="primary" disabled={busy || !typed.trim()}>
          Use this key
        </button>
        {onDone && (
          <button type="button" className="link small" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
      <p className="muted">The key can only read the tool’s code and versions. It stays on this PC.</p>
    </form>
  );
}

/** Which version this is, what is new, and installing a newer one. */
export function VersionCard({ state, session }: { state: State; session: Session }) {
  const { known, looking, coming, closing, why } = state.versions;
  const { newVersions } = session;
  const [changing, setChanging] = useState(false);
  if (!known) {
    return (
      <section className="card">
        <h2>This version</h2>
        {why ? <Mark ok={false}>{why}</Mark> : <p className="muted">Loading…</p>}
      </section>
    );
  }
  const [next] = known.ready;
  const busy = looking || coming !== null;
  const asksKey = !known.key || changing || state.versions.badKey;
  return (
    <section className="card versions">
      <h2>This version</h2>
      <p>
        Finance Tool {known.now}
        {known.before && `, since ${day(known.since)}. Before that it was ${known.before}`}.
      </p>
      {next && (
        <div className="notice news">
          <div>
            <strong>Version {next.version} is out.</strong>
            <News of={known.ready} />
            {coming !== null && (
              <p role="status">{closing ? 'Saving everything, and then the tool closes. It opens again by itself.' : `Fetching it: ${Math.floor(coming * 100)}%`}</p>
            )}
          </div>
          {known.can && (
            <button className="primary" disabled={busy} onClick={() => void session.update()}>
              Update and restart
            </button>
          )}
        </div>
      )}
      {why && (
        <div className="actions">
          <Mark ok={false}>{why}</Mark>
          <button className="link small" onClick={() => void session.computer.openPage('versions').catch((e: Error) => session.tell(e.message, { bad: true }))}>
            See the versions on GitHub
          </button>
        </div>
      )}
      {!next && known.before && known.got.length > 0 && (
        <>
          <p className="muted">New since {known.before}:</p>
          <News of={known.got} />
        </>
      )}
      {asksKey ? (
        <>
          {!known.key && <p>The tool can update itself. Its versions are private, so GitHub asks for a key, once on each PC.</p>}
          <KeyBox session={session} busy={busy} onDone={changing ? () => setChanging(false) : undefined} />
        </>
      ) : (
        <div className="actions">
          <button disabled={busy} onClick={() => void newVersions.look()}>
            Look now
          </button>
          <label className="tick">
            <input type="checkbox" checked={known.auto} onChange={(e) => void newVersions.setAuto(e.target.checked)} /> Look for new versions a few times a day
          </label>
          <button className="link small" disabled={busy} onClick={() => setChanging(true)}>
            Change the key
          </button>
          {looking ? <span className="muted">Asking GitHub…</span> : !next && !why && known.checked && <Mark ok>This is the newest, checked {when(known.checked)}</Mark>}
        </div>
      )}
      <p className="muted">
        This is the only thing that the tool itself does online. It asks GitHub which versions there are and sends nothing about you or your figures. An update is checked against the file that was published, and everything is saved before the tool closes. It takes about a minute.
      </p>
    </section>
  );
}
