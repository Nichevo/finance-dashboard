import { dateLabel, dayLabel } from '../model/dates';
import type { Txn } from '../model/book';
import { TABLE_NAMES } from '../model/statements';
import { categoryLabel } from './categories';
import { when } from './format';
import { Amount, Mark, Payee } from './parts';
import type { Session, State } from './session';

/** The rows from Akahu that no statement has yet. They can only be looked at. */
export function NotFinal({ rows, state, session }: { rows: Txn[]; state: State; session: Session }) {
  const { is, busy, why } = state.akahu;
  return (
    <>
      <p className="hint">
        From Akahu, and not in a statement yet. They don’t count anywhere, and each one goes away once your statement file has it.{' '}
        <button className="link small" disabled={busy} onClick={() => void session.akahu.get()}>
          {busy ? 'Asking Akahu…' : 'Get them now'}
        </button>
        {is?.at && !busy && !why && <small> Got {when(is.at)}.</small>}
      </p>
      {why && <Mark ok={false}>{why}</Mark>}
      {rows.length ? (
        <table className="rows transactions not-final">
          <thead>
            <tr>
              <th className="date">Date</th>
              <th>Paid to</th>
              <th className="number">Amount</th>
              <th className="category-cell">Probably</th>
              <th className="last">Where</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="date" title={dateLabel(r.date)}>
                  {dayLabel(r.date)}
                </td>
                <td>
                  <Payee row={r} />
                </td>
                <td className="number">
                  <Amount row={r} />
                </td>
                <td className="muted">{r.category === undefined ? '' : categoryLabel(r.category)}</td>
                <td className="last">
                  <small>{TABLE_NAMES[r.kind]}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="done">{is?.at ? 'Your statements have everything that Akahu has.' : 'Nothing was got yet.'}</p>
      )}
    </>
  );
}
