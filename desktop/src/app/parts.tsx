/** Small pieces that more than one screen uses. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Book, Txn } from '../model/book';
import { dateLabel, dayLabel, monthLabel } from '../model/dates';
import { besidesAt, figuresOf, soFar } from '../model/figures';
import { isPart, wholeAmount, type Part } from '../model/split';
import { TABLE_NAMES } from '../model/statements';
import { matcherFor } from '../model/suggest';
import { catKey } from '../model/text';
import { addUp } from '../model/totals';
import { leadsOf } from '../model/leads';
import { rowsOf } from '../model/work';
import { categoryLabel, type CategoryName } from './categories';
import { CategoryInput } from './CategoryInput';
import { foreign, money, plural, rowMoney } from './format';
import { SplitDialog } from './SplitDialog';

export function Amount({ row }: { row: Txn }) {
  const m = rowMoney(row);
  const other = foreign(row);
  return (
    <span className={m.in ? 'amount in' : 'amount'}>
      {m.text}
      {other && <small>{other}</small>}
      {isPart(row) && <small>part of {foreign(row) ? `${wholeAmount(row).toFixed(2)} ${row.currency}` : money(wholeAmount(row))}</small>}
    </span>
  );
}

export function Payee({ row, children }: { row: Txn; children?: ReactNode }) {
  return (
    <span className="payee">
      <span title={row.who}>{row.who}</span>
      <small title={row.note}>{children ?? row.note}</small>
    </span>
  );
}

/** A tick, or a warning sign, with the words next to it. */
export function Mark({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={ok ? 'mark ok' : 'mark warn'}>
      <span aria-hidden="true">{ok ? '✓' : '!'}</span>
      <span>{children}</span>
    </span>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    // The browser would choose the cross at the top. In a form, typing comes first.
    ref.current?.querySelector<HTMLElement>('form :is(input, [data-first])')?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : undefined}
      aria-label={typeof title === 'string' ? title : undefined}
      onClose={onClose}
      // A click on the dimmed part around the window lands on the dialog itself.
      onMouseDown={(e) => {
        if (e.target === ref.current) ref.current.close();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button className="plain" onClick={() => ref.current?.close()} aria-label="Close">
            ✕
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** What the marks on cells that Google doesn't have yet mean. It goes away with them once the tool is on its own. */
export const NotYet = () => (
  <span className="not-yet">
    <span className="swatch changed" /> not in Google yet
  </span>
);

/** A category that turns into a box to choose another one when it is clicked. While Google leads, one that is there is changed there. */
function EditableCategory({ row, isFixed, guesses, names, onChoose }: { row: Txn; isFixed: boolean; guesses: () => string[]; names: CategoryName[]; onChoose: (id: string, category: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (row.sheetRow && isFixed) {
    return (
      <span className="fixed" title={`This row is in your Google sheet (row ${row.sheetRow}). Change it there, then load a fresh copy.`}>
        {categoryLabel(row.category)}
      </span>
    );
  }
  if (!editing) {
    return (
      <button className={row.category === undefined ? 'category empty' : 'category'} onClick={() => setEditing(true)} title="Change the category">
        {row.category === undefined ? 'Choose' : categoryLabel(row.category)}
      </button>
    );
  }
  return (
    <CategoryInput
      autoFocus
      guesses={guesses()}
      names={names}
      label={`Category for ${row.who}`}
      placeholder={row.category === undefined ? 'Type a category' : categoryLabel(row.category)}
      onPick={(c) => {
        setEditing(false);
        onChoose(row.id, c);
      }}
      onCancel={() => setEditing(false)}
    />
  );
}

interface RowTableProps {
  book: Book;
  rows: Txn[];
  names: CategoryName[];
  onChoose: (id: string, category: string) => void;
  /** The last column. */
  last: string;
  lastFor: (row: Txn) => ReactNode;
  /** Rows from more than one year need the year in their date. */
  years?: boolean;
  onSplit: (id: string, parts: Part[]) => void;
}

export function RowTable({ book, rows, names, onChoose, last, lastFor, years, onSplit }: RowTableProps) {
  const [splitting, setSplitting] = useState<Txn | null>(null);
  return (
    <>
      <table className="rows transactions">
        <thead>
          <tr>
            <th className="date">Date</th>
            <th>Paid to</th>
            <th className="number">Amount</th>
            <th className="category-cell">Category</th>
            <th className="last">{last}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="date" title={dateLabel(r.date)}>
                {years ? `${dayLabel(r.date)} ${r.date.slice(2, 4)}` : dayLabel(r.date)}
              </td>
              <td>
                <Payee row={r} />
              </td>
              <td className="number">
                <Amount row={r} />
              </td>
              <td>
                <span className="with-split">
                  <EditableCategory row={r} isFixed={leadsOf(book) === 'google'} names={names} onChoose={onChoose} guesses={() => matcherFor(book).suggest(r).guesses.filter((g) => g !== r.category)} />
                  {!r.sheetRow && (
                    <button className="link small" onClick={() => setSplitting(r)} title="Split it over more than one category" aria-label={`Split ${r.who}, ${dayLabel(r.date)}`}>
                      Split
                    </button>
                  )}
                </span>
              </td>
              <td className="last">{lastFor(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {splitting && <SplitDialog book={book} row={splitting} names={names} onSplit={onSplit} onClose={() => setSplitting(null)} />}
    </>
  );
}

/** Where a row is now, for lists that mix them. A row number is the one in the Google sheet. */
export function placeOf(r: Txn): string {
  const table = TABLE_NAMES[r.kind];
  if (r.sheetRow) return `${table} row ${r.sheetRow}`;
  if (r.category === undefined) return `${table}, needs a category`;
  return `${table}, ${r.by === 'you' ? 'your choice' : 'filled in for you'}`;
}

/** What else there is to a figure, when it isn't the bank rows alone. */
function FromPlanning({ book, category, month, rows }: { book: Book; category: string; month: string; rows: Txn[] }) {
  const k = catKey(category);
  const typed = book.typed[month]?.[k];
  const figures = useMemo(() => figuresOf(book), [book]);
  const extra = besidesAt(book, figures, month, k);
  if (typed !== undefined) {
    return (
      <p>
        <strong>{money(typed)}</strong> is typed in for this month{rows.length ? ', and that is what counts instead of these rows' : ''}.
      </p>
    );
  }
  const column = book.plan.find((c) => c.key === k);
  if (!extra || !column) return null;
  return (
    <p>
      The formula in your Google sheet {extra < 0 ? 'takes off' : 'adds'} {money(Math.abs(extra))}, so the total is <strong>{money(soFar(book, figures, addUp(rows), column, month))}</strong>.
    </p>
  );
}

/** The rows behind one figure. */
export function RowsDialog({ book, category, month, names, onChoose, onSplit, onClose }: { book: Book; category: string; month: string; names: CategoryName[]; onChoose: (id: string, category: string) => void; onSplit: (id: string, parts: Part[]) => void; onClose: () => void }) {
  const rows = rowsOf(book, category, month);
  const sum = rows.reduce((n, r) => n + (r.kind === 'card' ? r.amount : r.kind === 'account' ? -r.amount : -(r.nzd ?? 0)), 0);
  return (
    <Dialog title={`${category}, ${monthLabel(month)}`} onClose={onClose} wide>
      <p className="muted">{rows.length ? `${plural(rows.length, 'row')}, ${sum < 0 ? `${money(-sum)} in` : `${money(sum)} out`}` : 'No rows this month.'}</p>
      <FromPlanning book={book} category={category} month={month} rows={rows} />
      {rows.length > 0 && (
        <div className="scroll">
          <RowTable book={book} rows={rows} names={names} onChoose={onChoose} onSplit={onSplit} last="Where" lastFor={placeOf} />
        </div>
      )}
    </Dialog>
  );
}
