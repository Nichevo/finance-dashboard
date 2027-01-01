/** Small pieces that more than one screen uses. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Book, Txn } from '../model/book';
import { dateLabel, dayLabel } from '../model/dates';
import { isPart, wholeAmount, type Part } from '../model/split';
import { TABLE_NAMES } from '../model/statements';
import { matcherFor } from '../model/suggest';
import { leadsOf } from '../model/leads';
import { categoryLabel, type CategoryName } from './categories';
import { CategoryInput } from './CategoryInput';
import { foreign, money, rowMoney } from './format';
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
