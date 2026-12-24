/** The buttons above the planning table: what it has rows and columns for, and what can be added to it. */
import { COLUMNS, ROWS, type View } from './planView';

function Choice<T extends string>({ label, all, value, onChoose }: { label: string; all: Record<T, string>; value: T; onChoose: (v: T) => void }) {
  return (
    <span className="zoom" role="group" aria-label={label}>
      {(Object.keys(all) as T[]).map((k) => (
        <button key={k} aria-pressed={value === k} onClick={() => onChoose(k)}>
          {all[k]}
        </button>
      ))}
    </span>
  );
}

interface Props {
  view: View;
  onView: (v: Partial<View>) => void;
  /** Every year that there is, the one that the table starts with, and this one. */
  years: string[];
  from: string;
  thisYear: number;
  /** How many columns are hidden. */
  hidden: number;
  onNow: () => void;
  /** What the menu can add. */
  adds: { is: string; name: string; hint: string; add: () => void }[];
}

export function PlanTools({ view, onView, years, from, thisYear, hidden, onNow, adds }: Props) {
  const byYear = view.rows === 'years';
  const ticks: [keyof View & ('totals' | 'budgets' | 'hidden'), string, string | undefined][] = [
    ['totals', 'Year totals', byYear ? 'The rows are the years here, so they stay' : undefined],
    ['budgets', 'Budgets', undefined],
    ['hidden', hidden ? `Hidden columns (${hidden})` : 'Hidden columns', 'Columns with nothing in them for a year hide by themselves, and so do the ones that you hide'],
  ];
  return (
    <div className="actions">
      <Choice label="Rows" all={ROWS} value={view.rows} onChoose={(rows) => onView({ rows, turned: [] })} />
      <Choice label="Columns" all={COLUMNS} value={view.columns} onChoose={(columns) => onView({ columns, folded: undefined })} />
      <select aria-label="First year" value={from} onChange={(e) => onView({ [byYear ? 'yearsBack' : 'back']: thisYear - Number(e.target.value) })}>
        {years.map((y) => (
          <option key={y} value={y}>
            From {y}
          </option>
        ))}
      </select>
      <button onClick={onNow}>This month</button>
      <span className="ticks">
        {ticks.map(([key, name, title]) => (
          <label key={key} title={title}>
            <input type="checkbox" checked={view[key] || (key === 'totals' && byYear)} disabled={key === 'totals' && byYear} onChange={(e) => onView({ [key]: e.target.checked })} />
            {name}
          </label>
        ))}
      </span>
      <button className="adds" popoverTarget="plan-adds">
        + Add <span aria-hidden="true">▾</span>
      </button>
      <div id="plan-adds" className="menu-list" popover="auto">
        {adds.map((a) => (
          <button key={a.is} popoverTarget="plan-adds" popoverTargetAction="hide" onClick={a.add}>
            {a.name}
            <small className="muted">{a.hint}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
