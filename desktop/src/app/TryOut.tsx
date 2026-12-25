/** Trying things out with a plan by age, without changing it: what was tried, and what comes of it. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from '../model/book';
import type { PlanByAge } from '../model/graphs';
import { cellName } from '../model/sheetFormula';
import { enterCells, readTyped } from '../model/tabEdit';
import { cellIn, sizeOf, type Tab } from '../model/tabs';
import { dollars, plural } from './format';
import type { Session } from './session';
import { whatComes } from './tryWords';
import { isUndo } from './undoKey';

type Step = (book: Book) => Book;

export interface Trial {
  /** What was done, one after the other. */
  steps: Step[];
  /** So much more is spent in each year ahead, or less. */
  more: number;
}

/** What someone was trying out in each tab, for as long as the tool is open. The last one is what there is now. */
const trials = new Map<string, Trials>();
interface Trials {
  all: Trial[];
  /** How many rows and columns the plan had. With others, what was typed would end up in the wrong cells. */
  size: string;
}
const NONE: Trials = { all: [], size: '' };
const FRESH: Trial = { steps: [], more: 0 };

/** What a table needs to change something: the session itself, or something in between that keeps it to itself. */
export interface Keeper {
  get: () => { book: Book };
  plan: (how: Step, label: string, toast?: string) => void;
  tell: Session['tell'];
}

export interface Trying {
  /** Null when nothing is being tried out. */
  now: Trial | null;
  /** The book with what was typed, without the spending. */
  book: Book;
  keeper: Keeper;
  canUndo: boolean;
  begin: () => void;
  undo: () => void;
  /** Types into a cell. It changes the plan itself when nothing is being tried out, and then `says` tells what. */
  enter: (row: number, col: number, text: string, says: string) => void;
  spend: (more: number) => void;
  stop: () => void;
}

export function useTrial(session: Session, book: Book, plan: Tab): Trying {
  const tab = plan.name;
  const { rows, cols } = sizeOf(plan.cells);
  const size = `${rows} ${cols}`;
  const [had, set] = useState(() => trials.get(tab) ?? NONE);
  const all = had.size === size ? had.all : NONE.all;
  const setAll = (next: Trial[]) => {
    trials.set(tab, { all: next, size });
    set({ all: next, size });
  };
  const now = all.at(-1) ?? null;
  const steps = now?.steps;
  const typed = useMemo(() => (steps ?? []).reduce((b, step) => step(b), book), [steps, book]);
  // The first change begins it.
  const add = (to: Partial<Trial>) => setAll([...(all.length ? all : [FRESH]), { ...(now ?? FRESH), ...to }]);
  const step = (how: Step) => how(typed) !== typed && add({ steps: [...(steps ?? []), how] });
  const undo = () => setAll(all.slice(0, -1));

  // Ctrl+Z takes back what was tried, and nothing in the plan.
  const last = useRef(undo);
  useEffect(() => {
    last.current = undo;
  });
  const isTrying = !!now;
  const canUndo = all.length > 1;
  useEffect(() => {
    if (!isTrying) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isUndo(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (canUndo) last.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isTrying, canUndo]);
  const keeper: Keeper = now ? { get: () => ({ book: typed }), plan: step, tell: (text, more) => session.tell(text, more) } : session;
  return {
    now,
    book: typed,
    keeper,
    canUndo,
    begin: () => setAll([FRESH]),
    undo,
    enter: (row, col, text, says) => keeper.plan((b) => {
      const its = b.tabs.find((t) => t.name === tab)!;
      const { look, ...to } = readTyped(text, its.looks[cellIn(its, row, col)?.s ?? 0]);
      return enterCells(b, tab, [{ row, col, to: Object.keys(to).length ? to : null, ...(look ? { look } : {}) }]);
    }, `typing ${cellName(row, col)} in ${tab}`, says),
    spend: (more) => add({ more }),
    stop: () => setAll([]),
  };
}

/** Below the table, where it moves nothing out from under the mouse when it comes. */
export function TrialBand({ trying, changed, plan, tried, onKeep }: { trying: Trying; changed: number; plan: PlanByAge; tried: PlanByAge | null; onKeep: () => void }) {
  const more = trying.now?.more ?? 0;
  const parts = [changed && plural(changed, 'cell'), more && `${dollars(Math.abs(more))} a year ${more > 0 ? 'more' : 'less'} spent`].filter(Boolean);
  return (
    <div className="trying" role="status">
      <p>
        <strong>You are trying things out. Your plan stays the way it is.</strong>
        <br />
        {parts.length ? `Different now: ${parts.join(', and ')}. ${tried ? whatComes(plan, tried) : ''}` : 'Change anything above the table or in it, and see here what becomes of it.'}
      </p>
      <div className="actions">
        <button onClick={trying.undo} disabled={!trying.canUndo} title="Ctrl+Z">
          ↶ Undo
        </button>
        <button onClick={onKeep} disabled={!changed} title={more ? 'Your plan has no cell for spending more or less, so that isn’t kept' : 'Puts what you typed into your plan'}>
          Keep {changed === 1 ? 'this change' : 'these changes'}
        </button>
        <button className="primary" onClick={trying.stop}>
          Back to my plan
        </button>
      </div>
    </div>
  );
}

/** A number in a box, with a button on both sides of it when `onStep` is there. */
export function Stepper({ name, text, onStep, onType }: { name: string; text: string; onStep?: (by: 1 | -1) => void; onType: (text: string) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const done = () => {
    if (typing !== null && typing.trim() !== text) onType(typing);
    setTyping(null);
  };
  return (
    <span className={onStep ? 'stepper' : 'stepper bare'}>
      {onStep && (
        <button aria-label={`${name}, less`} onClick={() => onStep(-1)}>
          −
        </button>
      )}
      <input
        aria-label={name}
        value={typing ?? text}
        // Nothing is being typed, so Ctrl+Z can take back what was tried.
        data-still={typing === null || undefined}
        onChange={(e) => setTyping(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done();
          else if (e.key === 'Escape') setTyping(null);
          else if (onStep && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) (e.preventDefault(), setTyping(null), onStep(e.key === 'ArrowUp' ? 1 : -1));
        }}
      />
      {onStep && (
        <button aria-label={`${name}, more`} onClick={() => onStep(1)}>
          +
        </button>
      )}
    </span>
  );
}
