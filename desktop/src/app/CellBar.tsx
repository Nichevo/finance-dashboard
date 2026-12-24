import { useState } from 'react';
import type { Book, PlanColumn } from '../model/book';
import { monthLabel } from '../model/dates';
import { describeEntry, type Entry } from '../model/entry';
import type { Figures } from '../model/figures';
import { monthsFor } from '../model/measures';
import { entryAt } from '../model/planEdit';
import { cellAt, type TableColumn, type TableRow } from '../model/planTable';
import { dollars, money, percent, plural } from './format';

interface Props {
  book: Book;
  figures: Figures;
  /** The bank rows behind the figure. */
  bankRows: number;
  bankSum: number;
  row: TableRow;
  column: TableColumn;
  plan: PlanColumn | undefined;
  /** What can be edited here. Null when nothing can. */
  text: string | null;
  picked: number[];
  /** How many later months the column has. */
  later: number;
  onType: (text: string) => boolean;
  onDone: () => void;
  onAll: (e: Entry | null) => void;
  onRows: () => void;
  /** Opens what the column itself can be changed in. */
  onColumn: () => void;
}

/** What the chosen cell is, with a box to change it in and the usual ways to fill it. */
export function CellBar({ book, figures, bankRows, bankSum, row, column, plan, text, picked, later, onType, onDone, onAll, onRows, onColumn }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const v = column.words ? undefined : cellAt(book, figures, row, column);
  const e = plan && (row.is === 'month' || row.is === 'budget') && text !== null ? entryAt(book, plan, row.when, figures.over) : null;
  const ahead = row.is === 'month' && row.ahead;
  const months = row.is === 'month' ? [] : figures.months.filter((m) => m.startsWith(row.when));
  const over = months.filter((m) => m <= figures.over).length;

  const nameOf = (k: string) => book.plan.find((c) => c.key === k)?.name ?? k;
  const list = (keys: string[] = []) => keys.map(nameOf).join(', ');
  const says = (): string => {
    if (column.measure) {
      if (row.is === 'left') return '';
      const { of, as, income, months } = column.measure;
      const over = row.is === 'budget' ? 'the budgets for the year' : row.is === 'year' ? 'the year' : months === 1 ? 'the month' : `the ${months} months up to this one`;
      if (row.is === 'month' && !monthsFor(column.measure, figures, row).length) return `There are fewer than ${months} months before this one`;
      return as === 'average' ? `${nameOf(of)} a month, over ${over}` : `${nameOf(of)} as a part of ${nameOf(income ?? '')}, over ${over}`;
    }
    if (row.is === 'year') return !over ? 'All forecasts' : over === months.length ? plural(months.length, 'month') : `${plural(over, 'month')} and ${plural(months.length - over, 'forecast')}`;
    if (row.is === 'left') return 'The budget less the total for the year';
    if (row.is === 'budget') return column.total ? (e === null ? 'What the budgets under it come to' : 'A budget for all of it together') : 'What you plan for the whole year';
    if (column.words) return 'Your note';
    if (column.total) return `${list(plan?.adds)}${plan?.takes ? `, less ${list(plan.takes)}` : ''}`;
    if (ahead) return e !== null ? describeEntry(e) : v !== undefined ? 'Worked out in your Google sheet' : 'No forecast';
    const rows = bankRows ? plural(bankRows, 'bank row') : 'No bank rows';
    if (e !== null) return plan?.holds ? 'Typed in' : `Typed in, instead of ${money(bankSum)} from ${rows.toLowerCase()}`;
    const extra = plan && book.extra[row.when]?.[plan.key];
    return `${rows}${extra ? `, and your sheet ${extra < 0 ? 'takes off' : 'adds'} ${money(Math.abs(extra))}` : ''}`;
  };
  const help = row.is === 'year' ? 'That can’t be spread over the months ahead. Type a total for the whole year.' : 'Type a number, a sum such as =12*85, or: last year, last month, average 12.';
  const send = (t: string) => {
    if (!onType(t)) return setBad(true);
    setTyped(null);
    setBad(false);
    onDone();
  };
  const left = row.is === 'month' ? book.plan.find((c) => c.holds === 'total' && c.takes && c.adds?.some((k) => book.plan.find((x) => x.key === k)?.income)) : undefined;
  const leftOver = left ? (figures.at(row.when, left.key) ?? 0) : 0;
  const sum = picked.reduce((a, b) => a + b, 0);
  return (
    <div className="card cell-bar">
      <span className="where">
        <button className="link" onClick={onColumn} title="Change this column">
          <strong>{column.name}</strong> <span aria-hidden="true">✎</span>
        </button>
        <small className="muted">{row.is === 'month' ? `${monthLabel(row.when)}${ahead ? ', forecast' : ''}` : row.is === 'budget' ? `Budget for ${row.when}` : row.is === 'left' ? `Budget left in ${row.when}` : row.when}</small>
      </span>
      {text !== null && (
        <input
          aria-label="What is in this cell"
          className={bad ? 'bad' : undefined}
          aria-invalid={bad}
          value={typed ?? text}
          onChange={(x) => (setTyped(x.target.value), setBad(false))}
          onFocus={(x) => x.target.select()}
          onBlur={() => typed !== null && !bad && send(typed)}
          onKeyDown={(x) => {
            if (x.key === 'Enter') send(typed ?? text);
            else if (x.key === 'Escape') (setTyped(null), setBad(false), onDone());
          }}
        />
      )}
      <span className="says">
        {bad ? (
          <span className="bad">{help}</span>
        ) : (
          <>
            <span className="cut" title={says()}>
              {v !== undefined && <strong className="amount">{column.measure?.as === 'share' ? percent(v) : money(v)}</strong>} <span className="muted">{says()}</span>
            </span>
            <small className="cut muted">
              {picked.length > 1 ? (
                `Sum ${money(sum)} · Average ${money(sum / picked.length)} · ${picked.length} cells`
              ) : row.is === 'year' && text !== null ? (
                'Type another total to spread it over the months ahead'
              ) : left && left.key !== column.key ? (
                <>
                  {left.name} this month: <strong className={leftOver < 0 ? 'bad' : undefined}>{dollars(leftOver)}</strong>
                </>
              ) : null}
            </small>
          </>
        )}
      </span>
      {row.is === 'month' && !ahead && bankRows > 0 && !column.total && (
        <button className="link small" onClick={onRows}>
          Show the rows
        </button>
      )}
      {ahead && text !== null && !column.words && (
        <span className="ways">
          <button onClick={() => send('=last year')}>Same as last year</button>
          <button onClick={() => send('=average 12')}>12-month average</button>
          {later > 0 && (e !== null || v === undefined) && (
            <button onClick={() => (onAll(e), onDone())} title="Fills every later month of this column with what is in this cell">
              Same in later months
            </button>
          )}
        </span>
      )}
    </div>
  );
}
