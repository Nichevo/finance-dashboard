/** Trying out changes in Planning: which ones are switched on, and what comes of them. */
import { useMemo, useState } from 'react';
import type { Book } from '../model/book';
import type { Figures } from '../model/figures';
import type { CellEntry } from '../model/planEdit';
import { addTry, dropTry, effectOfTries, keepTry, nameTry, sizeOfTry, triedCells, triesIn, typeInTry, withTried, type PlanTry, type TryEffect } from '../model/planTry';
import { dollars, plural } from './format';
import type { Session } from './session';

interface Switched {
  isOpen: boolean;
  on: string[];
  /** The one that gets what is typed. */
  into: string | null;
}

/** For as long as the tool is open. After that it shows the plan itself again. */
let kept: Switched = { isOpen: false, on: [], into: null };

export interface PlanTries {
  isOpen: boolean;
  all: PlanTry[];
  on: string[];
  /** The one that gets what is typed. Null when that goes into the plan itself. */
  into: PlanTry | null;
  /** The book with everything that is switched on. */
  book: Book;
  /** The cells that are different because of that. */
  cells: ReadonlySet<string>;
  open: () => void;
  close: () => void;
  add: () => void;
  turn: (id: string, isOn: boolean) => void;
  typeInto: (id: string) => void;
  name: (id: string, name: string) => void;
  keep: (t: PlanTry) => void;
  drop: (t: PlanTry) => void;
  enter: (cells: CellEntry[], label: string, toast?: string) => string | null;
}

export function usePlanTries(session: Session, plan: Book): PlanTries {
  const [saved, set] = useState(kept);
  const change = (to: Partial<Switched>) => set((kept = { ...kept, ...to }));
  const all = triesIn(plan);
  // Undo can take one away.
  const on = useMemo(() => (saved.isOpen ? triesIn(plan).filter((t) => saved.on.includes(t.id)).map((t) => t.id) : []), [plan, saved]);
  const into = all.find((t) => t.id === saved.into && on.includes(t.id)) ?? all.findLast((t) => on.includes(t.id)) ?? null;
  const book = useMemo(() => withTried(plan, on), [plan, on]);
  const cells = useMemo(() => triedCells(plan, on), [plan, on]);
  const add = () => {
    const id = crypto.randomUUID().slice(0, 8);
    session.plan((b) => addTry(b, id), 'something to try out');
    change({ isOpen: true, on: [...on, id], into: id });
  };
  return {
    isOpen: saved.isOpen, all, on, into, book, cells, add,
    open: () => (all.length ? change({ isOpen: true }) : add()),
    close: () => change({ isOpen: false, on: [], into: null }),
    turn: (id, isOn) => change(isOn ? { on: [...on, id], into: id } : { on: on.filter((x) => x !== id) }),
    typeInto: (id) => change({ into: id }),
    name: (id, name) => session.plan((b) => nameTry(b, id, name), 'a name'),
    keep: (t) => session.plan((b) => keepTry(b, t.id), `putting ${t.name} in the plan`, `Put ${t.name} in your plan.`),
    drop: (t) => session.plan((b) => dropTry(b, t.id), `removing ${t.name}`, `Removed ${t.name}.`),
    enter: (cells, label, toast) => {
      if (!into) return session.enter(cells, label, toast);
      const next = typeInTry(plan, into.id, cells, on);
      if (typeof next === 'string') return next;
      session.plan(() => next, `${label}, in ${into.name}`, toast);
      return null;
    },
  };
}

const more = (n: number) => (Math.abs(n) < 0.5 ? 'the same is left over' : `${dollars(Math.abs(n))} ${n > 0 ? 'more' : 'less'} is left over`);

/** What comes of everything that is on, year by year. */
function comesOf({ years, all }: TryEffect): string {
  if (!years.length) return Math.abs(all) < 0.5 ? 'What is left over stays the same.' : '';
  const some = years.slice(0, 3).map((y) => `${dollars(y.now)} in ${y.year} instead of ${dollars(y.was)}`);
  return `Left over: ${some.join(', ')}${years.length > 3 ? `, and so on. In all, ${more(all)}` : ''}.`;
}

function Name({ of, onName }: { of: PlanTry; onName: (name: string) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const done = () => {
    if (typing !== null && typing.trim() !== of.name) onName(typing);
    setTyping(null);
  };
  return (
    <input
      className="name"
      aria-label={`Name of ${of.name}`}
      value={typing ?? of.name}
      onChange={(e) => setTyping(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setTyping(null);
      }}
    />
  );
}

/** Below the table, where it moves nothing out from under the mouse. */
export function PlanTriesBand({ tries, plan, figures }: { tries: PlanTries; plan: Book; figures: Figures }) {
  const { all, on, into } = tries;
  const alone = useMemo(() => new Map(triesIn(plan).map((t) => [t.id, effectOfTries(plan, [t.id], figures)])), [plan, figures]);
  const together = useMemo(() => effectOfTries(plan, on, figures), [plan, on, figures]);
  return (
    <section className="trying ideas" aria-label="Trying things out">
      <header>
        <p>
          <strong>{into ? 'You are trying things out. Your plan stays the way it is.' : 'This is your plan. Switch something on to see it with that.'}</strong>
          <br />
          {into ? (
            <>
              What you type goes into “{into.name}”. {on.length > 0 && together && sizeOfTry(into) > 0 && comesOf(together)}
            </>
          ) : (
            'What you type now changes the plan itself.'
          )}
        </p>
        <div className="actions">
          <button onClick={tries.add}>+ Another one</button>
          <button className="primary" onClick={tries.close}>
            {into ? 'Back to my plan' : 'Close'}
          </button>
        </div>
      </header>
      {all.length > 0 && (
        <ul>
          {all.map((t) => {
            const isOn = on.includes(t.id);
            const n = sizeOfTry(t);
            const effect = alone.get(t.id);
            return (
              <li key={t.id} className={t === into ? 'into' : undefined}>
                <input type="checkbox" checked={isOn} aria-label={`${t.name}, switched on`} onChange={(e) => tries.turn(t.id, e.target.checked)} />
                <Name of={t} onName={(name) => tries.name(t.id, name)} />
                <span className="muted small">
                  {n ? `${plural(n, 'cell')}${effect ? `, ${more(effect.all)}` : ''}` : 'Nothing typed yet. Change any month ahead in the table.'}
                  {!!effect?.follows && ` (with ${plural(effect.follows, 'month')} that ${effect.follows === 1 ? 'looks' : 'look'} back at it)`}
                </span>
                <span className="actions">
                  {isOn && t !== into && (
                    <button className="link small" onClick={() => tries.typeInto(t.id)}>
                      Type into this one
                    </button>
                  )}
                  <button className="link small" disabled={!n} onClick={() => tries.keep(t)} title="From then on it is part of your plan, and goes to Google too">
                    Put in my plan
                  </button>
                  <button className="link small" onClick={() => tries.drop(t)}>
                    Remove
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
