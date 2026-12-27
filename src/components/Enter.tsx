import { useEffect, useState } from 'react';
import { looksLikeAmount, type CanEnter, type EntryKind, type PhoneEntry } from '../data/entries';
import type { Fmt } from '../format';
import { addTyped, dropTyped, forgetDone, sendTyped, type Typed } from '../sync/entries';

const KINDS: [EntryKind, string][] = [['plan', 'Something planned'], ['worth', 'What something is worth'], ['note', 'A note']];

const labelOf = (month: string) => new Date(`${month}-15T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const monthsBack = (now: Date, n: number) => {
  const d = new Date(now.getFullYear(), now.getMonth() - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** One line about an entry, such as "Travel, March 2027: 250 more". */
function said(e: PhoneEntry, fmt: Fmt): string {
  if (e.is === 'note') return e.note ?? '';
  const amount = fmt.hidden ? '•••' : e.amount;
  return `${e.name}, ${labelOf(e.month!)}: ${amount}${e.is === 'plan' ? (e.how === 'instead' ? ' in all' : ' on top') : ''}`;
}

/** Sends what is waiting, and takes away what the tool has dealt with. `typed` is what there is on this device. */
export function useTyped(can: CanEnter | undefined) {
  const [typed, setTyped] = useState<Typed | null>(null);
  const [why, setWhy] = useState('');
  const send = async (t: Typed) => {
    setTyped(t);
    try {
      await sendTyped();
      setWhy('');
      setTyped(forgetDone([]));
    } catch (e) {
      setWhy(e instanceof Error ? e.message : String(e));
    }
  };
  const done = can?.done.join();
  useEffect(() => {
    if (!can) return setTyped(null);
    const go = () => void send(forgetDone(can.done));
    go();
    window.addEventListener('online', go);
    return () => window.removeEventListener('online', go);
  }, [done, !can]); // eslint-disable-line react-hooks/exhaustive-deps
  return { typed, why, send };
}

/** Typing something in for the Finance Tool. It waits there until you say yes to it on your PC. */
export function Enter({ can, fmt, typed, why, send }: { can: CanEnter; fmt: Fmt } & ReturnType<typeof useTyped>) {
  const [is, setIs] = useState<EntryKind>('plan');
  const [key, setKey] = useState('');
  const [month, setMonth] = useState('');
  const [amount, setAmount] = useState('');
  const [how, setHow] = useState<'more' | 'instead'>('more');
  const [note, setNote] = useState('');
  const [told, setTold] = useState('');

  const months = is === 'plan' ? can.months : [0, 1].map((n) => monthsBack(new Date(), n));
  const chosen = months.includes(month) ? month : (months[0] ?? '');
  const list = is === 'plan' ? can.plan : can.worth;
  const one = list.find((x) => x.key === key);
  const holding = is === 'worth' ? can.worth.find((x) => x.key === key) : undefined;
  const isWrong = !!amount.trim() && !looksLikeAmount(amount, is);
  const ready = is === 'note' ? !!note.trim() : !!one && !!chosen && !!amount.trim() && !isWrong;
  const groups = [...new Set(can.plan.map((c) => c.under))];

  const save = () => {
    if (!ready) return;
    const about = note.trim() ? { note: note.trim() } : {};
    try {
      const next = is === 'note' ? addTyped({ is, ...about }) : addTyped({ is, key, name: one!.name, month: chosen, amount: amount.trim(), ...(is === 'plan' ? { how } : {}), ...about });
      setTold('Saved. It waits in your Finance Tool, on This month.');
      setAmount('');
      setNote('');
      if (is === 'worth') setKey('');
      void send(next);
    } catch {
      setTold('This device couldn’t save it, so it isn’t sent. Its storage may be full or switched off.');
    }
  };

  return (
    <div className="screen">
      <h1>Type something in</h1>
      <p className="muted small">It goes to your Finance Tool under lock. Nothing changes there until you say yes to it on your PC.</p>
      <section className="card">
        <div className="segmented tabs" role="group" aria-label="What it is">
          {KINDS.map(([k, label]) => <button key={k} type="button" aria-pressed={is === k} onClick={() => { setIs(k); setKey(''); setTold(''); }}>{label}</button>)}
        </div>
        <form className="enter" onSubmit={(e) => { e.preventDefault(); save(); }}>
          {is !== 'note' && (
            <>
              <label className="field">
                <span>{is === 'plan' ? 'Category' : 'What'}</span>
                <select value={key} onChange={(e) => setKey(e.target.value)}>
                  <option value="">Choose…</option>
                  {is === 'plan'
                    ? groups.map((g) => <optgroup key={g} label={g || 'Others'}>{can.plan.filter((c) => c.under === g).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</optgroup>)
                    : can.worth.map((h) => <option key={h.key} value={h.key}>{h.name}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Month</span>
                <select value={chosen} onChange={(e) => setMonth(e.target.value)}>
                  {months.map((m) => <option key={m} value={m}>{labelOf(m)}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Amount</span>
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode={is === 'plan' ? 'decimal' : 'text'} autoComplete="off" placeholder="0" aria-invalid={isWrong} />
              </label>
              {holding?.last && !fmt.hidden && <p className="muted small">In {labelOf(holding.month)} it was {holding.last}.{/[a-z]/i.test(holding.last) ? ' You can type it the same way, with the currency.' : ''}</p>}
              {isWrong && <p className="warn small">That isn't an amount.</p>}
              {is === 'plan' && (
                <div className="segmented tabs" role="group" aria-label="How it counts">
                  <button type="button" aria-pressed={how === 'more'} onClick={() => setHow('more')}>On top of what is planned</button>
                  <button type="button" aria-pressed={how === 'instead'} onClick={() => setHow('instead')}>In place of it</button>
                </div>
              )}
            </>
          )}
          <label className="field">
            <span>{is === 'note' ? 'Note' : 'What it is about, if you like'}</span>
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
          </label>
          <div className="row"><button disabled={!ready}>Save</button></div>
          {told && <p className="small" role="status">{told}</p>}
        </form>
      </section>

      {typed && typed.entries.length > 0 && (
        <section className="card">
          <h2>Waiting for you on your PC</h2>
          <ul className="enter-list">
            {typed.entries.map((e) => (
              <li key={e.id}>
                <span>{said(e, fmt)}{e.is !== 'note' && e.note ? <span className="muted small">{e.note}</span> : null}</span>
                <button className="ghost small" aria-label={`Take away ${e.name ?? 'the note'}`} onClick={() => void send(dropTyped(e.id))}>✕</button>
              </li>
            ))}
          </ul>
          <p className="muted small">{typed.isSent ? 'Sent. They leave this list once your Finance Tool has dealt with them.' : why ? `Not sent yet. It tries again by itself. ${why}` : 'Sending…'}</p>
        </section>
      )}
    </div>
  );
}

/** On Home, when this device shows the Finance Tool's figures. */
export function EnterCard({ typed, onOpen }: { typed: Typed | null; onOpen: () => void }) {
  const n = typed?.entries.length ?? 0;
  return (
    <button className="link-card enter-card" onClick={onOpen}>
      <strong>Type something in</strong>
      <span>{n ? `${n} waiting for you in your Finance Tool.` : 'A planned cost, what something is worth, or a note, for your Finance Tool.'}</span>
    </button>
  );
}
