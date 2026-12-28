import { useMemo, useState } from 'react';
import { spent, type Book } from '../model/book';
import { dayLabel, MONTH_NAMES } from '../model/dates';
import { different } from '../model/different';
import { categoryLabel } from './categories';
import { dollars } from './format';

/** The biggest payments of a month, without the ones that are there in every month. */
export function Different({ book, month }: { book: Book; month: string }) {
  const [withUsual, setWithUsual] = useState(false);
  const { rows, total } = useMemo(() => different(book, month, withUsual), [book, month, withUsual]);
  const hasAny = rows.length > 0 || withUsual;
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1];
  return (
    <section className="card different" aria-label={`What made ${name} different`}>
      <h2>{withUsual ? `The biggest payments of ${name}` : `What made ${name} different`}</h2>
      <p>
        {rows.length ? (
          <>
            {rows.length > 1 ? `These ${rows.length} payments came to ` : 'This payment was '}
            <strong>{dollars(total)}</strong>.{!withUsual && (rows.length > 1 ? ' They don’t come every month.' : ' It doesn’t come every month.')}
          </>
        ) : (
          'Nothing out of the ordinary so far.'
        )}
      </p>
      {rows.length > 0 && (
        <ul>
          {rows.map((r) => (
            <li key={r.id}>
              <span title={r.who}>{r.who}</span>
              <strong>{dollars(spent(r))}</strong>
              <small className="muted">
                {r.category === undefined ? 'No category yet' : categoryLabel(r.category)}, {dayLabel(r.date)}
              </small>
              <i aria-hidden="true" style={{ width: `${(spent(r) / spent(rows[0])) * 100}%` }} />
            </li>
          ))}
        </ul>
      )}
      {hasAny && (
        <label className="tick small">
          <input type="checkbox" checked={withUsual} onChange={(e) => setWithUsual(e.target.checked)} /> Show regular payments too
        </label>
      )}
    </section>
  );
}
