/** The variables of a plan by age, above its table: each by its name, with a box to change it in. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { asShown } from '../model/asShown';
import type { Book } from '../model/book';
import type { PlanByAge } from '../model/graphs';
import { makesADifference } from '../model/planRisks';
import { readTyped, typedText } from '../model/tabEdit';
import { cellIn, sameTyped, valueOf, type Tab } from '../model/tabs';
import { isAtTop, usersOf, wrongWith, type OwnWay, type Variable } from '../model/variables';
import { dollars, list, plural } from './format';
import { Dialog } from './parts';
import { readOver, useSaved } from './tableView';
import type { Keeper } from './session';
import { Stepper, type Trying } from './TryOut';

/** How much a click adds to what is spent in a year. */
const SPEND = 1000;
/** How many columns are written out before the rest is only counted. */
const MOST = 6;

const readCounts = readOver<Record<string, string[]>>({});

/**
 * The cells with which the plan comes to something else. It takes a moment to find out, so that goes one by one, and until
 * then it is what they were the last time. `plan` is what the plan comes to now, or null when it comes to nothing.
 */
export function useCounting(all: Variable[], book: Book, tab: Tab, headers: Record<string, string>, plan: PlanByAge | null, clock: () => Date): ReadonlySet<string> {
  const [found, set] = useSaved('plan-counts', readCounts);
  useEffect(() => {
    if (!plan) return;
    const [those, cells] = [all.filter((v) => v.isInPlan), [] as string[]];
    let timer = setTimeout(function next() {
      const v = those.shift();
      if (!v) return set({ [tab.name]: cells });
      if (makesADifference(book, tab, headers, plan, v, clock())) cells.push(v.cell);
      timer = setTimeout(next);
    }, 400);
    return () => clearTimeout(timer);
    // The variables are new when anything about the plan is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);
  const its = found[tab.name];
  return useMemo(() => new Set(its ?? all.map((v) => v.cell)), [its, all]);
}

interface Props {
  all: Variable[];
  counting: ReadonlySet<string>;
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

const inWords = (text: string) => (text === 'Y' || text === 'TRUE' ? 'Yes' : text === 'N' || text === 'FALSE' ? 'No' : text);

export function Variables({ all, counting, tab, plan, trying, tell, canSpend, onPoint, onOpen, isInTable, onInTable }: Props) {
  const [isAll, setAll] = useState(false);
  const isTrying = !!trying.now;
  const more = trying.now?.more ?? 0;
  const top = all.filter((v) => isAtTop(v, counting));
  const rest = all.filter((v) => !isAtTop(v, counting));
  const groups: [string, Variable[]][] = [
    ['The plan looks at these too. A grey one makes no difference to it now.', rest.filter((v) => v.isInPlan && !v.isDetail)],
    ['About one column of the plan', rest.filter((v) => v.isInPlan && v.isDetail)],
    ['For other figures in the table', rest.filter((v) => !v.isInPlan && !v.isUnused)],
    ['No formula goes by these', rest.filter((v) => v.isUnused)],
  ];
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
    return (
      <Item
        key={v.cell}
        name={v.name}
        title={`${v.name}, ${v.cell} in the sheet. Click for its name and what goes by it.`}
        className={[isTried && 'tried', !isTried && tab.changed && v.cell in tab.changed && 'changed', !(v.isInPlan && counting.has(v.cell)) && v.isInPlan && 'idle'].filter(Boolean).join(' ')}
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
    <section className={isTrying ? 'card variables is-trying' : 'card variables'} aria-label="Variables">
      <header>
        <h2>Variables</h2>
        <p className="small muted">{isTrying ? 'What you change here is only tried.' : 'The formulas in the table go by these. Another value changes your plan.'}</p>
        <div className="links">
          {rest.length > 0 && (
            <button className="link small" aria-expanded={isAll} onClick={() => setAll(!isAll)}>
              {isAll ? 'Only the main ones' : `Show ${rest.length} more`}
            </button>
          )}
          <button className="link small" onClick={() => onInTable(!isInTable)}>
            {isInTable ? 'Hide their rows in the table' : 'Show their rows in the table'}
          </button>
        </div>
      </header>
      <div className="items">
        {isTrying && canSpend && (
          <Item name="Spend more (+) or less (−) a year" className={more ? 'tried' : ''} back={{ to: more ? '$0' : null, go: () => trying.spend(0) }}>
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
        {top.map(draw)}
        {!top.length && <p className="small muted">None of them stands here now.</p>}
      </div>
      {isAll && (
        <div className="others">
          {groups.map(([says, those]) => those.length > 0 && (
            <div key={says}>
              <h3 className="small muted">{says}</h3>
              <div className="items">{those.map(draw)}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

interface ItemProps {
  name: string;
  title?: string;
  className: string;
  /** A click while a formula is typed puts it in there. False when none is, and then the click opens it. */
  onPoint?: () => boolean;
  onOpen?: () => void;
  /** Goes back to what the plan has, while things are being tried out. `to` is null when it is that. */
  back: false | { to: string | null; go: () => void };
  children: ReactNode;
}

function Item({ name, title, className, onPoint, onOpen, back, children }: ItemProps) {
  const isTaken = useRef(false);
  return (
    <div className={`variable ${className}`}>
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
      {back && (
        <small className="back">
          {back.to !== null && (
            <button className="link" onClick={back.go} title="Back to that" aria-label={`${name}, back to ${back.to}`}>
              was {back.to} ↺
            </button>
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
          onSave({ name, ...(top === isAtTop ? {} : { top }) });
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
        <label className="tick">
          <input type="checkbox" checked={top} onChange={(e) => setTop(e.target.checked)} /> Show it at the top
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
