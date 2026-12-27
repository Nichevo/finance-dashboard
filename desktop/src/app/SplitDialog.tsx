import { useMemo, useRef, useState } from 'react';
import type { Book, Txn } from '../model/book';
import { dayLabel } from '../model/dates';
import { partsOf, wholeAmount, type Part } from '../model/split';
import { matcherFor } from '../model/suggest';
import { cents, toAmount } from '../model/text';
import { categoryLabel, type CategoryName } from './categories';
import { CategoryInput } from './CategoryInput';
import { money } from './format';
import { Dialog } from './parts';

interface Line {
  id: number;
  /** Missing while there is none. '' isn't counted. */
  category?: string;
  amount: string;
}

/** What each line comes to. The last one gets what the others leave, until something is typed there. */
function amountsOf(lines: Line[], whole: number): (number | null)[] {
  const typed = lines.map((l) => (l.amount.trim() ? toAmount(l.amount) : null));
  const last = lines.length - 1;
  if (!lines[last].amount.trim()) typed[last] = (cents(whole) - typed.slice(0, last).reduce<number>((n, a) => n + cents(a ?? 0), 0)) / 100;
  return typed;
}

/** Splits a payment over more than one category, or changes how it was split. */
export function SplitDialog({ book, row, names, onSplit, onClose }: { book: Book; row: Txn; names: CategoryName[]; onSplit: (id: string, parts: Part[]) => void; onClose: () => void }) {
  const whole = wholeAmount(row);
  const had = useMemo(() => partsOf(book, row.id), [book, row]);
  const guesses = useMemo(() => matcherFor(book).suggest(row).guesses, [book, row]);
  const next = useRef(2);
  const [lines, setLines] = useState<Line[]>(() =>
    had.length > 1
      ? had.map((p, i) => ({ id: -i, category: p.category, amount: i < had.length - 1 ? Math.abs(p.amount).toFixed(2) : '' }))
      : [{ id: 0, category: row.category, amount: '' }, { id: 1, amount: '' }],
  );
  const [editing, setEditing] = useState<number | null>(null);
  const amounts = amountsOf(lines, whole);
  const left = cents(whole) - amounts.reduce<number>((n, a) => n + cents(a ?? 0), 0);
  const isRight = !left && amounts.every((a) => a !== null && cents(a) > 0) && lines.every((l) => l.category !== undefined);
  const say = (n: number) => (row.currency === 'NZD' ? money(n) : `${n.toFixed(2)} ${row.currency}`);
  const change = (id: number, part: Partial<Line>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...part } : l)));
  const why = left > 0 ? `${say(left / 100)} is left.` : left < 0 || amounts.some((a) => a !== null && a < 0) ? `That is more than ${say(whole)}.` : lines.some((l) => l.category === undefined) ? 'Each part needs a category.' : '';
  return (
    <Dialog title={`Split ${say(whole)}`} onClose={onClose}>
      <p className="muted">
        {row.who}, {dayLabel(row.date)}
      </p>
      <form
        className="split"
        onSubmit={(e) => {
          e.preventDefault();
          if (!isRight) return;
          onSplit(row.id, lines.map((l, i) => ({ category: l.category!, amount: amounts[i]! })));
          onClose();
        }}
      >
        <ul>
          {lines.map((l, i) => {
            const isLast = i === lines.length - 1;
            return (
              <li key={l.id}>
                {editing === l.id || l.category === undefined ? (
                  <CategoryInput
                    autoFocus={editing === l.id}
                    guesses={guesses.filter((g) => !lines.some((x) => x.category === g))}
                    names={names}
                    label={`Category of part ${i + 1}`}
                    placeholder={l.category === undefined ? 'Type a category' : categoryLabel(l.category)}
                    onPick={(category) => {
                      setEditing(null);
                      change(l.id, { category });
                    }}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <button type="button" className="chosen" onClick={() => setEditing(l.id)} title="Change the category">
                    {categoryLabel(l.category)}
                  </button>
                )}
                <input className="number" inputMode="decimal" aria-label={`Amount of part ${i + 1}`} value={l.amount} placeholder={isLast && amounts[i]! > 0 ? amounts[i]!.toFixed(2) : '0.00'} onChange={(e) => change(l.id, { amount: e.target.value })} data-first={i === 0 || undefined} />
                <button type="button" className="plain" disabled={lines.length < 3} aria-label={`Remove part ${i + 1}`} onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
        <p>
          <button type="button" className="link small" onClick={() => setLines([...lines, { id: next.current++, amount: '' }])}>
            Add a part
          </button>
          <span className="muted">{why}</span>
        </p>
        <footer>
          {had.length > 1 && (
            <button
              type="button"
              onClick={() => {
                onSplit(row.id, [{ category: had[0].category ?? '', amount: whole }]);
                onClose();
              }}
            >
              Put it back in one piece
            </button>
          )}
          <button className="primary" disabled={!isRight}>
            Split it
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
