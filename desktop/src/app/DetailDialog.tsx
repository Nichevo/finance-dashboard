import { useState } from 'react';
import type { Book, Detail, PlanColumn } from '../model/book';
import type { Figures } from '../model/figures';
import type { Hidden } from '../model/planHide';
import { detailProblem, keyFor, type Change } from '../model/shape';
import { ColumnOptions } from './ColumnOptions';
import { YEAR } from './detailWords';
import { inDigits } from './format';
import { Dialog } from './parts';
import { hiding, whyHidden } from './PlanDialog';

const SIGNS = { '': 'Numbers', $: 'Money', '%': 'Percentages' } as const;
const DIGITS = ['Without decimals', '1 decimal', '2 decimals', '3 decimals', '4 decimals'];

/** Which one the window is about, or where a new one goes. */
export interface DetailSubject {
  column: PlanColumn | null;
  under?: string;
  after?: string;
}

interface Props {
  book: Book;
  figures: Figures;
  hidden: Hidden;
  subject: DetailSubject;
  /** `key` is the column to go to afterwards. `isShown` is only given when it should be another way. */
  onDo: (changes: Change[], label: string, toast: string, key: string, isShown?: boolean) => void;
  onClose: () => void;
}

/** Adding a column to the breakdowns, and changing its name, what it says more about and how its figures are written. */
export function DetailDialog({ book, figures, hidden, subject, onDo, onClose }: Props) {
  const { plan } = book;
  const { column, after } = subject;
  const was = column?.name ?? '';
  const [name, setName] = useState(was);
  const [under, setUnder] = useState(plan.some((c) => c.key === subject.under) ? subject.under! : '');
  const [holds, setHolds] = useState<'typed' | 'words'>(column?.holds === 'words' ? 'words' : 'typed');
  const [year, setYear] = useState<Detail['year']>(column?.detail?.year ?? 'sum');
  const [sign, setSign] = useState<keyof typeof SIGNS>(column?.detail?.sign ?? '');
  const [digits, setDigits] = useState(column?.detail?.digits ?? 0);
  const why = column && hidden.get(column.key);
  const [isHidden, setHidden] = useState(!!why);
  const [tried, setTried] = useState(false);

  const typed = name.trim();
  const problem = detailProblem(plan, name, under, column?.key);
  const nameOf = (key: string) => plan.find((c) => c.key === key)?.name ?? key;
  const detail: Detail = { year, ...(sign ? { sign } : {}), digits };
  const last = figures.months.findLast((m) => column && figures.at(m, column.key));
  const example = (last && figures.at(last, column!.key)) || (sign === '%' ? 0.0425 : 1234.5678);

  const save = () => {
    if (problem || !under) return setTried(true);
    if (!column) {
      onDo([{ do: 'addDetail', key: keyFor(plan, typed, 'detail'), name: typed, under, ...(after && under === subject.under ? { after } : {}), holds, detail }], `adding ${typed}`, `Added ${typed} to ${nameOf(under)}.`, keyFor(plan, typed, 'detail'));
      return onClose();
    }
    const { key } = column;
    const isMoved = under !== column.under;
    const behind = plan.findLast((c) => c.detail && c.under === under)?.key;
    const isWritten = holds === 'typed' && (['year', 'sign', 'digits'] as const).some((k) => detail[k] !== column.detail![k]);
    const changes: Change[] = [
      ...(typed !== was ? [{ do: 'rename', key, name: typed } as const] : []),
      ...(isMoved ? [{ do: 'move', key, under, ...(behind ? { after: behind } : {}) } as const] : []),
      ...(isWritten ? [{ do: 'setDetail', key, detail } as const] : []),
    ];
    const isShown = isHidden === !!why ? undefined : !isHidden;
    if (changes.length) {
      const [label, toast] = isMoved ? [`moving ${typed}`, `Moved ${typed} to ${nameOf(under)}.`] : typed !== was ? [`renaming ${was}`, `${was} is called ${typed} now.`] : [`changing ${typed}`, `Changed ${typed}.`];
      onDo(changes, label, toast, key, isShown);
    } else if (isShown !== undefined) onDo([], ...hiding(was, isShown), key, isShown);
    onClose();
  };
  const remove = () => {
    onDo([{ do: 'remove', key: column!.key }], `removing ${was}`, `Removed ${was}, with what is in it.`, column!.under ?? column!.key);
    onClose();
  };

  return (
    <Dialog title={column ? 'Column' : 'New column'} onClose={onClose}>
      <form
        className="plan-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} aria-invalid={tried && !!problem} />
          {(tried || (typed && typed !== was)) && problem && <small className="bad">{problem}</small>}
        </label>
        <label>
          Belongs to
          <select value={under} onChange={(e) => setUnder(e.target.value)} aria-invalid={tried && !under}>
            {!under && <option value="">Choose a column of your plan</option>}
            <ColumnOptions plan={plan} totals />
          </select>
          {tried && !under && <small className="bad">Choose which one it says more about.</small>}
        </label>
        {!column && (
          <label>
            What goes into it
            <select value={holds} onChange={(e) => setHolds(e.target.value as 'typed' | 'words')}>
              <option value="typed">Numbers, typed in or worked out</option>
              <option value="words">Words, such as who read the meter</option>
            </select>
          </label>
        )}
        {holds === 'typed' && (
          <>
            <label>
              How they are written
              <span className="line">
                <select value={sign} onChange={(e) => setSign(e.target.value as keyof typeof SIGNS)}>
                  {Object.entries(SIGNS).map(([k, text]) => (
                    <option key={k} value={k}>
                      {text}
                    </option>
                  ))}
                </select>
                <select aria-label="How many decimals" value={digits} onChange={(e) => setDigits(Number(e.target.value))}>
                  {DIGITS.map((text, n) => (
                    <option key={text} value={n}>
                      {text}
                    </option>
                  ))}
                </select>
              </span>
              <small>Such as {inDigits(example, detail)}</small>
            </label>
            <label>
              What a whole year has
              <select value={year} onChange={(e) => setYear(e.target.value as Detail['year'])}>
                {Object.entries(YEAR).map(([k, text]) => (
                  <option key={k} value={k}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {column && (
          <label className="tick">
            <input type="checkbox" checked={isHidden} onChange={(e) => setHidden(e.target.checked)} />
            <span>
              Hide it in the table {why && <small className="muted">{whyHidden(book, figures, column.key, why)}</small>}
            </span>
          </label>
        )}
        {column && !!book.google?.plan?.columns[column.key] && <p className="small muted">This changes it here. Your Google sheet can stay the way it is.</p>}
        <footer>
          {column && (
            <button type="button" className="remove" onClick={remove} title="What is in it goes as well. Undo brings it back.">
              Remove it
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">{column ? 'Save' : 'Add'}</button>
        </footer>
      </form>
    </Dialog>
  );
}
