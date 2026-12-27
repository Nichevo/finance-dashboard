import { useState } from 'react';
import { looksLike, type Akahu, type AkahuAccount } from '../model/akahu';
import { TABLE_NAMES, KINDS, type Kind } from '../model/statements';
import { money, when } from './format';
import { Mark } from './parts';
import type { Session, State } from './session';

const open = (session: Session) => void session.computer.openPage('akahu').catch((e: Error) => session.tell(e.message, { bad: true }));

function TokenBox({ session, busy, onDone, cancel = 'Cancel', onCancel = onDone }: { session: Session; busy: boolean; onDone: () => void; cancel?: string; onCancel?: () => void }) {
  const [app, setApp] = useState('');
  const [user, setUser] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void session.akahu.useKeys(app, user).then((ok) => ok && onDone());
      }}
    >
      <ol className="key-steps">
        <li>
          <button type="button" className="link inline" onClick={() => open(session)}>
            Sign up at Akahu
          </button>
          , which is free for your own accounts. It asks who you are, and for a second step when you sign in.
        </li>
        <li>
          Connect your banks there. For ASB you say yes in ASB’s own app. For a bank that isn’t in New Zealand’s open banking, such as Wise, Akahu signs in as you.
        </li>
        <li>Under Developers, make a personal app. It has two tokens. Paste both of them here.</li>
      </ol>
      <div className="actions">
        <input className="key" type="password" aria-label="App ID Token" placeholder="app_token_…" autoComplete="off" spellCheck={false} value={app} onChange={(e) => setApp(e.target.value)} />
        <input className="key" type="password" aria-label="User Access Token" placeholder="user_token_…" autoComplete="off" spellCheck={false} value={user} onChange={(e) => setUser(e.target.value)} />
        <button className="primary" disabled={busy || !app.trim() || !user.trim()}>
          Use these tokens
        </button>
        <button type="button" className="link small" onClick={onCancel}>
          {cancel}
        </button>
      </div>
      <p className="muted">The tokens can only read. They stay on this PC, locked with your Windows sign-in, and no rows come in until you choose an account.</p>
    </form>
  );
}

const nameOf = (a: AkahuAccount) => [a.bank, a.name].filter(Boolean).join(', ');

function Accounts({ is, state, session, busy }: { is: Akahu; state: State; session: Session; busy: boolean }) {
  const { accounts } = is.choices;
  const choose = (id: string, kind: Kind | '') => {
    const { [id]: _, ...others } = accounts;
    void session.akahu.choose({ accounts: kind ? { ...others, [id]: kind } : others });
  };
  if (!is.accounts.length) return <p>Akahu has no accounts yet. Connect a bank there, and then choose Get them now.</p>;
  return (
    <table className="rows akahu-accounts">
      <thead>
        <tr>
          <th>Account</th>
          <th className="number">In it</th>
          <th>Use it as</th>
        </tr>
      </thead>
      <tbody>
        {is.accounts.map((a) => {
          const like = looksLike(a, state.book);
          return (
            <tr key={a.id}>
              <td>
                {nameOf(a)} {a.number && <span className="muted">{a.number}</span>}
                {!a.works && <Mark ok={false}>The bank doesn’t let Akahu in any more. Connect it again at Akahu.</Mark>}
                {a.works && a.official !== null && <small className="muted">{a.official ? 'You gave access at the bank' : 'Akahu signs in as you'}</small>}
              </td>
              <td className="number">{a.balance === null ? '' : a.currency === 'NZD' ? money(a.balance) : `${a.balance.toFixed(2)} ${a.currency}`}</td>
              <td>
                <select aria-label={`Use ${nameOf(a)} as`} value={accounts[a.id] ?? ''} disabled={busy} onChange={(e) => choose(a.id, e.target.value as Kind | '')}>
                  <option value="">Not used</option>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {TABLE_NAMES[k]}
                    </option>
                  ))}
                </select>
                {!accounts[a.id] && like && <small className="muted">It looks like {TABLE_NAMES[like]}</small>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Bank rows from Akahu: off until you set it up, and then only for what you choose. */
export function AkahuCard({ state, session }: { state: State; session: Session }) {
  const { is, busy, why } = state.akahu;
  const [asking, setAsking] = useState(false);
  const isOn = !!is?.key;
  /** It was set up, but this Windows account can’t open the tokens. */
  const isLost = !!is && !isOn && is.accounts.length > 0;
  const forget = () => void session.akahu.forget().then((ok) => ok && session.tell('The tokens and the rows from Akahu are gone from this PC. Your accounts at Akahu itself stay until you remove them there.'));
  const used = isOn ? Object.keys(is.choices.accounts).length : 0;
  return (
    <section className="card akahu" aria-label="Bank rows from Akahu">
      <h2>Bank rows from Akahu</h2>
      <p className="muted">
        Shows what happened since your last statement, without a download. These rows are only there to look at: they never go into your master file, your totals, your app or Google. Each one goes away once a statement file has it, so your statement files stay the record. A small program beside this tool gets them, and
        only ever reads.
      </p>
      {why && <Mark ok={false}>{why}</Mark>}
      {isOn && <Accounts is={is} state={state} session={session} busy={busy} />}
      {used > 0 && (
        <fieldset disabled={busy}>
          <label className="tick">
            <input type="checkbox" checked={is!.choices.daily} onChange={(e) => void session.akahu.choose({ daily: e.target.checked })} /> Get them each day, when the tool is open
          </label>
          <label className="tick">
            <input type="checkbox" checked={is!.choices.rows} onChange={(e) => void session.akahu.choose({ rows: e.target.checked })} /> Show the rows on Statements
          </label>
          <label className="tick">
            <input type="checkbox" checked={is!.choices.balance} onChange={(e) => void session.akahu.choose({ balance: e.target.checked })} /> Start Bills from the balance that it has for {TABLE_NAMES.account}
          </label>
        </fieldset>
      )}
      {isLost && <Mark ok={false}>The tokens can’t be opened any more. Paste them again.</Mark>}
      {isLost ? (
        <TokenBox session={session} busy={busy} onDone={() => setAsking(false)} cancel="Stop using it" onCancel={forget} />
      ) : asking ? (
        <TokenBox session={session} busy={busy} onDone={() => setAsking(false)} />
      ) : isOn ? (
        <div className="actions">
          <button disabled={busy} onClick={() => void session.akahu.get()}>
            Get them now
          </button>
          <button className="link small" disabled={busy} onClick={() => open(session)}>
            Your accounts at Akahu
          </button>
          <button className="link small" disabled={busy} onClick={() => setAsking(true)}>
            Change the tokens
          </button>
          <button className="link small" disabled={busy} onClick={forget}>
            Stop using it
          </button>
          {busy ? <span className="muted">Asking Akahu…</span> : !why && is!.at !== null && <Mark ok>Got {when(is!.at)}</Mark>}
        </div>
      ) : (
        <div className="actions">
          <button disabled={busy || !is} onClick={() => setAsking(true)}>
            Set it up
          </button>
          <span className="muted">It is off.</span>
        </div>
      )}
    </section>
  );
}
