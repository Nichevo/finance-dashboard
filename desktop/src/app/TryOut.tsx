/** Trying things out with a plan by age, without changing it: what there is to change, and what was tried. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { asShown } from '../model/asShown';
import type { Book } from '../model/book';
import type { PlanByAge, PlanPlace } from '../model/graphs';
import { makesADifference } from '../model/planRisks';
import { enterCells, readTyped, typedText } from '../model/tabEdit';
import { cellIn, sameTyped, sizeOf, valueOf, type Tab } from '../model/tabs';
import { knobsIn, type Knob } from '../model/tryOut';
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
  enter: (row: number, col: number, text: string) => void;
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
  return {
    now,
    book: typed,
    keeper: now ? { get: () => ({ book: typed }), plan: step, tell: (text, more) => session.tell(text, more) } : session,
    canUndo,
    begin: () => setAll([FRESH]),
    undo,
    enter: (row, col, text) => step((b) => {
      const its = b.tabs.find((t) => t.name === tab)!;
      const { look, ...to } = readTyped(text, its.looks[cellIn(its, row, col)?.s ?? 0]);
      return enterCells(b, tab, [{ row, col, to: Object.keys(to).length ? to : null, ...(look ? { look } : {}) }]);
    }),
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
        {parts.length ? `Different now: ${parts.join(', and ')}. ${tried ? whatComes(plan, tried) : ''}` : 'Change anything in the table, and see here what becomes of it.'}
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

const SPEND = 1000;

interface CardProps {
  /** The plan as it is, and where that is. */
  book: Book;
  tab: Tab;
  place: PlanPlace;
  plan: PlanByAge;
  headers: Record<string, string>;
  clock: () => Date;
  /** The tab with what was tried in it. */
  tried: Tab;
  trying: Trying;
  /** Whether the plan has a column for what is spent. */
  canSpend: boolean;
}

/** Which of these make a difference to the plan. It takes a moment to find out, so that goes one by one. */
function useCounting({ book, tab, headers, plan, clock }: CardProps, knobs: Knob[]): Set<string> | null {
  const [found, set] = useState<{ of: Knob[]; cells: Set<string> } | null>(null);
  useEffect(() => {
    const cells = new Set<string>();
    let i = 0;
    let timer = setTimeout(function next() {
      if (i >= knobs.length) return set({ of: knobs, cells });
      if (makesADifference(book, tab, headers, plan, knobs[i], clock())) cells.add(knobs[i].cell);
      i++;
      timer = setTimeout(next);
    }, 300);
    return () => clearTimeout(timer);
    // The knobs are new when anything about the plan is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knobs]);
  return found && found.cells;
}

export function TryOutCard(props: CardProps) {
  const { tab, place, plan, tried, trying, canSpend } = props;
  const [isAll, setAll] = useState(false);
  const knobs = useMemo(() => knobsIn(tab, place, plan), [tab, place, plan]);
  const counting = useCounting(props, knobs);
  const those = knobs.filter((k) => counting?.has(k.cell));
  const details = those.filter((k) => k.isDetail).length;
  const more = trying.now?.more ?? 0;
  if (!canSpend && !(counting ? those : knobs).length) return null;
  return (
    <section className="card graph try-out">
      <h2>Try it out</h2>
      <p>Change something, and see what becomes of your plan. The plan itself stays as it is.</p>
      {!counting && <p className="small muted">Looking for what makes a difference…</p>}
      <ul>
        {canSpend && (
          <Row name="Spend more (+) or less (−) a year" isChanged={!!more} was="$0" onBack={() => trying.spend(0)}>
            <Stepper name="Spending" text={`${more > 0 ? '+' : ''}${dollars(more)}`} onStep={(by) => trying.spend(more + by * SPEND)} onType={(text) => {
              const n = Number(text.replace(/[$,\s+]/g, '').replace('−', '-'));
              if (Number.isFinite(n)) trying.spend(n);
            }} />
          </Row>
        )}
        {those.filter((k) => isAll || !k.isDetail).map((k) => {
          const cell = cellIn(tried, k.row, k.col);
          const look = tried.looks[cell?.s ?? 0];
          const text = typedText(cell, look);
          const was = cellIn(tab, k.row, k.col);
          const enter = (to: string) => trying.enter(k.row, k.col, to);
          return (
            <Row key={k.cell} name={k.name} cell={k.cell} isChanged={!sameTyped(cell, was)} was={k.options ? k.says : asShown(valueOf(was?.v ?? null), look?.format)} onBack={() => enter(k.says)}>
              {k.options ? (
                <select aria-label={k.name} value={text} onChange={(e) => enter(e.target.value)}>
                  {k.options.map((o) => (
                    <option key={o} value={o}>
                      {o === 'Y' ? 'Yes' : o === 'N' ? 'No' : o}
                    </option>
                  ))}
                </select>
              ) : (
                <Stepper
                  name={k.name}
                  text={asShown(valueOf(cell?.v ?? null), look?.format)}
                  onStep={(by) => {
                    const n = Number((Number(cell?.v ?? 0) + by * k.step!).toPrecision(12));
                    enter(typedText({ v: n }, look));
                  }}
                  onType={(to) => !to.trim().startsWith('=') && typeof readTyped(to, look).v === 'number' && enter(to)}
                />
              )}
            </Row>
          );
        })}
      </ul>
      {details > 0 && (
        <button className="link small" onClick={() => setAll(!isAll)}>
          {isAll ? 'Only the main ones' : `Show ${details} more, by column`}
        </button>
      )}
    </section>
  );
}

function Row({ name, cell, isChanged, was, onBack, children }: { name: string; cell?: string; isChanged: boolean; was: string; onBack: () => void; children: ReactNode }) {
  const before = was === 'Y' ? 'Yes' : was === 'N' ? 'No' : was;
  return (
    <li className={isChanged ? 'tried' : undefined}>
      <span title={name}>
        {name} {cell && <small className="muted">{cell}</small>}
        {isChanged && (
          <button className="link small" onClick={onBack} title="Back to that" aria-label={`${name}, back to ${before}`}>
            was {before} ↺
          </button>
        )}
      </span>
      {children}
    </li>
  );
}

/** A number with a button on both sides. It can be typed as well. */
function Stepper({ name, text, onStep, onType }: { name: string; text: string; onStep: (by: 1 | -1) => void; onType: (text: string) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const done = () => {
    if (typing !== null && typing.trim() !== text) onType(typing);
    setTyping(null);
  };
  return (
    <span className="stepper">
      <button aria-label={`${name}, less`} onClick={() => onStep(-1)}>
        −
      </button>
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
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') (e.preventDefault(), setTyping(null), onStep(e.key === 'ArrowUp' ? 1 : -1));
        }}
      />
      <button aria-label={`${name}, more`} onClick={() => onStep(1)}>
        +
      </button>
    </span>
  );
}
