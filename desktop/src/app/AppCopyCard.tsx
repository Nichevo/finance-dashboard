import { useEffect, useMemo, useState } from 'react';
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { cleanKey, newKey } from '../../../src/data/locked';
import { LOCKED_NAME } from '../../../src/data/toolCopy';
import type { AppWorkbook } from '../model/forApp';
import { troublesIn, viewOf } from '../model/settingsCheck';
import { workbookIn } from '../model/workbooks';
import { list, plural, when } from './format';
import { Mark } from './parts';
import type { Session, State } from './session';

/** "your Google sheet", or what else the app reads, by some of its tabs. */
export function workbookWords({ key, tabs }: AppWorkbook): string {
  if (!key) return 'your Google sheet';
  const more = tabs.length - 2;
  return `the one with ${list([...tabs.slice(0, 2), ...(more > 0 ? [plural(more, 'more tab')] : [])])}`;
}
const upper = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}`;

/** The box for another key: one that the app has already, or a new one when a phone was lost. */
function OtherKey({ was, onUse, onClose }: { was: string; onUse: (key: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(was);
  const key = cleanKey(typed);
  return (
    <form
      className="actions"
      onSubmit={(e) => {
        e.preventDefault();
        if (key) onUse(key);
      }}
    >
      <input className="key" aria-label="Key" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
      <button type="button" onClick={() => setTyped(newKey())}>
        Make up a new one
      </button>
      <button className="primary" disabled={!key || key === was}>
        Use this key
      </button>
      <button type="button" className="link small" onClick={onClose}>
        Cancel
      </button>
      {!key && <span className="muted">A key has 7 groups of 4 letters and digits.</span>}
    </form>
  );
}

/** The locked copy that the finance app on your phone reads: its folder, its key, and what it was made from. */
export function AppCopyCard({ state, session, toSettings }: { state: State; session: Session; toSettings: () => void }) {
  const { workbooks, part, busy, at, why } = state.app;
  const { book } = state;
  const wrong = useMemo(() => (part ? troublesIn(book, viewOf(part)).filter((t) => !t.isNote).length : 0), [book, part]);
  const app = state.settings!.app;
  const [found, setFound] = useState<string | null>(null);
  const [key, setKey] = useState<'hidden' | 'shown' | 'changing'>('hidden');
  const isSet = !!app;
  const others = workbooks.filter((w) => w.key && !workbookIn(book, w.key));
  useEffect(() => {
    if (!isSet) void session.computer.appFolder().then(setFound, () => {});
  }, [isSet, session]);

  return (
    <section className="card">
      <h2>The copy for your app</h2>
      {app && (
        <p className="path">
          {app.folder}\{LOCKED_NAME}
        </p>
      )}
      <p className="muted">
        With this, your finance app can show what is in this tool, without Google. It goes there through your Dropbox as a locked file. Only a device that has the key can open it, so Dropbox can’t read it either. After a change it is made again when you leave or close the tool.
      </p>
      {!workbooks.length ? (
        <Mark ok={false}>First load a fresh copy of your Google sheet, on the Google screen. It says what the app shows.</Mark>
      ) : (
        <>
          {app && (
            <div className="facts">
              <span>Key</span>
              {key === 'changing' ? (
                <OtherKey
                  was={app.key}
                  onClose={() => setKey('hidden')}
                  onUse={(k) => {
                    setKey('hidden');
                    void session.useApp({ ...app, key: k });
                  }}
                />
              ) : (
                <div className="actions">
                  <span className="path">{key === 'shown' ? app.key : app.key.replace(/\w/g, '•')}</span>
                  <button className="link small" onClick={() => setKey(key === 'shown' ? 'hidden' : 'shown')}>
                    {key === 'shown' ? 'Hide' : 'Show'}
                  </button>
                  <button
                    className="link small"
                    onClick={() => void session.copyText(app.key).then((ok) => ok && session.tell('Copied the key. In the app, paste it under More, and keep it in your password manager.'))}
                  >
                    Copy
                  </button>
                  <button className="link small" onClick={() => setKey('changing')}>
                    Change
                  </button>
                </div>
              )}
            </div>
          )}
          <ul className="folders">
            {workbooks.map((w) => (
              <li key={w.key}>
                <span>{upper(workbookWords(w))}</span>
                {w.from ? (
                  <span className="muted">
                    {w.from.file}, from {when(Date.parse(w.from.at))}
                  </span>
                ) : (
                  <Mark ok={false}>not loaded yet</Mark>
                )}
              </li>
            ))}
          </ul>
          <p className="muted">
            Everything in the copy comes from this tool{others.length > 0 && `, but for what is in ${list(others.map(workbookWords))}. That is as it was in its last copy, until you load a new one on the Google screen`}. What the app shows, and where it finds that, is in the tab {CONFIG_TAB}, and a change to it counts from the next copy on.
          </p>
          <div className="actions">
            {wrong > 0 && <Mark ok={false}>{plural(wrong, 'setting')} {wrong === 1 ? 'doesn’t' : 'don’t'} work.</Mark>}
            {book.tabs.some((t) => t.name === CONFIG_TAB) && (
              <button className="link small" onClick={toSettings}>
                {wrong ? 'See what is wrong' : 'Open the app’s settings'}
              </button>
            )}
          </div>
        </>
      )}
      <div className="actions">
        {app ? (
          <>
            <button disabled={busy || !workbooks.length} onClick={() => void session.renewAppCopy()}>
              Make it now
            </button>
            {workbooks.length > 1 && <button onClick={() => void session.loadForApp()}>Load another workbook</button>}
            <button onClick={() => void session.chooseAppFolder()}>Another folder</button>
            <button className="link small" onClick={() => void session.useApp(null)}>
              Stop making it
            </button>
            {busy ? <span className="muted">Making it…</span> : why ? <Mark ok={false}>{why} The tool tries again when you leave it.</Mark> : at && <Mark ok>Up to date, checked {when(at)}</Mark>}
          </>
        ) : (
          <>
            {found && (
              <button className="primary" disabled={!workbooks.length} onClick={() => void session.useApp({ folder: found, key: newKey() })}>
                Use the app’s folder in Dropbox
              </button>
            )}
            <button disabled={!workbooks.length} onClick={() => void session.chooseAppFolder()}>
              {found ? 'Another folder' : 'Choose the app’s folder'}
            </button>
            <span className="muted">{found ?? 'It is in your Dropbox, under Apps, once the app is connected to Dropbox.'}</span>
          </>
        )}
      </div>
    </section>
  );
}
