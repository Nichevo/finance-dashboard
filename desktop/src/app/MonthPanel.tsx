import { useMemo } from 'react';
import type { Book } from '../model/book';
import { monthLabel } from '../model/dates';
import { monthSummary, type MonthLine } from '../model/work';
import { dollars, plural } from './format';

/** How far the month is through its forecast, as a thin bar under the name. */
function Bar({ line }: { line: MonthLine }) {
  if (!line.forecast || line.forecast < 0 || line.actual < 0) return null;
  const part = line.actual / line.forecast;
  return (
    <span className={!line.income && part > 1.005 ? 'bar over' : 'bar'} aria-hidden="true">
      <i style={{ width: `${Math.min(100, part * 100)}%` }} />
    </span>
  );
}

function Lines({ lines, onOpen, ahead }: { lines: MonthLine[]; onOpen?: (category: string) => void; ahead: boolean }) {
  return lines.map((l) => (
    <tr key={l.name} className={l.rows || l.actual ? undefined : 'quiet'}>
      <th scope="row">
        <button className="link" onClick={() => onOpen?.(l.name)} disabled={!onOpen || (!l.rows && !l.actual)} title={l.rows ? `Show ${plural(l.rows, 'row')}` : l.actual ? 'Show where this is from' : 'No rows yet'}>
          {l.name}
        </button>
        <Bar line={l} />
      </th>
      <td className={!l.income && l.forecast !== null && l.actual > l.forecast * 1.005 && l.actual - l.forecast >= 1 ? 'number over' : 'number'}>{dollars(l.actual)}</td>
      {ahead && <td className="number muted">{l.forecast === null ? '' : dollars(l.forecast)}</td>}
    </tr>
  ));
}

/** The month so far: every category's actual figure next to its forecast. `note` says what else is in it. */
export function MonthPanel({ book, month, waiting, note, onOpen }: { book: Book; month: string; waiting: number; note?: string; onOpen?: (category: string) => void }) {
  const s = useMemo(() => monthSummary(book, month), [book, month]);
  const ahead = s.spending.forecast !== null;
  const spending = s.lines.filter((l) => !l.income);
  const income = s.lines.filter((l) => l.income);
  return (
    <aside className="card month-panel" aria-label={`Totals for ${monthLabel(month)}`}>
      <header>
        <h2>{monthLabel(month)}</h2>
        {note && <small className="muted">{note}</small>}
        {waiting > 0 && <small className="muted">Without the {plural(waiting, 'row')} that still {waiting === 1 ? 'needs' : 'need'} a category</small>}
      </header>
      {!s.lines.length && !s.others.length ? (
        <p className="muted">Nothing in this month yet.</p>
      ) : (
        <table className="totals-list">
          <thead>
            <tr>
              <th>Spending</th>
              <th className="number">Actual</th>
              {ahead && <th className="number">Forecast</th>}
            </tr>
          </thead>
          <tbody>
            <Lines lines={spending} onOpen={onOpen} ahead={ahead} />
            <tr className="sum">
              <th scope="row">All spending</th>
              <td className="number">{dollars(s.spending.actual)}</td>
              {ahead && <td className="number">{dollars(s.spending.forecast!)}</td>}
            </tr>
          </tbody>
          {income.length > 0 && (
            <tbody>
              <tr className="head">
                <th colSpan={ahead ? 3 : 2}>Income</th>
              </tr>
              <Lines lines={income} onOpen={onOpen} ahead={ahead} />
            </tbody>
          )}
          {s.others.length > 0 && (
            <tbody>
              <tr className="head">
                <th colSpan={ahead ? 3 : 2}>Not added up in your Planning tab</th>
              </tr>
              {s.others.map((o) => (
                <tr key={o.name}>
                  <th scope="row">
                    <button className="link" onClick={() => onOpen?.(o.name)} disabled={!onOpen}>
                      {o.name}
                    </button>
                  </th>
                  <td className="number">{dollars(o.spent)}</td>
                  {ahead && <td />}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      )}
    </aside>
  );
}
