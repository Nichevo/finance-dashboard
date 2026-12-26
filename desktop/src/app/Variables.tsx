/** The variables of a plan by age, above its table: each by its name, with a box to change it in. */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { asShown } from '../model/asShown';
import type { Book } from '../model/book';
import type { PlanByAge } from '../model/graphs';
import { effectOf, laterIn, type Effect } from '../model/planRisks';
import { readTyped, typedText } from '../model/tabEdit';
import { cellIn, sameTyped, valueOf, type Tab } from '../model/tabs';
import { isAtTop, KINDS, usersOf, wrongWith, type Kind, type OwnWay, type Variable } from '../model/variables';
import { effectWords, inWords, shortNames, type EffectWords } from './effectWords';
import { dollars, list, plural } from './format';
import { Dialog } from './parts';
import { readOver, useSaved } from './tableView';
import type { Keeper } from './session';
import { Choice } from './TableTools';
import { Stepper, type Trying } from './TryOut';

/** How much a click adds to what is spent in a year. */
const SPEND = 1000;
/** How many columns are written out before the rest is only counted. */
const MOST = 6;

const readEffects = readOver<Record<string, Record<string, Effect>>>({});

export interface Effects {
  /** By cell. One that makes no difference to the plan has none. */
  of: Record<string, Effect>;
  /** The cells that have one. Until that is known, all of them. */
  counting: ReadonlySet<string>;
  /** Something changed since, and it is being worked out again. */
  isOld: boolean;
}

/**
 * What a little more of each variable does to the plan. It takes a moment to find out, so that goes one by one, and until
 * then it is what it was the last time. `plan` is what the plan comes to now, or null when it comes to nothing.
 */
export function useEffects(all: Variable[], book: Book, tab: Tab, headers: Record<string, string>, plan: PlanByAge | null, clock: () => Date): Effects {
  const [found, set] = useSaved('plan-effects', readEffects);
  const [done, setDone] = useState<Variable[] | null>(null);
  useEffect(() => {
    if (!plan) return;
    const [those, its] = [all.filter((v) => v.isInPlan), {} as Record<string, Effect>];
    let timer = setTimeout(function next() {
      const v = those.shift();
      if (!v) return set({ [tab.name]: its }), setDone(all);
      const effect = effectOf(book, tab, headers, plan, v, clock());
      if (effect) its[v.cell] = effect;
      timer = setTimeout(next);
    }, 400);
    return () => clearTimeout(timer);
    // The variables are new when anything about the plan is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);
  const its = found[tab.name];
  return useMemo(() => ({ of: its ?? {}, counting: new Set(its ? Object.keys(its) : all.map((v) => v.cell)), isOld: done !== all }), [its, all, done]);
}

/** How someone looks at the variables, on this PC. */
interface VariablesView {
  by: 'kind' | 'effect';
  isAll: boolean;
  isFolded: boolean;
}
const readView = readOver<VariablesView>({ by: 'kind', isAll: false, isFolded: false });
/** So many of those that matter most are shown at first. */
const FIRST = 12;

interface Props {
  all: Variable[];
  effects: Effects;
  /** The ages of the plan. */
  ages: number[];
  /** The tab with what is being tried in it, and as it is in the plan. */
  tab: Tab;
  plan: Tab;
  trying: Trying;
  tell: Keeper['tell'];
  /** Whether the plan has a column for what is spent. */
  canSpend: boolean;
  /** Puts one into the formula that is being typed. False when none is. */
  onPoint: (v: Variable) => boolean;
  onOpen: (v: Variable) => void;
  /** Whether the table has the rows that they are in as well. */
  isInTable: boolean;
  onInTable: (isInTable: boolean) => void;
}

export function Variables({ all, effects, ages, tab, plan, trying, tell, canSpend, onPoint, onOpen, isInTable, onInTable }: Props) {
  const [{ by, isAll, isFolded }, setView] = useSaved('fire-variables', readView);
  const isTrying = !!trying.now;
  const more = trying.now?.more ?? 0;
  const { counting } = effects;
  const names = useMemo(() => shortNames(all.map((v) => v.name)), [all]);
  const age = { at: ages[laterIn(ages)], end: ages[ages.length - 1] };
  const sizeOf = (v: Variable) => Math.abs(effects.of[v.cell]?.more ?? 0);
  const most = Math.max(1, ...all.map(sizeOf));
  const counts = (v: Variable) => v.isInPlan && counting.has(v.cell);
  const top = all.filter((v) => isAtTop(v, counting));
  const ranked = all.filter((v) => counts(v) && effects.of[v.cell]).sort((a, b) => sizeOf(b) - sizeOf(a));
  const aside = (v: Variable) => !top.includes(v) && (v.isHidden || v.isUnused);
  const shown = by === 'effect' ? (isAll ? ranked : ranked.slice(0, FIRST)) : isAll ? all.filter((v) => !aside(v)) : top;
  const rest = (by === 'effect' ? ranked.length : all.length) - shown.length;
  // Within a kind, the main ones come first, and those that make no difference last.
  const rank = (v: Variable) => (top.includes(v) ? 0 : counts(v) ? 1 : 2);
  const groups = by === 'effect' ? [] : (Object.keys(KINDS) as Kind[]).map((kind) => ({ kind, those: shown.filter((v) => v.kind === kind).sort((a, b) => rank(a) - rank(b)) })).filter((g) => g.those.length);
  const folded = by === 'kind' && isAll ? [
    { says: 'About columns that are hidden in the table', those: all.filter((v) => aside(v) && !v.isUnused) },
    { says: 'No formula goes by these', those: all.filter((v) => aside(v) && v.isUnused) },
  ].filter((g) => g.those.length) : [];
  const draw = (v: Variable) => {
    const [cell, was] = [cellIn(tab, v.row, v.col), cellIn(plan, v.row, v.col)];
    const look = tab.looks[cell?.s ?? 0];
    const shown = asShown(valueOf(v.value), look?.format);
    const before = inWords(was?.f === undefined ? asShown(valueOf(was?.v ?? null), plan.looks[was?.s ?? 0]?.format) : `=${was.f}`);
    const enter = (text: string) => {
      const v2 = readTyped(text, look).v;
      trying.enter(v.row, v.col, text, `${v.name} is ${inWords(v.options ? text : asShown(valueOf(v2 ?? null), look?.format))} now. It was ${before}.`);
    };
    const isTried = isTrying && !sameTyped(cell, was);
    const effect = effects.of[v.cell];
    const does = v.isInPlan && effect && age.at !== undefined ? effectWords(effect, look?.format, age) : null;
    return (
      <Item
        key={v.cell}
        name={names.get(v.name) ?? v.name}
        kind={v.kind}
        title={`${v.name}, ${v.cell} in the sheet. Click for its name and what goes by it.`}
        does={does && { ...does, part: sizeOf(v) / most }}
        className={[isTried && 'tried', !isTried && tab.changed && v.cell in tab.changed && 'changed', v.isInPlan && !counts(v) && 'idle'].filter(Boolean).join(' ')}
        onPoint={() => onPoint(v)}
        onOpen={() => onOpen(v)}
        back={isTrying && { to: isTried ? before : null, go: () => trying.enter(v.row, v.col, typedText(was, plan.looks[was?.s ?? 0]), '') }}
      >
        {v.options ? (
          <select aria-label={v.name} value={typedText(cell, look)} onChange={(e) => enter(e.target.value)}>
            {v.options.map((o) => (
              <option key={o} value={o}>
                {inWords(o)}
              </option>
            ))}
          </select>
        ) : v.isWorkedOut ? (
          <strong title="A formula in the sheet works this out">{shown}</strong>
        ) : (
          <Stepper
            name={v.name}
            text={shown}
            onStep={isTrying && v.step ? (by) => enter(typedText({ v: Number((Number(v.value) + by * v.step!).toPrecision(12)) }, look)) : undefined}
            onType={(text) => {
              if (!text.trim().startsWith('=') && typeof readTyped(text, look).v === 'number') enter(text);
              else tell(`${v.name} has to be ${v.step ? 'a number' : 'a date'}. A formula can go into ${v.cell} in the table.`, { bad: true });
            }}
          />
        )}
      </Item>
    );
  };
  return (
    <section className={['card variables', isTrying && 'is-trying', effects.isOld && 'old'].filter(Boolean).join(' ')} aria-label="Variables">
      <header>
        <h2>
          <button className="plain" aria-expanded={!isFolded} title={isFolded ? 'Show the variables' : 'Fold them away, for a bigger table'} onClick={() => setView({ isFolded: !isFolded })}>
            Variables <span aria-hidden="true">{isFolded ? '▸' : '▾'}</span>
          </button>
        </h2>
        {!isFolded && (
          <>
            <Choice label="Order" all={{ kind: 'By kind', effect: 'What matters most' }} value={by} onChoose={(to) => setView({ by: to })} />
            <p className="small muted">
              {isTrying ? 'What you change here is only tried.' : 'Another value changes your plan.'}
              {age.at !== undefined && ` On the right is what a little more of it does to what there is at ${age.at}.`}
            </p>
          </>
        )}
        <div className="links">
          {!isFolded && (rest > 0 || isAll) && (
            <button className="link small" aria-expanded={isAll} onClick={() => setView({ isAll: !isAll })}>
              {isAll ? (by === 'effect' ? `Only the first ${FIRST}` : 'Only the main ones') : `Show ${rest} more`}
            </button>
          )}
          <button className="link small" onClick={() => onInTable(!isInTable)}>
            {isInTable ? 'Hide their rows in the table' : 'Show their rows in the table'}
          </button>
        </div>
      </header>
      {!isFolded && (
        <>
          <div className="items">
            {isTrying && canSpend && (
              <Item name="Spend more (+) or less (−) a year" kind="spending" className={more ? 'tried' : ''} back={{ to: more ? '$0' : null, go: () => trying.spend(0) }}>
                <Stepper
                  name="Spending"
                  text={`${more > 0 ? '+' : ''}${dollars(more)}`}
                  onStep={(by) => trying.spend(more + by * SPEND)}
                  onType={(text) => {
                    const n = Number(text.replace(/[$,\s+]/g, '').replace('−', '-'));
                    if (Number.isFinite(n)) trying.spend(n);
                  }}
                />
              </Item>
            )}
            {by === 'effect' && shown.map(draw)}
            {groups.map(({ kind, those: [one, ...others] }) => (
              <Fragment key={kind}>
                {/* The heading never stays behind at the end of a column. */}
                <div className="first">
                  <h3 className={`kind ${kind}`}>{KINDS[kind]}</h3>
                  {draw(one)}
                </div>
                {others.map(draw)}
              </Fragment>
            ))}
            {!shown.length && <p className="small muted">{by === 'effect' && effects.isOld ? 'This is being worked out.' : 'None of them stands here now.'}</p>}
          </div>
          {folded.map(({ says, those }) => (
            <details key={says}>
              <summary className="small">
                {says} ({those.length})
              </summary>
              <div className="items">{those.map(draw)}</div>
            </details>
          ))}
        </>
      )}
    </section>
  );
}

interface ItemProps {
  name: string;
  kind: Kind;
  /** What a little more of it does, and how much that is next to the one that does most. */
  does?: (EffectWords & { part: number }) | null;
  title?: string;
  className: string;
  /** A click while a formula is typed puts it in there. False when none is, and then the click opens it. */
  onPoint?: () => boolean;
  onOpen?: () => void;
  /** Goes back to what the plan has, while things are being tried out. `to` is null when it is that. */
  back: false | { to: string | null; go: () => void };
  children: ReactNode;
}

function Item({ name, kind, does, title, className, onPoint, onOpen, back, children }: ItemProps) {
  const isTaken = useRef(false);
  return (
    <div className={`variable ${kind} ${className}`}>
      {onOpen ? (
        <button
          className="plain name"
          title={title}
          onMouseDown={(e) => {
            isTaken.current = !!onPoint?.();
            // The box that the formula is typed in keeps the focus.
            if (isTaken.current) e.preventDefault();
          }}
          onClick={(e) => {
            // The Enter key has no mouse button that went down before it.
            if (!e.detail || !isTaken.current) onOpen();
          }}
        >
          {name}
        </button>
      ) : (
        <span className="name">{name}</span>
      )}
      {children}
      {back && back.to !== null ? (
        <small className="back">
          <button className="link" onClick={back.go} title="Back to that" aria-label={`${name}, back to ${back.to}`}>
            was {back.to} ↺
          </button>
        </small>
      ) : (
        <small className={does ? `does ${does.isGood ? 'good' : 'bad'}` : 'does'} title={does?.says}>
          {does && (
            <>
              <span className="muted">{does.step}</span>
              <span>{does.text}</span>
              <i aria-hidden="true" style={{ width: `${Math.max(2, does.part * 100)}%` }} />
            </>
          )}
        </small>
      )}
    </div>
  );
}

interface DialogProps {
  variable: Variable;
  all: Variable[];
  tab: Tab;
  /** The row with the headings of the table. */
  head: number;
  isAtTop: boolean;
  onSave: (to: OwnWay) => void;
  onGo: () => void;
  onClose: () => void;
}

/** What a variable is called, whether it stands at the top, and what goes by it. */
export function VariableDialog({ variable: v, all, tab, head, isAtTop, onSave, onGo, onClose }: DialogProps) {
  const [name, setName] = useState(v.name);
  const [top, setTop] = useState(isAtTop);
  const [kind, setKind] = useState(v.kind);
  const users = useMemo(() => usersOf(tab, head, v), [tab, head, v]);
  const why = wrongWith(name, v, all);
  const n = users.reduce((sum, u) => sum + u.n, 0);
  const names = users.map((u) => u.name);
  return (
    <Dialog title={v.name} onClose={onClose}>
      <form
        className="plan-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (why) return;
          onSave({ name, ...(top === isAtTop ? {} : { top }), ...(kind === v.kind ? {} : { kind }) });
          onClose();
        }}
      >
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!why} placeholder={v.label} />
          {why ? (
            <span role="alert" className="bad small">
              {why}
            </span>
          ) : (
            <span className="small">
              {v.label === v.cell ? `It has no name in the sheet. It is in ${v.cell}.` : `In the sheet it is “${v.label}”, in ${v.cell}.`} This name is for the tool only.
            </span>
          )}
        </label>
        <label>
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {Object.entries(KINDS).map(([is, says]) => (
              <option key={is} value={is}>
                {says}
              </option>
            ))}
          </select>
        </label>
        <label className="tick">
          <input type="checkbox" checked={top} onChange={(e) => setTop(e.target.checked)} /> Show it with the main ones
        </label>
        <p className="small">
          {n ? (
            <>
              {plural(n, 'formula')} {n === 1 ? 'goes' : 'go'} by it, in {list(names.length > MOST ? [...names.slice(0, MOST - 1), `${names.length - MOST + 1} more`] : names)}.
            </>
          ) : (
            'No formula in this tab goes by it now.'
          )}{' '}
          <button type="button" className="link small" onClick={() => (onClose(), onGo())}>
            Show it in the table
          </button>
        </p>
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!!why}>
            Save
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
