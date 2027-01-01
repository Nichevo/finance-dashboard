/** What the big tables have around them: the buttons above, the small ones in the headings, and the size below. */
import type { ReactNode } from 'react';
import { MONTH_NAMES } from '../model/dates';
import { ROWS, SIZES, type TableView, type Years } from './tableView';

/** "Dec 2026" */
export const shortMonth = (m: string) => `${MONTH_NAMES[Number(m.slice(5)) - 1].slice(0, 3)} ${m.slice(0, 4)}`;

export function Choice<T extends string>({ label, all, value, onChoose }: { label: string; all: Record<T, string>; value: T; onChoose: (v: T) => void }) {
  return (
    <span className="zoom" role="group" aria-label={label}>
      {(Object.keys(all) as T[]).map((k) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChoose(k)}>
          {all[k]}
        </button>
      ))}
    </span>
  );
}

/** The same for what can stand side by side. One of them always stays on. */
export function Choices<T extends string>({ label, all, chosen, onChoose }: { label: string; all: Record<T, string>; chosen: T[]; onChoose: (v: T[]) => void }) {
  return (
    <span className="zoom several" role="group" aria-label={label} title="Tick more than one to see them side by side">
      {(Object.keys(all) as T[]).map((k) => {
        const isOn = chosen.includes(k);
        return (
          <label key={k} className={isOn ? 'on' : undefined}>
            <input type="checkbox" checked={isOn} onChange={() => (isOn && chosen.length === 1 ? undefined : onChoose((Object.keys(all) as T[]).filter((x) => (x === k ? !isOn : chosen.includes(x)))))} />
            {all[k]}
          </label>
        );
      })}
    </span>
  );
}

export interface Tick {
  name: string;
  hint?: string;
  isOn: boolean;
  isFixed?: boolean;
  /** Only there when the window is wide enough for what it shows. */
  isWide?: boolean;
  onTurn: (isOn: boolean) => void;
}

/** What the menu can add. */
export interface Add {
  is: string;
  name: string;
  hint: string;
  add: () => void;
}

interface Props {
  view: TableView;
  onView: (v: Partial<TableView>) => void;
  years: Years;
  onNow: () => void;
  /** More to choose, behind the choice of what there is a row for. */
  children: ReactNode;
  /** More ticks, before the one for the hidden columns. */
  ticks: Tick[];
  /** How many columns are hidden. */
  hidden: number;
  /** What hides by itself. */
  hides: string;
  adds: Add[];
  /** Another button, in front of the menu. */
  more?: ReactNode;
}

export function TableTools({ view, onView, years, onNow, children, ticks, hidden, hides, adds, more }: Props) {
  const byYear = view.rows === 'years';
  const all: Tick[] = [...ticks, { name: hidden ? `Hidden columns (${hidden})` : 'Hidden columns', hint: `${hides} hide by themselves, and so do the ones that you hide`, isOn: view.hidden, onTurn: (isOn) => onView({ hidden: isOn }) }];
  return (
    <div className="actions">
      <Choice label="Rows" all={ROWS} value={view.rows} onChoose={(rows) => onView({ rows, turned: [] })} />
      {children}
      <select aria-label="First year" value={years.from} onChange={(e) => onView({ [byYear ? 'yearsBack' : 'back']: years.thisYear - Number(e.target.value) })}>
        {years.all.map((y) => (
          <option key={y} value={y}>
            From {y}
          </option>
        ))}
      </select>
      <button onClick={onNow}>This month</button>
      <Ticks all={all} />
      {more}
      <button className="adds" popoverTarget="table-adds">
        + Add <span aria-hidden="true">▾</span>
      </button>
      <div id="table-adds" className="menu-list" popover="auto">
        {adds.map((a) => (
          <button key={a.is} popoverTarget="table-adds" popoverTargetAction="hide" onClick={a.add}>
            {a.name}
            <small className="muted">{a.hint}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export const Ticks = ({ all }: { all: Tick[] }) => (
  <span className="ticks">
    {all.map((t) => (
      <label key={t.name} className={t.isWide ? 'wide' : undefined} title={t.hint}>
        <input type="checkbox" checked={t.isOn} disabled={t.isFixed} onChange={(e) => t.onTurn(e.target.checked)} />
        {t.name}
      </label>
    ))}
  </span>
);

/** The tick for the rows of the years, which stay when years are all there is a row for. */
export const yearTick = (name: string, view: TableView, onView: Props['onView']): Tick => {
  const isFixed = view.rows === 'years';
  return { name, isFixed, isOn: view.totals || isFixed, hint: isFixed ? 'The rows are the years here, so they stay' : undefined, onTurn: (totals) => onView({ totals }) };
};

/** The heading of a year's row, which folds its months away. */
export const YearHead = ({ year, isFolded, onTurn }: { year: string; isFolded: boolean; onTurn: () => void }) => (
  <button className="turn" aria-expanded={!isFolded} title={isFolded ? `Open the months of ${year}` : `Fold ${year} to one row`} onClick={onTurn}>
    <span aria-hidden="true">{isFolded ? '▸' : '▾'}</span> {year}
  </button>
);

/** An eye, with a line through it when a click hides something. */
function Eye({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="1.1em" height="1.1em" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="1.9" />
      {off && <path d="M2.8 13.6 13.2 2.4" />}
    </svg>
  );
}

function Pin({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="1.1em" height="1.1em" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5.5 2h5M6.3 2v4.6L4.3 9.4h7.4L9.7 6.6V2M8 9.4V14" />
      {off && <path d="M2.8 13.6 13.2 2.4" />}
    </svg>
  );
}

interface HeadToolsProps {
  name: string;
  isHidden: boolean;
  /** Missing when it can't be hidden. */
  onShow?: (isShown: boolean) => void;
  hideHint?: string;
  /** Whether it stays beside the months, and what changes that. Missing where columns can't. */
  keeping?: { isKept: boolean; onKeep: (isKept: boolean) => void; letGoHint?: string };
  /** Missing when there is nothing to change. */
  onChange?: () => void;
  changeHint: string;
}

/** The small buttons over the corner of a heading while the mouse is on it. */
export function HeadTools({ name, isHidden, onShow, hideHint = 'Hide it', keeping, onChange, changeHint }: HeadToolsProps) {
  return (
    <span className="tools">
      {keeping && (
        <button tabIndex={-1} aria-label={`${keeping.isKept ? 'Let go of' : 'Keep in view'} ${name}`} title={keeping.isKept ? (keeping.letGoHint ?? 'Put it back in its own place') : 'Keep it in view, beside the months'} onClick={(e) => (e.stopPropagation(), keeping.onKeep(!keeping.isKept))}>
          <Pin off={keeping.isKept} />
        </button>
      )}
      {onShow && (
        <button tabIndex={-1} aria-label={`${isHidden ? 'Show' : 'Hide'} ${name}`} title={isHidden ? 'Always show it' : hideHint} onClick={(e) => (e.stopPropagation(), onShow(isHidden))}>
          <Eye off={!isHidden} />
        </button>
      )}
      {onChange && (
        <button tabIndex={-1} aria-label={`Change ${name}`} title={changeHint} onClick={(e) => (e.stopPropagation(), onChange())}>
          ✎
        </button>
      )}
    </span>
  );
}

export function SizeButtons({ size, onSize }: { size: number; onSize: (size: number) => void }) {
  const i = SIZES.indexOf(size);
  return (
    <span className="size">
      <button className="plain" aria-label="Smaller" disabled={i <= 0} onClick={() => onSize(SIZES[i - 1])}>
        −
      </button>
      {Math.round(size * 100)}%
      <button className="plain" aria-label="Bigger" disabled={i >= SIZES.length - 1} onClick={() => onSize(SIZES[i + 1])}>
        +
      </button>
    </span>
  );
}
