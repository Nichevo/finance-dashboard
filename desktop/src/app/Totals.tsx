import { useMemo, useState } from 'react';
import { addMonths, monthLabel, monthRange, monthShort } from '../model/dates';
import { addUp, figure, unplanned } from '../model/totals';
import { catKey } from '../model/text';
import { monthSpan } from '../model/work';
import { allNames } from './categories';
import { dollars } from './format';
import { RowsDialog } from './parts';
import type { Session, State } from './session';

interface Line {
  name: string;
  /** One figure a month. Months ahead have their forecast. */
  months: number[];
  sum: number;
}

const WIDE = 12;

/** Every category by month, a year at a time. */
export function Totals({ state, session }: { state: State; session: Session }) {
  const { book } = state;
  const span = useMemo(() => monthSpan(book), [book]);
  const [chosen, setEnd] = useState<string | null>(null);
  const [open, setOpen] = useState<{ category: string; month: string } | null>(null);
  const names = useMemo(() => allNames(book), [book]);
  const end = chosen ?? span?.lastWithRows ?? '';
  const months = useMemo(() => (end ? monthRange(addMonths(end, 1 - WIDE), end) : []), [end]);
  const { spending, income, others } = useMemo(() => {
    const totals = addUp(book.rows);
    const isAhead = (m: string) => !!span && m > span.lastWithRows;
    const line = (c: { name: string; income: boolean }): Line => {
      const figures = months.map((m) => (isAhead(m) ? (book.forecast[m]?.[catKey(c.name)] ?? 0) : figure(book, totals, c, m)));
      return { name: c.name, months: figures, sum: figures.reduce((a, b) => a + b, 0) };
    };
    const used = (l: Line) => l.months.some((n) => Math.abs(n) >= 0.005);
    return {
      spending: book.plan.filter((c) => !c.income).map(line).filter(used),
      income: book.plan.filter((c) => c.income).map(line).filter(used),
      others: unplanned(book, months).map((o) => line({ name: o.name, income: false })),
    };
  }, [book, months, span]);

  if (!span) return <p className="screen muted">No rows yet.</p>;
  const ahead = (m: string) => m > span.lastWithRows;

  const body = (title: string, lines: Line[], sum?: string) =>
    lines.length > 0 && (
      <tbody>
        <tr className="head">
          <th scope="colgroup">{title}</th>
          <td colSpan={months.length + 2} />
        </tr>
        {lines.map((l) => (
          <tr key={l.name}>
            <th scope="row">{l.name}</th>
            {l.months.map((n, i) => (
              <td key={months[i]} className={ahead(months[i]) ? 'number ahead' : 'number'}>
                {Math.abs(n) < 0.005 ? <span className="muted">·</span> : ahead(months[i]) ? dollars(n) : (
                  <button className="link" onClick={() => setOpen({ category: l.name, month: months[i] })} aria-label={`${l.name}, ${monthLabel(months[i])}: ${dollars(n)}. Show the rows.`}>
                    {dollars(n)}
                  </button>
                )}
              </td>
            ))}
            <td className="number side">{dollars(l.sum / months.length)}</td>
            <td className="number side">{dollars(l.sum)}</td>
          </tr>
        ))}
        {sum && (
          <tr className="sum">
            <th scope="row">{sum}</th>
            {months.map((m, i) => (
              <td key={m} className={ahead(m) ? 'number ahead' : 'number'}>
                {dollars(lines.reduce((n, l) => n + l.months[i], 0))}
              </td>
            ))}
            <td className="number side">{dollars(lines.reduce((n, l) => n + l.sum, 0) / months.length)}</td>
            <td className="number side">{dollars(lines.reduce((n, l) => n + l.sum, 0))}</td>
          </tr>
        )}
      </tbody>
    );

  return (
    <div className="screen totals">
      <header className="screen-head">
        <div className="month-switch">
          <button className="plain" onClick={() => setEnd(addMonths(end, -1))} disabled={addMonths(end, 1 - WIDE) <= span.first} aria-label="One month back">
            ‹
          </button>
          <h1>
            {monthLabel(months[0])} to {monthLabel(end)}
          </h1>
          <button className="plain" onClick={() => setEnd(addMonths(end, 1))} disabled={end >= span.last} aria-label="One month on">
            ›
          </button>
        </div>
        <div className="actions">
          <button onClick={() => setEnd(addMonths(end, -WIDE) < addMonths(span.first, WIDE - 1) ? addMonths(span.first, WIDE - 1) : addMonths(end, -WIDE))}>Year before</button>
          <button onClick={() => setEnd(null)} disabled={end === span.lastWithRows}>
            Latest
          </button>
        </div>
      </header>
      <p className="muted">
        Click a figure to see its rows.{months.some(ahead) && ' Figures in italics are your forecasts.'}
      </p>
      <div className="card grid-card">
        <table className="grid">
          <thead>
            <tr>
              <th scope="col">Category</th>
              {months.map((m) => (
                <th key={m} scope="col" className="number">
                  {monthShort(m)}
                </th>
              ))}
              <th scope="col" className="number side">
                Average
              </th>
              <th scope="col" className="number side">
                Year
              </th>
            </tr>
          </thead>
          {body('Spending', spending, 'All spending')}
          {body('Income', income, income.length > 1 ? 'All income' : undefined)}
          {body('Not added up in your Planning tab', others)}
        </table>
      </div>
      {open && <RowsDialog book={book} category={open.category} month={open.month} names={names} onChoose={(id, c) => session.choose(id, c)} onClose={() => setOpen(null)} />}
    </div>
  );
}
