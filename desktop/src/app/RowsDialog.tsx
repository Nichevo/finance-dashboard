/** The window with the bank rows behind a figure, and with what else there is to it. */
import { useMemo } from 'react';
import { behind, type Apart, type Behind, type BehindPart } from '../model/behind';
import { spent, type Book } from '../model/book';
import { monthLabel, monthShort } from '../model/dates';
import { figuresOf, type Figures } from '../model/figures';
import type { Part } from '../model/split';
import type { CategoryName } from './categories';
import { list, money, plural } from './format';
import { Dialog, placeOf, RowTable } from './parts';

/** With more rows than this, each category of a total starts folded. */
const MANY = 30;

/** "October 2026", "Oct 26 and Nov 26", or how many there are. */
const inMonths = (months: string[]) => (months.length === 1 ? monthLabel(months[0]) : months.length > 4 ? plural(months.length, 'month') : list(months.map(monthShort)));

/** What counts besides the rows, or instead of them. */
function Besides({ part }: { part: BehindPart }) {
  const typed = (a: Apart) => (
    <p>
      <strong>{money(a.counts)}</strong> is typed in for {inMonths(a.months)}
      {part.rows.length > 0 && `, and that counts instead of the rows, which come to ${money(a.bank)}`}.
    </p>
  );
  const added = ({ months, counts, bank }: Apart) => (
    <p>
      The formula in your Google sheet {counts < bank ? 'takes off' : 'adds'} {money(Math.abs(counts - bank))} in {inMonths(months)}.
    </p>
  );
  return (
    <>
      {part.typed && typed(part.typed)}
      {part.added && added(part.added)}
    </>
  );
}

/** The months of a figure: one of them, or those of a year that are over. */
export const monthsBehind = (f: Pick<Figures, 'months' | 'over'>, when: string) => (when.length === 4 ? f.months.filter((m) => m.startsWith(when) && m <= f.over) : [when]);

interface Props {
  book: Book;
  /** The column that the figure is in, and its month ("2026-10") or its year ("2026"). */
  column: { key: string; name: string };
  when: string;
  /** Set when the figure is one in the planning table, which has forecasts for months that aren't over. */
  inTable?: boolean;
  names: CategoryName[];
  onChoose: (id: string, category: string) => void;
  onSplit: (id: string, parts: Part[]) => void;
  onClose: () => void;
}

/** How a total comes together: its rows, and what the sheet has for it besides those. */
function Sum({ of: b, isTotal }: { of: Behind; isTotal: boolean }) {
  const [only] = b.parts;
  const rows = b.rows ? plural(b.rows, 'row') : 'No rows';
  if (isTotal) return <p className="muted">{b.parts.length ? `${rows} in ${plural(b.parts.length, 'category', 'categories')}, together ${money(b.counts)}` : `${rows} from your statements`}</p>;
  const out = only?.rows.reduce((n, r) => n + spent(r), 0) ?? 0;
  const isApart = !!only && Math.abs(only.counts - Math.abs(out)) >= 0.005 && !!(only.typed || only.added);
  return (
    <p className="muted">
      {rows}
      {b.rows > 0 && (out < 0 ? `, ${money(-out)} in` : `, ${money(out)} out`)}
      {isApart && `. With what is below it comes to ${money(only.counts)}`}
    </p>
  );
}

export function RowsDialog({ book, column, when, inTable, names, onChoose, onSplit, onClose }: Props) {
  const figures = useMemo(() => figuresOf(book), [book]);
  const isYear = when.length === 4;
  const b = useMemo(() => behind(book, figures, column.key, monthsBehind(figures, when)), [book, figures, column.key, when]);
  const isTotal = book.plan.find((c) => c.key === column.key)?.holds === 'total';
  const ahead = figures.months.filter((m) => m.startsWith(when) && m > figures.over);
  const forecast = figures.sum(ahead, column.key);
  const table = (p: BehindPart) => p.rows.length > 0 && <RowTable book={book} rows={p.rows} names={names} onChoose={onChoose} onSplit={onSplit} last="Where" lastFor={placeOf} />;
  return (
    <Dialog title={`${column.name}, ${isYear ? when : monthLabel(when)}`} onClose={onClose} wide>
      <Sum of={b} isTotal={isTotal} />
      {inTable && ahead.length > 0 && (
        <p>{isYear ? `These are the months that are over. The table has ${money(forecast)} of forecasts for the others on top of this.` : `These are the rows so far. Until all statements of the month are in, the table has the forecast of ${money(forecast)}.`}</p>
      )}
      {b.own.map((o) => (
        <p key={o.name}>
          Your Google sheet has its own total for {o.name} in {inMonths(o.months)}. That makes this {money(Math.abs(o.more))} {o.more < 0 ? 'less' : 'more'} than what is in the list.
        </p>
      ))}
      {!isTotal && b.parts.map((p) => <Besides key={p.key} part={p} />)}
      {(isTotal ? b.parts.length : b.rows) > 0 && (
        <div className="scroll">
          {isTotal
            ? b.parts.map((p) => (
                <details key={p.key} className="behind" open={b.rows <= MANY}>
                  <summary>
                    <span>{p.name}</span>
                    <small className="muted">{p.rows.length ? plural(p.rows.length, 'row') : 'no rows'}</small>
                    <strong>{money(p.counts * p.times)}</strong>
                  </summary>
                  <Besides part={p} />
                  {table(p)}
                </details>
              ))
            : b.parts.map((p) => <div key={p.key}>{table(p)}</div>)}
        </div>
      )}
    </Dialog>
  );
}
