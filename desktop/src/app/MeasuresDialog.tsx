import { useState } from 'react';
import type { Book } from '../model/book';
import type { Figures } from '../model/figures';
import { measureAt, measuresOf, withMeasures, type Measure } from '../model/measures';
import { headsOf, incomeTotal, mainOf, overallTotals, spendingTotal, typesOf } from '../model/planColumns';
import type { Hidden } from '../model/planHide';
import { dollars, percent } from './format';
import { Dialog } from './parts';

const MONTHS = [1, 3, 6, 12, 24];

/** Choosing the percentages of income and the averages that stand next to the totals. */
export function MeasuresDialog({ book, figures, hidden, isNew, onDo, onClose }: { book: Book; figures: Figures; hidden: Hidden; isNew?: boolean; onDo: (how: (b: Book) => Book, label: string, toast: string) => void; onClose: () => void }) {
  const plan = mainOf(book.plan);
  const income = incomeTotal(plan);
  const fresh = (): Measure => ({ of: (spendingTotal(plan) ?? plan.find((c) => c.holds !== 'words')!).key, as: 'share', months: 12 });
  const [measures, setMeasures] = useState(() => [...measuresOf(book), ...(isNew ? [fresh()] : [])]);
  const change = (i: number, part: Partial<Measure>) => setMeasures(measures.map((m, n) => (n === i ? { ...m, ...part } : m)));

  const [heads, types] = [headsOf(plan), new Set(typesOf(plan))];
  const isShown = (key: string) => !hidden.has(key) || measures.some((m) => m.of === key);
  const groups = [
    { name: 'Totals', columns: overallTotals(plan).filter((c) => !types.has(c)) },
    { name: 'Expense types', columns: [...types] },
    { name: 'Groups', columns: plan.filter((c) => heads.has(c.key)) },
    { name: 'Categories', columns: plan.filter((c) => !c.holds || c.holds === 'typed') },
  ].map((g) => ({ ...g, columns: g.columns.filter((c) => isShown(c.key)) })).filter((g) => g.columns.length);
  /** What it is for the last month that is over. */
  const now = (m: Measure) => {
    const v = measureAt(book, figures, { is: 'month', when: figures.over, ahead: false }, m, income?.key);
    return v === undefined ? '' : m.as === 'share' ? percent(v) : dollars(v);
  };
  const save = () => {
    onDo((b) => withMeasures(b, measures), 'changing the percentages and averages', 'Changed the percentages and averages.');
    onClose();
  };
  return (
    <Dialog title="Percentages and averages" onClose={onClose}>
      <form
        className="plan-form measures"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className="muted">{income ? `Each one is a column in the table. A percentage is a part of ${income.name}. In the row of a year, it goes over that year.` : 'Each one is a column in the table.'}</p>
        <ul>
          {measures.map((m, i) => (
            <li key={i}>
              <select aria-label="Of what" value={m.of} onChange={(e) => change(i, { of: e.target.value })}>
                {groups.map((g) => (
                  <optgroup key={g.name} label={g.name}>
                    {g.columns.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <select aria-label="As what" value={m.as} onChange={(e) => change(i, { as: e.target.value as Measure['as'] })}>
                <option value="share">% of income</option>
                <option value="average">average a month</option>
              </select>
              <select aria-label="Over how long" value={m.months} onChange={(e) => change(i, { months: Number(e.target.value) })}>
                {[...new Set([...MONTHS, m.months])].sort((a, b) => a - b).map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? 'that month' : `over ${n} months`}
                  </option>
                ))}
              </select>
              <strong className="number">{now(m)}</strong>
              <button type="button" className="plain" aria-label="Remove this one" title="Remove this one" onClick={() => setMeasures(measures.filter((_, n) => n !== i))}>
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="link small" onClick={() => setMeasures([...measures, fresh()])}>
          + Add another one
        </button>
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </footer>
      </form>
    </Dialog>
  );
}
