import { useEffect, useState } from 'react';
import { backupLabel, inShort, type Backup, type InShort } from '../model/backups';
import { dateLabel } from '../model/dates';
import { plural } from './format';
import { Dialog, Mark } from './parts';
import { messageOf, type Session } from './session';

/** "8,412 bank rows, the newest from 27 December 2026" */
export const inWords = ({ rows, newest, left }: InShort) =>
  `${plural(rows, 'bank row')}${newest ? `, the newest from ${dateLabel(newest)}` : ''}${left ? `, ${left.toLocaleString('en-NZ')} without a category` : ''}`;

const KIND: Record<Backup['kind'], string> = {
  start: 'before anything changed that day',
  end: 'as that day left it',
  replaced: 'another version took its place',
  'not used': 'not used, when there were two versions',
};
const keyOf = (b: Backup) => `${b.isSpare} ${b.name}`;

/** Every earlier version of the master file, what is in it, and the way back to it. */
export function BackupsDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const [list, setList] = useState<Awaited<ReturnType<Session['backups']>>>();
  const [chosen, setChosen] = useState<Backup>();
  const [about, setAbout] = useState<{ of: Backup; has?: InShort; why?: string }>();
  const [busy, setBusy] = useState(false);
  const { phase, book } = session.get();

  useEffect(() => void session.backups().then(setList), [session]);
  useEffect(() => {
    if (!chosen) return;
    let isOver = false;
    session.readBackup(chosen).then(
      (b) => isOver || setAbout({ of: chosen, has: inShort(b) }),
      (e) => isOver || setAbout({ of: chosen, why: messageOf(e) }),
    );
    return () => void (isOver = true);
  }, [chosen, session]);

  const known = about && about.of === chosen ? about : undefined;
  const goBack = async () => {
    setBusy(true);
    const isDone = await session.goBack(chosen!);
    setBusy(false);
    if (isDone) onClose();
  };
  return (
    <Dialog title="Go back to an earlier version" onClose={onClose} wide>
      <p className="muted">Click one to see what is in it. Nothing changes until you say so.</p>
      {list?.why && <Mark ok={false}>{list.why}</Mark>}
      {!list ? (
        <p className="muted">Looking…</p>
      ) : list.all.length ? (
        <ul className="versions-before">
          {list.all.map((b) => (
            <li key={keyOf(b)}>
              <button aria-pressed={chosen === b} disabled={busy} onClick={() => setChosen(b)}>
                <strong>{backupLabel(b)}</strong>
                <span className="muted">
                  {KIND[b.kind]}
                  {b.isSpare ? ', spare backup' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>There are none yet. The first one is made with the first change of a day.</p>
      )}
      {chosen && (
        <div className="version-has" aria-live="polite">
          {!known ? (
            <p className="muted">Reading it…</p>
          ) : known.has ? (
            <>
              <p>
                <strong>{backupLabel(chosen)}:</strong> {inWords(known.has)}.
              </p>
              {phase === 'ready' && (
                <p>
                  <strong>Now:</strong> {inWords(inShort(book))}.
                </p>
              )}
              <div className="actions">
                <button className="primary" disabled={busy} onClick={() => void goBack()}>
                  Go back to this version
                </button>
                <span className="muted">The one that you have now is kept in the backups folder{phase === 'ready' ? ', and Undo brings it back' : ''}.</span>
              </div>
            </>
          ) : (
            <Mark ok={false}>This one can’t be used. {known.why}</Mark>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** A button that opens the list. */
export function BackupsButton({ session, className, children = 'Go back to an earlier version' }: { session: Session; className?: string; children?: string }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {isOpen && <BackupsDialog session={session} onClose={() => setOpen(false)} />}
    </>
  );
}
