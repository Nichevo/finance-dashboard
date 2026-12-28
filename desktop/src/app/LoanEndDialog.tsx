import { useState } from 'react';
import type { Book } from '../model/book';
import { monthLabel } from '../model/dates';
import { paidOff, setLoanEnd } from '../model/milestones';
import { Dialog } from './parts';

/** When a loan is paid off. The forecasts say so by themselves, unless you know better. */
export function LoanEndDialog({ book, loan, onKeep, onClose }: { book: Book; loan: string; onKeep: (how: (b: Book) => Book, label: string) => void; onClose: () => void }) {
  const typed = book.loanEnds?.[loan];
  const itself = paidOff(setLoanEnd(book, loan, null)).find((l) => l.key === loan);
  const name = book.holdings.find((h) => h.key === loan)?.name ?? '';
  const [text, setText] = useState(typed ?? itself?.when.slice(0, 4) ?? '');
  const isRight = /^20\d\d$/.test(text.trim());
  const keep = (year: string | null) => {
    onKeep((b) => setLoanEnd(b, loan, year), `when ${name} is paid off`);
    onClose();
  };
  return (
    <Dialog title={`When is ${name} paid off?`} onClose={onClose}>
      <form
        className="bill-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (isRight) keep(text.trim() === itself?.when.slice(0, 4) ? null : text.trim());
        }}
      >
        <p className="muted">
          {itself ? (itself.isAbout ? `Going on the way that your forecasts end, it is paid off around ${monthLabel(itself.when)}.` : `Your forecasts have it paid off in ${monthLabel(itself.when)}.`) : 'Your forecasts don’t say.'} This only moves the mark on the graph, and not the plan.
        </p>
        <label>
          The year
          <input className="number" inputMode="numeric" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <footer>
          {typed && itself && (
            <button type="button" onClick={() => keep(null)}>
              Go by the forecasts again
            </button>
          )}
          <button className="primary" disabled={!isRight}>
            Keep
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
